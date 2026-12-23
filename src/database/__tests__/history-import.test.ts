import { describe, expect, it } from "vitest";
import { createLastFmClient, computeIncrementalFromTimestamp, parsePortableHistoryCsv, parsePortableHistoryJson } from "../../providers/lastfm/lastfm-client";
import { importHistoryBatches } from "../history-import";
import { NodeSqliteDatabase } from "../node-driver";
import { migrate } from "../migrations";
import { publishCatalogue } from "../catalogue-publisher";

describe("portable and Last.fm history", () => {
  it("parses Last.fm tracks, ignores now-playing and keys same-second duplicates deterministically", async () => {
    const client = createLastFmClient({ username: "user", apiKey: "key", fetchFn: async () => new Response(JSON.stringify({ recenttracks: { track: [
      { artist: { "#text": "Artist" }, name: "Song", date: { uts: "100" } },
      { artist: { "#text": "Artist" }, name: "Song", date: { uts: "100" } },
      { artist: "Artist", name: "Live", "@attr": { nowplaying: "true" } },
    ], "@attr": { page: "1", perPage: "10", total: "2", totalPages: "1" } } })) });
    const result = await client({ from: 0, page: 1, limit: 10 });
    expect(result.records.map(record => record.sourceEventKey)).toEqual(["100:0:artist:song", "100:1:artist:song"]);
  });

  it("computes incremental overlap and validates generic portable JSON/CSV", () => {
    expect(computeIncrementalFromTimestamp("2026-01-03T00:00:00.000Z")).toBe(Date.parse("2026-01-01T00:00:00.000Z") / 1000);
    expect(parsePortableHistoryJson('[{"artist":"A","track":"T","playedAt":"2026-01-01T00:00:00Z"}]')).toHaveLength(1);
    expect(parsePortableHistoryCsv('artist,album,track,playedAt\nA,"Album, Vol. 1",T,2026-01-01T00:00:00Z')).toHaveLength(1);
    expect(() => parsePortableHistoryJson('[{"track":"T"}]')).toThrow();
    expect(() => parsePortableHistoryCsv("artist,track\nA,T")).toThrow();
  });

  it("accepts CSV BOM and ignores trailing blank lines", () => {
    expect(parsePortableHistoryCsv('\uFEFFartist,track,playedAt\nA,T,2026-01-01T00:00:00Z\n\n')).toHaveLength(1);
  });

  it("commits pages independently and resumes with idempotent observations/events", async () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    const records = (suffix: string) => [{ sourceEventKey: suffix, artist: "Missing", album: null, track: "Track", mbid: null, startedAt: "2026-01-01T00:00:00.000Z" }];
    const deps = { idGenerator: () => crypto.randomUUID(), clock: { now: () => new Date("2026-01-02T00:00:00.000Z") } };
    let failed = false;
    await expect(importHistoryBatches(db, "lastfm", async (page) => {
      if (page === 2 && !failed) { failed = true; throw new Error("offline"); }
      return { records: records(`event-${page}`), nextCheckpoint: String(page), hasMore: page === 1 };
    }, deps)).rejects.toThrow("offline");
    expect(db.prepare("SELECT count(*) AS count FROM listening_events").get()).toEqual({ count: 1 });
    await importHistoryBatches(db, "lastfm", async (page) => ({ records: records(`event-${page}`), nextCheckpoint: String(page), hasMore: false }), deps);
    expect(db.prepare("SELECT count(*) AS count FROM listening_observations").get()).toEqual({ count: 2 });
    expect(db.prepare("SELECT count(*) AS count FROM listening_events").get()).toEqual({ count: 2 });
    await importHistoryBatches(db, "lastfm", async () => ({ records: records("event-2"), nextCheckpoint: "2", hasMore: false }), deps);
    expect(db.prepare("SELECT count(*) AS count FROM listening_events").get()).toEqual({ count: 2 });
    expect(db.prepare("SELECT status FROM listening_events").all()).toEqual([{ status: "unresolved" }, { status: "unresolved" }]);
    db.close();
  });

  it("re-matches unresolved history on catalogue publication and rebuilds stats only for unique matches", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    const now = "2026-01-02T00:00:00.000Z";
    const add = (id: string, artist: string) => {
      db.prepare("INSERT INTO listening_observations(id,source,source_event_key,artist_name,album_name,track_name,started_at,provenance_json,imported_at) VALUES(?,'lastfm',?,?, 'Album','Track',?,'{}',?)").run(id, id, artist, now, now);
      db.prepare("INSERT INTO listening_events(id,status,started_at,created_at,match_evidence) VALUES(?,'unresolved',?,?,'unresolved_or_ambiguous')").run(`event-${id}`, now, now);
      db.prepare("INSERT INTO event_observations(observation_id,event_id) VALUES(?,?)").run(id, `event-${id}`);
    };
    add("one", "Artist");
    const deps = { clock: { now: () => new Date(now) }, idGenerator: (() => { let n = 0; return () => `id-${++n}`; })() };
    const snapshot = (artists: { sourceKey: string; name: string }[]) => ({
      artists, genres: [], albums: [{ sourceKey: "album", title: "Album", albumArtistKey: artists[0]!.sourceKey }],
      tracks: artists.map((artist, i) => ({ sourceKey: `track-${i}`, albumKey: "album", title: "Track", artistKeys: [artist.sourceKey], playableRef: `ref-${i}` })),
    });
    try {
      add("ambiguous", "Artist");
      db.prepare("UPDATE listening_observations SET artist_name='Other' WHERE id='ambiguous'").run();
      publishCatalogue(db, { providerId: "fixture", revision: "r1", snapshot: snapshot([{ sourceKey: "a", name: "Artist" }]) }, deps);
      expect(db.prepare("SELECT status,matched_track_id,match_evidence FROM listening_events WHERE id='event-one'").get()).toMatchObject({ status: "matched", matched_track_id: expect.any(String), match_evidence: "unique_artist_album_track" });
      const matchedTrack = db.prepare("SELECT matched_track_id FROM listening_events WHERE id='event-one'").get()?.matched_track_id;
      expect(db.prepare("SELECT play_count FROM listening_stats WHERE identity_id=?").get(String(matchedTrack))).toEqual({ play_count: 1 });
      publishCatalogue(db, { providerId: "fixture", revision: "r2", snapshot: snapshot([{ sourceKey: "a", name: "Artist" }, { sourceKey: "b", name: "Other" }, { sourceKey: "c", name: "Other" }]) }, deps);
      expect(db.prepare("SELECT status FROM listening_events WHERE id='event-ambiguous'").get()).toEqual({ status: "unresolved" });
    } finally { db.close(); }
  });
});
