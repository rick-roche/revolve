import { describe, expect, it } from "vitest";
import { NodeSqliteDatabase } from "../node-driver";
import { migrate } from "../migrations";
import { publishCatalogue, type CatalogueSnapshot } from "../catalogue-publisher";
import { createRepositories } from "../repositories";

describe("SQLite catalog and durable data", () => {
  it("persists and restores the appearance preference through app settings", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    const repositories = createRepositories(db);

    expect(repositories.getAppearancePreference()).toBe("system");
    repositories.setAppearancePreference("dark", "2026-01-01T00:00:00.000Z");
    expect(createRepositories(db).getAppearancePreference()).toBe("dark");

    db.close();
  });

  it("enables WAL and foreign keys and migrates idempotently", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    migrate(db);
    expect(db.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    expect(db.prepare("SELECT count(*) AS count FROM schema_migrations").get()).toEqual({ count: 12 });
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('labels','album_labels') ORDER BY name").all()).toEqual([{ name: "album_labels" }, { name: "labels" }]);
    expect(db.prepare("PRAGMA table_info(home_sections)").all().map(row => row.name)).toContain("refresh_counter");
    expect(db.prepare("SELECT name FROM schema_migrations WHERE version = 2").get()).toEqual({ name: "002_query_stats_and_edition_dates" });
    for (const table of ["albums", "staging_albums"]) {
      const columns = db.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name);
      expect(columns).toEqual(expect.arrayContaining(["edition_release_date_start", "edition_release_date_end", "edition_release_date_precision"]));
    }
    for (const index of ["albums_added_at_idx", "albums_release_year_idx", "albums_release_date_idx", "tracks_album_disc_track_idx", "tracks_duration_seconds_idx", "listening_stats_play_count_idx", "listening_stats_last_played_at_idx"]) {
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name=?").get(index)).toEqual({ name: index });
    }
    db.close();
  });

  it("publishes an atomic searchable catalog and preserves identities across disappearance", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    const deps = { clock: { now: () => new Date("2026-01-01T00:00:00.000Z") }, idGenerator: () => crypto.randomUUID() };
    const snapshot = {
      artists: [{ sourceKey: "a", name: "Björk" }],
      genres: [{ sourceKey: "g", name: "Electronic" }],
      albums: [{ sourceKey: "al", title: "Vespertine", albumArtistKey: "a", genreKeys: ["g"] }],
      tracks: [{ sourceKey: "t", albumKey: "al", title: "Hidden Place", durationSeconds: 200, playableRef: "ref" }],
    };
    publishCatalogue(db, { providerId: "provider", revision: "r1", snapshot }, deps);
    const repo = createRepositories(db);
    const trackId = db.prepare("SELECT identity_id FROM tracks WHERE title = ?").get("Hidden Place") as { identity_id: string };
    repo.setFavourite(trackId.identity_id, true);
    repo.appendListeningHistory({ id: "h1", identityId: trackId.identity_id, source: "observed", playedAt: "2026-01-01T00:00:00.000Z", dedupeKey: "d1" });
    expect(repo.search("Hidden")).toHaveLength(1);
    publishCatalogue(db, { providerId: "provider", revision: "r2", snapshot: { artists: [], genres: [], albums: [], tracks: [] } }, deps);
    expect(repo.isFavourite(trackId.identity_id)).toBe(true);
    expect(db.prepare("SELECT status FROM source_references WHERE source_key = ?").get("t")).toEqual({ status: "missing" });
    publishCatalogue(db, { providerId: "provider", revision: "r3", snapshot }, deps);
    expect(db.prepare("SELECT identity_id FROM tracks WHERE title = ?").get("Hidden Place")).toEqual(trackId);
    expect(repo.getListeningHistory()).toHaveLength(1);
    db.close();
  });

  it("reconciles an unambiguous exact album move and preserves its favourite", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    const deps = { clock: { now: () => new Date("2026-01-01T00:00:00.000Z") }, idGenerator: () => crypto.randomUUID() };
    const before: CatalogueSnapshot = {
      artists: [{ sourceKey: "artist", name: "Artist" }], genres: [],
      albums: [{ sourceKey: "old-album", title: "Record", albumArtistKey: "artist" }],
      tracks: [{ sourceKey: "old-track", albumKey: "old-album", title: "Song", discNumber: 1, trackNumber: 1, durationSeconds: 180, playableRef: "old" }],
    };
    publishCatalogue(db, { providerId: "p", revision: "one", snapshot: before }, deps);
    const old = db.prepare("SELECT identity_id FROM albums").get() as { identity_id: string };
    createRepositories(db).setFavourite(old.identity_id, true);
    const after: CatalogueSnapshot = {
      artists: before.artists, genres: before.genres,
      albums: [{ sourceKey: "new-album", title: "Record", albumArtistKey: "artist" }],
      tracks: [{ sourceKey: "new-track", albumKey: "new-album", title: "Song", discNumber: 1, trackNumber: 1, durationSeconds: 180, playableRef: "new" }],
    };
    publishCatalogue(db, { providerId: "p", revision: "two", snapshot: after }, deps);
    expect(db.prepare("SELECT identity_id FROM albums").get()).toEqual(old);
    expect(createRepositories(db).isFavourite(old.identity_id)).toBe(true);
    expect(db.prepare("SELECT identity_id FROM source_references WHERE source_key='new-album'").get()).toEqual(old);
    db.close();
  });

  it("can reconcile a second move using the sole active alias and unambiguous disc-track order", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    const deps = { clock: { now: () => new Date("2026-01-01T00:00:00.000Z") }, idGenerator: () => crypto.randomUUID() };
    const make = (key: string, trackKeys: string[]): CatalogueSnapshot => ({
      artists: [{ sourceKey: "artist", name: "Artist" }], genres: [],
      albums: [{ sourceKey: key, title: "Record", albumArtistKey: "artist" }],
      tracks: trackKeys.map((sourceKey, index) => ({ sourceKey, albumKey: key, title: `Song ${index + 1}`, discNumber: 1, trackNumber: index + 1, durationSeconds: 180, playableRef: sourceKey })),
    });
    publishCatalogue(db, { providerId: "p", revision: "one", snapshot: make("old", ["t1", "t2"]) }, deps);
    const original = db.prepare("SELECT identity_id FROM albums").get();
    publishCatalogue(db, { providerId: "p", revision: "two", snapshot: make("middle", ["u1", "u2"]) }, deps);
    publishCatalogue(db, { providerId: "p", revision: "three", snapshot: make("latest", ["v1", "v2"]) }, deps);
    expect(db.prepare("SELECT identity_id FROM albums").get()).toEqual(original);
    expect(db.prepare("SELECT identity_id FROM source_references WHERE provider_id='p' AND source_key='latest'").get()).toEqual(original);
    db.close();
  });

  it("does not reconcile when an exact incoming alias already claims the old identity", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    const deps = { clock: { now: () => new Date("2026-01-01T00:00:00.000Z") }, idGenerator: () => crypto.randomUUID() };
    const snapshot = (albumKeys: string[], trackPrefix: string): CatalogueSnapshot => ({
      artists: [{ sourceKey: "artist", name: "Artist" }], genres: [],
      albums: albumKeys.map(sourceKey => ({ sourceKey, title: "Record", albumArtistKey: "artist" })),
      tracks: albumKeys.map((albumKey, index) => ({ sourceKey: `${trackPrefix}${index}`, albumKey, title: "Song", discNumber: 1, trackNumber: 1, durationSeconds: 180, playableRef: "ref" })),
    });
    publishCatalogue(db, { providerId: "p", revision: "one", snapshot: snapshot(["old"], "t") }, deps);
    const old = db.prepare("SELECT identity_id FROM albums").get() as { identity_id: string };
    publishCatalogue(db, { providerId: "p", revision: "two", snapshot: snapshot(["old", "new"], "u") }, deps);
    expect(db.prepare("SELECT identity_id FROM albums WHERE title='Record' ORDER BY identity_id").all()).toHaveLength(2);
    expect(db.prepare("SELECT identity_id FROM source_references WHERE provider_id='p' AND source_key='old'").get()).toEqual(old);
    expect(db.prepare("SELECT identity_id FROM source_references WHERE provider_id='p' AND source_key='new'").get()).not.toEqual(old);
    db.close();
  });

  it("keeps the active identity when an old alias reappears alongside it", () => {
    const db = new NodeSqliteDatabase(":memory:");
    try {
      migrate(db);
      const deps = { clock: { now: () => new Date("2026-01-01T00:00:00.000Z") }, idGenerator: () => crypto.randomUUID() };
      const publish = (revision: string, keys: string[]) => publishCatalogue(db, {
        providerId: "p", revision,
        snapshot: {
          artists: [{ sourceKey: "artist", name: "Artist" }], genres: [],
          albums: keys.map(sourceKey => ({ sourceKey, title: "Record", albumArtistKey: "artist" })),
          tracks: keys.map(albumKey => ({
            sourceKey: `${albumKey}-track`, albumKey, title: "Song",
            discNumber: 1, trackNumber: 1, durationSeconds: 180, playableRef: albumKey,
          })),
        },
      }, deps);
      const identity = (key: string) => db.prepare("SELECT identity_id FROM source_references WHERE provider_id = 'p' AND source_key = ?").get(key);

      publish("one", ["old"]);
      const original = identity("old");
      publish("two", ["current"]);
      expect(identity("current")).toEqual(original);
      publish("three", ["old", "current"]);
      expect(identity("current")).toEqual(original);
      expect(identity("old")).not.toEqual(original);
      expect(db.prepare("SELECT count(*) AS count FROM albums").get()).toEqual({ count: 2 });
    } finally {
      db.close();
    }
  });

  it("preserves source track order and explicit track artist and genre relationships", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    const deps = { clock: { now: () => new Date("2026-01-01T00:00:00.000Z") }, idGenerator: () => crypto.randomUUID() };
    const snapshot = {
      artists: [{ sourceKey: "album-artist", name: "Album Artist" }, { sourceKey: "track-artist", name: "Track Artist" }],
      genres: [{ sourceKey: "g", name: "Shoegaze" }],
      albums: [{ sourceKey: "al", title: "Record", albumArtistKey: "album-artist", genreKeys: ["g"] }],
      tracks: [
        { sourceKey: "second", albumKey: "al", title: "Second", sourceOrder: 1, artistKeys: ["track-artist"], genreKeys: ["g"], playableRef: "2" },
        { sourceKey: "first", albumKey: "al", title: "First", sourceOrder: 0, playableRef: "1" },
      ],
    };
    publishCatalogue(db, { providerId: "p", revision: "one", snapshot }, deps);
    expect(db.prepare("SELECT title, source_order FROM tracks ORDER BY source_order").all()).toEqual([
      { title: "First", source_order: 0 }, { title: "Second", source_order: 1 },
    ]);
    const second = db.prepare("SELECT identity_id FROM tracks WHERE title='Second'").get() as { identity_id: string };
    const first = db.prepare("SELECT identity_id FROM tracks WHERE title='First'").get() as { identity_id: string };
    expect(db.prepare("SELECT artist_id FROM track_artists WHERE track_id=?").get(second.identity_id)).not.toEqual({ artist_id: "album-artist" });
    expect(db.prepare("SELECT count(*) AS count FROM track_genres WHERE track_id=?").get(second.identity_id)).toEqual({ count: 1 });
    expect(db.prepare("SELECT count(*) AS count FROM track_genres WHERE track_id=?").get(first.identity_id)).toEqual({ count: 0 });
    const repo = createRepositories(db);
    expect(repo.search("Shoegaze")).toHaveLength(1);
    publishCatalogue(db, { providerId: "p", revision: "two", snapshot }, deps);
    expect(db.prepare("SELECT count(*) AS count FROM track_genres").get()).toEqual({ count: 1 });
    db.close();
  });

  it("rejects duplicate supplied source order and keeps the published revision", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    const deps = { clock: { now: () => new Date() }, idGenerator: () => crypto.randomUUID() };
    publishCatalogue(db, { providerId: "p", revision: "one", snapshot: { artists: [], genres: [], albums: [], tracks: [] } }, deps);
    expect(() => publishCatalogue(db, {
      providerId: "p", revision: "two",
      snapshot: { artists: [], genres: [], albums: [{ sourceKey: "al", title: "A" }], tracks: [
        { sourceKey: "t1", albumKey: "al", title: "1", sourceOrder: 0, playableRef: "1" },
        { sourceKey: "t2", albumKey: "al", title: "2", sourceOrder: 0, playableRef: "2" },
      ] },
    }, deps)).toThrow(/source order/i);
    expect(db.prepare("SELECT revision FROM catalogue_revisions WHERE status='published'").get()).toEqual({ revision: "one" });
    db.close();
  });

  it("rolls back invalid publications without marking existing references missing", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    const deps = { clock: { now: () => new Date() }, idGenerator: () => crypto.randomUUID() };
    const snapshot = { artists: [{ sourceKey: "a", name: "Artist" }], genres: [], albums: [], tracks: [] };
    publishCatalogue(db, { providerId: "p", revision: "1", snapshot }, deps);
    expect(() => publishCatalogue(db, {
      providerId: "p", revision: "2",
      snapshot: { artists: [], genres: [], albums: [], tracks: [{ sourceKey: "bad", albumKey: "missing", title: "Bad", durationSeconds: 1, playableRef: "r" }] },
    }, deps)).toThrow();
    expect(db.prepare("SELECT revision FROM catalogue_revisions WHERE status = ?").get("published")).toEqual({ revision: "1" });
    expect(db.prepare("SELECT status FROM source_references WHERE source_key = ?").get("a")).toEqual({ status: "active" });
    db.close();
  });

  it("deduplicates history and supports file-backed WAL", async () => {
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = await mkdtemp(join(tmpdir(), "revolve-db-"));
    const db = new NodeSqliteDatabase(join(dir, "catalogue.sqlite"));
    migrate(db);
    expect(db.prepare("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
    const identity = crypto.randomUUID();
    db.prepare("INSERT INTO identities (identity_id, entity_type, created_at, canonical_name) VALUES (?, ?, ?, ?)").run(identity, "track", "2026-01-01T00:00:00.000Z", "Song");
    const repo = createRepositories(db);
    repo.appendListeningHistory({ id: "h1", identityId: identity, source: "observed", playedAt: "2026-01-01T00:00:00.000Z", dedupeKey: "same" });
    repo.appendListeningHistory({ id: "h2", identityId: identity, source: "observed", playedAt: "2026-01-01T00:00:00.000Z", dedupeKey: "same" });
    expect(repo.getListeningHistory()).toHaveLength(1);
    repo.appendListeningHistory({ id: "h3", identityId: identity, source: "lastfm", playedAt: "2026-02-01T00:00:00.000Z", dedupeKey: "later" });
    repo.appendListeningHistory({ id: "h4", identityId: identity, source: "observed", playedAt: "2025-12-01T00:00:00.000Z", dedupeKey: "earlier" });
    repo.appendListeningHistory({ id: "h5", identityId: identity, source: "observed", playedAt: "2026-03-01T00:00:00.000Z", dedupeKey: "later" });
    expect(db.prepare("SELECT play_count, last_played_at FROM listening_stats WHERE identity_id = ?").get(identity)).toEqual({ play_count: 3, last_played_at: "2026-02-01T00:00:00.000Z" });
    const backup = repo.exportPersonalState();
    db.close();
    const restored = new NodeSqliteDatabase(":memory:");
    migrate(restored);
    createRepositories(restored).restorePersonalState(backup);
    expect(createRepositories(restored).getListeningHistory()).toHaveLength(3);
    restored.close();
    await rm(dir, { recursive: true, force: true });
  });
});
