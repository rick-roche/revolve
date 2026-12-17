import { describe, expect, it } from "vitest";
import { NodeSqliteDatabase } from "../node-driver";
import { migrate } from "../migrations";
import { publishCatalogue } from "../catalogue-publisher";
import { createRepositories } from "../repositories";

describe("SQLite catalog and durable data", () => {
  it("enables WAL and foreign keys and migrates idempotently", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    migrate(db);
    expect(db.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    expect(db.prepare("SELECT count(*) AS count FROM schema_migrations").get()).toEqual({ count: 1 });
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
    const backup = repo.exportPersonalState();
    db.close();
    const restored = new NodeSqliteDatabase(":memory:");
    migrate(restored);
    createRepositories(restored).restorePersonalState(backup);
    expect(createRepositories(restored).getListeningHistory()).toHaveLength(1);
    restored.close();
    await rm(dir, { recursive: true, force: true });
  });
});
