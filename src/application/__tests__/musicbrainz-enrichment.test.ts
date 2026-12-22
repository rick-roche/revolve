import { expect, it } from "vitest";
import { createCachedLibrary } from "../cached-library";
import { NodeSqliteDatabase } from "../../database/node-driver";
import { publishCatalogue } from "../../database/catalogue-publisher";
import { createRepositories } from "../../database/repositories";
import { parsePartialReleaseDate } from "../../providers/musicbrainz/musicbrainz-client";
import { buildMusicBrainzUserAgent, sleepWithSignal } from "../musicbrainz-enrichment";

const deps = {
  clock: { now: () => new Date("2026-01-01T00:00:00.000Z") },
  idGenerator: (() => { let next = 0; return () => `test-id-${++next}`; })(),
};

function createLibrary(albumTitles: string[]) {
  const db = new NodeSqliteDatabase(":memory:");
  const library = createCachedLibrary(db, "test", deps);
  const repositories = createRepositories(db);
  publishCatalogue(db, {
    providerId: "test",
    revision: "test-revision",
    snapshot: {
      artists: [{ sourceKey: "artist", name: "Test Artist" }],
      genres: [],
      albums: albumTitles.map((title, index) => ({ sourceKey: `album-${index}`, title, albumArtistKey: "artist" })),
      tracks: albumTitles.map((title, index) => ({
        sourceKey: `track-${index}`,
        albumKey: `album-${index}`,
        title: `${title} Track`,
        discNumber: 1,
        trackNumber: 1,
        durationSeconds: 180,
        playableRef: `local:${index}`,
      })),
    },
  }, deps);
  return { db, library, repositories };
}

const matched = (date: string) => ({
  status: "matched" as const,
  originalDate: parsePartialReleaseDate(date)!,
  confidence: 1,
  evidence: {},
});

it("formats the MusicBrainz user agent with a default or supplied version", () => {
  expect(buildMusicBrainzUserAgent()).toBe("Revolve/0.1.0 ( https://github.com/rick-roche/revolve )");
  expect(buildMusicBrainzUserAgent(" 2.3.4 ")).toBe("Revolve/2.3.4 ( https://github.com/rick-roche/revolve )");
});

it("resolves abortable sleep after its delay and rejects on early abort", async () => {
  await expect(sleepWithSignal(0)).resolves.toBeUndefined();
  const before = new AbortController();
  before.abort(new Error("before"));
  await expect(sleepWithSignal(100, before.signal)).rejects.toThrow("before");

  const during = new AbortController();
  const sleeping = sleepWithSignal(10_000, during.signal);
  during.abort(new Error("during"));
  await expect(sleeping).rejects.toThrow("during");
});

it("skips enrichment when MusicBrainz opt-in is disabled without looking up albums", async () => {
  const { db, library } = createLibrary(["First"]);
  try {
    let lookups = 0;
    const result = await library.enrichAlbumReleaseDates({ lookupAlbum: async () => {
      lookups++;
      return matched("1997");
    } });
    expect(result).toEqual({ status: "skipped", reason: "opt_in_required" });
    expect(lookups).toBe(0);
  } finally {
    db.close();
  }
});

