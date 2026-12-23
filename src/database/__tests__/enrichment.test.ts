import { afterEach, beforeEach, expect, it } from "vitest";
import { NodeSqliteDatabase } from "../node-driver";
import { migrate } from "../migrations";
import { publishCatalogue } from "../catalogue-publisher";
import { getLabelCoverage, getPendingLabelEnrichmentCount, getReleaseDateCoverage, runAlbumEnrichment, runAlbumLabelEnrichment, setManualLabelOverride, setManualReleaseDateOverride } from "../enrichment";
import { createMusicBrainzClient, parsePartialReleaseDate } from "../../providers/musicbrainz/musicbrainz-client";

let db: NodeSqliteDatabase;
beforeEach(() => { db = new NodeSqliteDatabase(":memory:"); migrate(db); });
afterEach(() => db.close());
const deps = { clock: { now: () => new Date("2026-01-01T00:00:00.000Z") }, idGenerator: (() => { let n = 0; return () => `id-${++n}`; })() };
function addAlbums(keys: string[]) {
  publishCatalogue(db, { providerId: "test", revision: `${Date.now()}-${Math.random()}`, snapshot: {
    artists: [{ sourceKey: "artist", name: "Artist" }], genres: [],
    albums: keys.map(sourceKey => ({ sourceKey, title: sourceKey, albumArtistKey: "artist" })),
    tracks: keys.map((albumKey, index) => ({ sourceKey: `track-${albumKey}`, albumKey, title: "Song", trackNumber: index + 1, discNumber: 1, durationSeconds: 100, playableRef: "local" })),
  } }, deps);
}
const negative = { status: "negative" as const, evidence: {} };
const matched = { status: "matched" as const, originalDate: parsePartialReleaseDate("1997")!, confidence: 1, evidence: {} };

it("parses release date precision without inventing a day", () => {
  expect(parsePartialReleaseDate("1997")).toMatchObject({ raw: "1997", precision: "year", start: "1997", end: "1997" });
  expect(parsePartialReleaseDate("1997-05")).toMatchObject({ precision: "month", start: "1997-05", end: "1997-05" });
  expect(parsePartialReleaseDate("1997-05-21")).toMatchObject({ precision: "day", start: "1997-05-21", end: "1997-05-21" });
  expect(parsePartialReleaseDate("1997-02-29")).toBeNull();
});

it("enriches labels using cached release-group evidence and supports manual overrides and coverage", async () => {
  addAlbums(["labelled"]);
  const album = db.prepare("SELECT identity_id FROM albums").get()?.identity_id as string;
  db.prepare(`INSERT INTO enrichment_cache(entity_id,field,provider,status,value,precision,confidence,evidence_json,fetched_at,expires_at)
    VALUES(?,'original_release_date','musicbrainz','matched','2001','year',1,?,'2026-01-01','2026-02-01')`)
    .run(album, JSON.stringify({ id: "release-group-1" }));
  const calls: unknown[] = [];
  const result = await runAlbumLabelEnrichment(db, { lookupAlbumLabel: async query => {
    calls.push(query);
    return { status: "matched", label: "Northbound Records", confidence: 1, evidence: {} };
  } }, deps, { optIn: true });
  expect(calls).toEqual([{ artist: "Artist", album: "labelled", releaseGroupId: "release-group-1" }]);
  expect(result).toMatchObject({ matched: 1, failed: 0 });
  expect(getPendingLabelEnrichmentCount(db, deps.clock.now())).toBe(0);
  setManualLabelOverride(db, album, "Manual Press", deps);
  expect(db.prepare("SELECT source FROM album_labels WHERE album_id=?").get(album)).toEqual({ source: "manual" });
  expect(getLabelCoverage(db)).toMatchObject({ totalAlbums: 1, knownLabel: 1, overriddenCount: 1 });
});

it("requires opt-in without invoking a client", async () => {
  addAlbums(["album"]);
  const client = { lookupAlbum: async () => { throw new Error("must not call"); } };
  expect(await runAlbumEnrichment(db, client, deps, { optIn: false })).toMatchObject({ skippedReason: "opt_in_required", processed: 0 });
});

