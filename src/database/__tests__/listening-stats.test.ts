import { expect, it } from "vitest";

import { createCachedLibrary } from "../../application/cached-library";
import { recordObservedPlay, rebuildListeningStats, getListeningWindowStats } from "../listening-stats";
import { NodeSqliteDatabase } from "../node-driver";
import { migrate } from "../migrations";

const now = new Date("2026-06-15T12:00:00.000Z");
const deps = { clock: { now: () => now }, idGenerator: (() => { let n = 0; return () => `generated-${++n}`; })() };
const dbWithCatalogue = () => {
  const db = new NodeSqliteDatabase(":memory:");
  migrate(db);
  const identity = db.prepare("INSERT INTO identities(identity_id,entity_type,created_at,canonical_name) VALUES(?,?,?,?)");
  identity.run("artist", "artist", now.toISOString(), "Artist");
  identity.run("album", "album", now.toISOString(), "Album");
  identity.run("track", "track", now.toISOString(), "Track");
  db.prepare("INSERT INTO artists(identity_id,name,sort_name,catalogue_revision) VALUES('artist','Artist','Artist','r')").run();
  db.prepare("INSERT INTO albums(identity_id,title,sort_title,album_artist_id,track_count,catalogue_revision) VALUES('album','Album','Album','artist',1,'r')").run();
  db.prepare("INSERT INTO tracks(identity_id,album_id,title,playable_ref,catalogue_revision) VALUES('track','album','Track','fixture','r')").run();
  db.prepare("INSERT INTO track_artists(track_id,artist_id,position) VALUES('track','artist',0)").run();
  return db;
};
const addHistory = (db: NodeSqliteDatabase, id: string, key: string, startedAt: string, trackId = "track") => {
  db.prepare(`INSERT INTO listening_observations(id,source,source_event_key,artist_name,album_name,track_name,started_at,provenance_json,imported_at)
    VALUES(?,'lastfm',?,'Artist','Album','Track',?,'{}',?)`).run(id, key, startedAt, now.toISOString());
  db.prepare("INSERT INTO listening_events(id,matched_track_id,status,started_at,created_at) VALUES(?,?,'matched',?,?)").run(`event-${id}`, trackId, startedAt, now.toISOString());
  db.prepare("INSERT INTO event_observations(observation_id,event_id) VALUES(?,?)").run(id, `event-${id}`);
};

it("links a Last.fm event within 60 seconds to one observed play and counts one canonical play", () => {
  const db = dbWithCatalogue();
  try {
    addHistory(db, "history", "history-key", "2026-06-15T11:59:30.000Z");
    const result = recordObservedPlay(db, { trackId: "track", startedAt: "2026-06-15T12:00:00.000Z", instanceKey: "observed-1", targetId: "speaker" }, deps);
    expect(result.status).toBe("linked_existing");
    expect(db.prepare("SELECT count(*) AS count FROM listening_events").get()).toEqual({ count: 1 });
    expect(db.prepare("SELECT o.source FROM event_observations eo JOIN listening_observations o ON o.id=eo.observation_id WHERE eo.event_id=? ORDER BY o.source").all(result.eventId)).toEqual([{ source: "lastfm" }, { source: "observed" }]);
    expect(db.prepare("SELECT play_count FROM listening_stats WHERE identity_id='track'").get()).toEqual({ play_count: 1 });
  } finally { db.close(); }
});

it("holds an observed play as ambiguous when multiple Last.fm candidates are within 60 seconds", () => {
  const db = dbWithCatalogue();
  try {
    addHistory(db, "h1", "k1", "2026-06-15T11:59:40.000Z");
    addHistory(db, "h2", "k2", "2026-06-15T12:00:20.000Z");
    const result = recordObservedPlay(db, { trackId: "track", startedAt: "2026-06-15T12:00:00.000Z", instanceKey: "observed", targetId: "speaker" }, deps);
    expect(result.status).toBe("ambiguous_held");
    expect(db.prepare("SELECT status FROM listening_events WHERE id=?").get(result.eventId)).toEqual({ status: "ambiguous_duplicate" });
    expect(db.prepare("SELECT play_count FROM listening_stats WHERE identity_id='track'").get()).toEqual({ play_count: 2 });
  } finally { db.close(); }
});

it("rebuilds track, album, and credited artist stats transactionally with each event credited once", () => {
  const db = dbWithCatalogue();
  try {
    addHistory(db, "h1", "k1", "2026-01-01T00:00:00.000Z");
    addHistory(db, "h2", "k2", "2026-02-01T00:00:00.000Z");
    rebuildListeningStats(db);
    expect(db.prepare("SELECT identity_id,play_count FROM listening_stats ORDER BY identity_id").all()).toEqual([
      { identity_id: "album", play_count: 2 }, { identity_id: "artist", play_count: 2 }, { identity_id: "track", play_count: 2 },
    ]);
  } finally { db.close(); }
});

it("calculates 30, 90, and 365-day windows against the supplied clock", () => {
  const db = dbWithCatalogue();
  try {
    for (const [id, date] of [["a", "2026-06-14"], ["b", "2026-05-01"], ["c", "2026-03-01"], ["d", "2025-06-01"]] as const) {
      addHistory(db, id, id, `${date}T00:00:00.000Z`);
    }
    expect(getListeningWindowStats(db, "album", now)).toEqual({
      totalPlays: 4, last30Days: 1, last90Days: 2, last365Days: 3, lastPlayedAt: "2026-06-14T00:00:00.000Z",
    });
  } finally { db.close(); }
});

it("shows a play older than 90 days on Rediscover after rebuilding canonical stats", async () => {
  const db = dbWithCatalogue();
  try {
    const library = createCachedLibrary(db, "speaker", deps);
    await library.refresh({ fetchPage: async () => ({
      consistencyToken: "fixture", nextCursor: null, counts: { albums: 1, tracks: 1, genres: 0, artists: 1 },
      snapshot: { artists: [{ sourceKey: "artist", name: "Artist" }], albums: [{ sourceKey: "album", title: "Album", albumArtistKey: "artist" }], tracks: [{ sourceKey: "track", albumKey: "album", title: "Track", playableRef: "fixture" }], genres: [] },
    }) });
    const trackId = library.queries.search("Track").tracks[0]?.id;
    if (!trackId) throw new Error("Missing published track");
    addHistory(db, "old", "old-key", "2026-01-01T00:00:00.000Z", trackId);
    rebuildListeningStats(db);
    expect(library.getHomeRails()?.find(rail => rail.id === "rediscover")?.items).toMatchObject([
      { title: "Album", detail: "Rediscovery v1 · 1 recorded plays · last played 2026-01-01" },
    ]);
  } finally { db.close(); }
});