it("enriches a bounded batch, reports progress, preserves manual overrides, and decrements pending count", async () => {
  const { db, library, repositories } = createLibrary(["First", "Manual", "Third"]);
  try {
    repositories.setIntegrationPreferences({ lastFmEnabled: false, musicBrainzEnabled: true, observationEnabled: false });
    const manualAlbum = library.queries.listAlbums(0, 10).items.find(album => album.title === "Manual");
    expect(manualAlbum).toBeDefined();
    library.setManualReleaseDateOverride(manualAlbum!.id, "1984");
    const progress: { processed: number; total: number; currentAlbum: string }[] = [];
    const lookedUp: string[] = [];
    const initialPending = library.getPendingEnrichmentCount();
    const result = await library.enrichAlbumReleaseDates({
      lookupAlbum: async ({ album }) => {
        lookedUp.push(album);
        return matched(album === "First" ? "1997" : "2001");
      },
    }, {
      maxItems: 2,
      onProgress: value => progress.push(value),
    });

    expect(result).toMatchObject({ status: "completed", processed: 2, matched: 2, remaining: 0 });
    expect(initialPending).toBe(2);
    expect(lookedUp).toHaveLength(2);
    expect(progress).toHaveLength(2);
    expect(progress.map(value => value.processed)).toEqual([1, 2]);
    expect(progress.every(value => value.total === 2)).toBe(true);
    expect(library.queries.listAlbums(0, 10).items.find(album => album.title === "First")?.releaseYear).toBe(1997);
    expect(library.queries.listAlbums(0, 10).items.find(album => album.title === "Third")?.releaseYear).toBe(2001);
    expect(library.queries.listAlbums(0, 10).items.find(album => album.title === "Manual")?.releaseYear).toBe(1984);
    expect(library.getPendingEnrichmentCount()).toBe(0);
  } finally {
    db.close();
  }
});

it("enriches albums with unknown release dates before albums with known dates", async () => {
  const { db, library, repositories } = createLibrary(["Known date", "Unknown date"]);
  try {
    repositories.setIntegrationPreferences({ lastFmEnabled: false, musicBrainzEnabled: true, observationEnabled: false });
    const knownAlbum = library.queries.listAlbums(0, 10).items.find(album => album.title === "Known date");
    expect(knownAlbum).toBeDefined();
    db.prepare("UPDATE albums SET release_year=1984, release_date_start='1984', release_date_end='1984-12-31', release_date_precision='year' WHERE identity_id=?").run(knownAlbum!.id);
    const lookedUp: string[] = [];
    await library.enrichAlbumReleaseDates({
      lookupAlbum: async ({ album }) => {
        lookedUp.push(album);
        return matched("1997");
      },
    }, { maxItems: 1 });
    expect(lookedUp).toEqual(["Unknown date"]);
  } finally {
    db.close();
  }
});

it("returns cancelled without throwing when aborted between album lookups", async () => {
  const { db, library, repositories } = createLibrary(["First", "Second", "Third"]);
  try {
    repositories.setIntegrationPreferences({ lastFmEnabled: false, musicBrainzEnabled: true, observationEnabled: false });
    const controller = new AbortController();
    let lookups = 0;
    const result = await library.enrichAlbumReleaseDates({
      lookupAlbum: async () => {
        lookups++;
        if (lookups === 1) controller.abort(new Error("cancelled by test"));
        return matched("1997");
      },
    }, {
      signal: controller.signal,
      maxItems: 3,
    });
    expect(result).toMatchObject({ status: "cancelled", processed: 1, matched: 1, remaining: 2 });
    expect(lookups).toBe(1);
  } finally {
    db.close();
  }
});

it.each([
  ["429 rate limit", "MusicBrainz rate limit reached. Wait a moment and try again."],
  ["503 unavailable", "MusicBrainz is temporarily unavailable. Try again later."],
  ["network failure with private details", "Could not enrich release dates from MusicBrainz. Check your connection and try again."],
])("returns a sanitized failed result for provider error %s", async (error, message) => {
  const { db, library, repositories } = createLibrary(["First"]);
  try {
    repositories.setIntegrationPreferences({ lastFmEnabled: false, musicBrainzEnabled: true, observationEnabled: false });
    const result = await library.enrichAlbumReleaseDates({
      lookupAlbum: async () => { throw new Error(error === "429 rate limit" ? "MusicBrainz request failed: 429" : error === "503 unavailable" ? "MusicBrainz request failed: 503" : "network failure with private details"); },
    });
    expect(result).toMatchObject({ status: "failed", message });
    expect(JSON.stringify(result)).not.toContain("private details");
  } finally {
    db.close();
  }
});