it("continues after a failed album and retries only jobs that are due", async () => {
  addAlbums(["first", "second", "third"]);
  let now = new Date("2026-01-01T00:00:00.000Z");
  const retryDeps = { ...deps, clock: { now: () => now } };
  let callCount = 0;
  const client = { lookupAlbum: async () => {
    callCount++;
    if (callCount === 1) throw new Error("temporary failure");
    return negative;
  } };
  const first = await runAlbumEnrichment(db, client, retryDeps, { optIn: true });
  expect(first.processed).toBe(2);
  expect(callCount).toBe(3);
  const failed = db.prepare("SELECT attempts,next_attempt_at,status FROM enrichment_jobs WHERE status='failed'").get();
  expect(failed).toMatchObject({ attempts: 1, next_attempt_at: "2026-01-01T00:00:01.000Z", status: "failed" });
  callCount = 0;
  await runAlbumEnrichment(db, client, retryDeps, { optIn: true });
  expect(callCount).toBe(0);
  now = new Date("2026-01-01T00:00:01.000Z");
  await runAlbumEnrichment(db, client, retryDeps, { optIn: true });
  expect(callCount).toBe(1);
  expect(db.prepare("SELECT attempts,next_attempt_at FROM enrichment_jobs WHERE status='failed'").get()).toEqual({
    attempts: 2, next_attempt_at: "2026-01-01T00:00:03.000Z",
  });
});

it("spaces consecutive requests and honors Retry-After on 429", async () => {
  let now = 0; const sleeps: number[] = []; let requests = 0;
  const client = createMusicBrainzClient({ userAgent: "test", clock: { now: () => now }, sleep: async ms => { sleeps.push(ms); now += ms; },
    fetchFn: async () => { requests++; return requests === 1 ? new Response("", { status: 429, headers: { "Retry-After": "3" } }) :
      new Response(JSON.stringify({ "release-groups": [] }), { status: 200 }); } });
  await client.lookupAlbum({ artist: "A", album: "one" });
  await client.lookupAlbum({ artist: "A", album: "two" });
  expect(sleeps).toEqual([3000, 1000]);
});

it("spaces concurrently started requests and retries on the same client", async () => {
  let now = 0; const requestTimes: number[] = [];
  const client = createMusicBrainzClient({
    userAgent: "test",
    clock: { now: () => now },
    sleep: async ms => {
      const deadline = now + ms;
      await Promise.resolve();
      now = Math.max(now, deadline);
    },
    fetchFn: async () => {
      requestTimes.push(now);
      return requestTimes.length === 1
        ? new Response("", { status: 503, headers: { "Retry-After": "3" } })
        : new Response(JSON.stringify({ "release-groups": [] }), { status: 200 });
    },
  });

  await Promise.all([
    client.lookupAlbum({ artist: "A", album: "one" }),
    client.lookupAlbum({ artist: "A", album: "two" }),
    client.lookupAlbum({ artist: "A", album: "three" }),
  ]);

  expect(requestTimes).toHaveLength(4);
  expect(requestTimes.slice(1).every((time, index) => time - requestTimes[index]! >= 1000)).toBe(true);
  expect(requestTimes[1]! - requestTimes[0]!).toBeGreaterThanOrEqual(3000);
});

it("honors a future HTTP-date Retry-After within the retry wait limit", async () => {
  let now = Date.UTC(2026, 0, 1); const sleeps: number[] = []; let requests = 0;
  const retryAt = new Date(now + 5000).toUTCString();
  const client = createMusicBrainzClient({
    userAgent: "test",
    clock: { now: () => now },
    sleep: async ms => { sleeps.push(ms); now += ms; },
    fetchFn: async () => {
      requests++;
      return requests === 1
        ? new Response("", { status: 503, headers: { "Retry-After": retryAt } })
        : new Response(JSON.stringify({ "release-groups": [] }), { status: 200 });
    },
  });

  await client.lookupAlbum({ artist: "A", album: "date retry" });

  expect(sleeps).toEqual([Date.parse(retryAt) - Date.UTC(2026, 0, 1)]);
  expect(requests).toBe(2);
});

it("uses fallback retry for parseable non-HTTP dates", async () => {
  let now = Date.UTC(2026, 0, 1); const sleeps: number[] = []; let requests = 0;
  const client = createMusicBrainzClient({
    userAgent: "test",
    clock: { now: () => now },
    sleep: async ms => { sleeps.push(ms); now += ms; },
    fetchFn: async () => {
      requests++;
      return requests === 1
        ? new Response("", { status: 503, headers: { "Retry-After": "2026-01-01T00:00:05Z" } })
        : new Response(JSON.stringify({ "release-groups": [] }), { status: 200 });
    },
  });

  await client.lookupAlbum({ artist: "A", album: "malformed date retry" });

  expect(sleeps).toEqual([1000]);
  expect(requests).toBe(2);
});

it("does not retry before an HTTP-date Retry-After beyond the bounded wait", async () => {
  let now = Date.UTC(2026, 0, 1); let requests = 0;
  const retryAt = new Date(now + 9000).toUTCString();
  const client = createMusicBrainzClient({
    userAgent: "test",
    clock: { now: () => now },
    sleep: async ms => { now += ms; },
    fetchFn: async () => {
      requests++;
      return new Response("", { status: 503, headers: { "Retry-After": retryAt } });
    },
  });

  await expect(client.lookupAlbum({ artist: "A", album: "long retry" })).rejects.toThrow(/Retry-After/);
  expect(requests).toBe(1);
});

it("does not retry when delta-seconds Retry-After overflows the bounded wait", async () => {
  let requests = 0;
  const client = createMusicBrainzClient({
    userAgent: "test",
    clock: { now: () => 0 },
    sleep: async () => {},
    fetchFn: async () => {
      requests++;
      return new Response("", { status: 503, headers: { "Retry-After": "9".repeat(400) } });
    },
  });

  await expect(client.lookupAlbum({ artist: "A", album: "overflow retry" })).rejects.toThrow(/Retry-After/);
  expect(requests).toBe(1);
});

it("rejects an aborted caller after its queue predecessor releases without taking a slot", async () => {
  let now = 0; let sleeps = 0; const requestTimes: number[] = [];
  let beginSleep!: () => void; let releaseSleep!: () => void;
  const sleepStarted = new Promise<void>(resolve => { beginSleep = resolve; });
  const client = createMusicBrainzClient({
    userAgent: "test",
    clock: { now: () => now },
    sleep: async ms => {
      if (sleeps++ > 0) { now += ms; return; }
      beginSleep();
      await new Promise<void>(resolve => { releaseSleep = resolve; });
      now += ms;
    },
    fetchFn: async () => {
      requestTimes.push(now);
      return new Response(JSON.stringify({ "release-groups": [] }), { status: 200 });
    },
  });

  await client.lookupAlbum({ artist: "A", album: "first" });
  const predecessor = client.lookupAlbum({ artist: "A", album: "predecessor" });
  await sleepStarted;
  const controller = new AbortController();
  const aborted = client.lookupAlbum({ artist: "A", album: "aborted" }, controller.signal);
  controller.abort(new Error("cancelled"));
  releaseSleep();

  await predecessor;
  await expect(aborted).rejects.toThrow("cancelled");
  await client.lookupAlbum({ artist: "A", album: "after abort" });
  expect(requestTimes).toEqual([0, 1000, 2000]);
});

it("caches negative and ambiguous outcomes for 30 days and positive matches for 180 days", async () => {
  addAlbums(["negative", "ambiguous", "matched"]);
  const outcomes = [negative, { status: "ambiguous" as const, evidence: [] }, matched];
  let calls = 0;
  const client = { lookupAlbum: async () => outcomes[calls++]! };
  await runAlbumEnrichment(db, client, deps, { optIn: true });
  await runAlbumEnrichment(db, client, deps, { optIn: true });
  expect(calls).toBe(3);
  const rows = db.prepare("SELECT entity_id,status,expires_at FROM enrichment_cache ORDER BY entity_id").all();
  expect(rows).toHaveLength(3);
  expect(rows[0]?.expires_at).toBe("2026-01-31T00:00:00.000Z");
  expect(rows[1]?.expires_at).toBe("2026-01-31T00:00:00.000Z");
  expect(rows[2]?.expires_at).toBe("2026-06-30T00:00:00.000Z");
});

it("manual override updates and remains authoritative through enrichment", async () => {
  addAlbums(["album"]);
  const album = db.prepare("SELECT identity_id FROM albums").get() as { identity_id: string };
  setManualReleaseDateOverride(db, album.identity_id, "1984-05", deps);
  await runAlbumEnrichment(db, { lookupAlbum: async () => matched }, deps, { optIn: true });
  expect(db.prepare("SELECT release_date_start,release_date_precision FROM albums").get()).toEqual({ release_date_start: "1984-05", release_date_precision: "month" });
});

it("reports release-date coverage accurately", async () => {
  addAlbums(["matched", "negative", "ambiguous", "override", "unknown"]);
  const ids = db.prepare("SELECT identity_id,title FROM albums").all() as { identity_id: string; title: string }[];
  setManualReleaseDateOverride(db, ids.find(x => x.title === "override")!.identity_id, "2000", deps);
  const outcomes = [matched, negative, { status: "ambiguous" as const, evidence: [] }, negative, negative];
  let index = 0;
  await runAlbumEnrichment(db, { lookupAlbum: async () => outcomes[index++]! }, deps, { optIn: true });
  expect(getReleaseDateCoverage(db)).toEqual({ totalAlbums: 5, knownOriginalDate: 2, unknownOriginalDate: 3, overriddenCount: 1, cachedNegativeOrAmbiguous: 3 });
});
