import { describe, expect, it } from "vitest";
import { NodeSqliteDatabase } from "../node-driver";
import { migrate } from "../migrations";
import { syncCatalogue, type CataloguePage } from "../catalogue-sync";

describe("catalogue sync", () => {
  it("publishes only a complete consistent paginated snapshot", async () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    const deps = { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: () => crypto.randomUUID() };
    const page = (token: string, nextCursor: string | null, track: boolean): CataloguePage => ({
      consistencyToken: token, counts: { artists: 1, genres: 0, albums: 1, tracks: 1 },
      snapshot: { artists: track ? [{ sourceKey: "a", name: "Artist" }] : [], genres: [], albums: track ? [{ sourceKey: "al", title: "Album" }] : [], tracks: track ? [{ sourceKey: "t", albumKey: "al", title: "Track", playableRef: "ref" }] : [] },
      nextCursor,
    });
    await expect(syncCatalogue(db, { fetchPage: async cursor => cursor === null ? page("token-1", "next", true) : page("token-1", null, false) }, "p", "local-r1", deps)).resolves.toBeUndefined();
    expect(db.prepare("SELECT revision FROM catalogue_revisions WHERE status='published'").get()).toEqual({ revision: "local-r1" });
    await expect(syncCatalogue(db, { fetchPage: async cursor => cursor === null ? page("token-2", "next", true) : page("drift", null, false) }, "p", "local-r2", deps)).rejects.toThrow();
    expect(db.prepare("SELECT revision FROM catalogue_revisions WHERE status='published'").get()).toEqual({ revision: "local-r1" });
    expect(db.prepare("SELECT status FROM source_references WHERE source_key='t'").get()).toEqual({ status: "active" });
    db.close();
  });

  it("populates catalogue labels but preserves MusicBrainz and manual labels on republish", async () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    const deps = { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: () => crypto.randomUUID() };
    const publish = async (label: string) => syncCatalogue(db, { fetchPage: async () => ({
      consistencyToken: label, counts: { artists: 1, genres: 0, albums: 1, tracks: 1 },
      snapshot: { artists: [{ sourceKey: "a", name: "Artist" }], genres: [], albums: [{ sourceKey: "al", title: "Album", label }], tracks: [{ sourceKey: "t", albumKey: "al", title: "Track", playableRef: "ref" }] },
      nextCursor: null,
    }) }, "p", label, deps);
    await publish("Catalogue Press");
    const albumId = db.prepare("SELECT identity_id FROM albums").get()?.identity_id as string;
    expect(db.prepare("SELECT l.name,al.source FROM album_labels al JOIN labels l ON l.id=al.label_id WHERE album_id=?").get(albumId)).toEqual({ name: "Catalogue Press", source: "catalogue" });
    db.prepare("DELETE FROM album_labels WHERE album_id=?").run(albumId);
    db.prepare("INSERT INTO labels VALUES('mb','MusicBrainz Press','mb',1)").run();
    db.prepare("INSERT INTO album_labels VALUES(?,'mb','musicbrainz')").run(albumId);
    await publish("Changed Catalogue");
    expect(db.prepare("SELECT l.name,al.source FROM album_labels al JOIN labels l ON l.id=al.label_id WHERE album_id=?").get(albumId)).toEqual({ name: "MusicBrainz Press", source: "musicbrainz" });
    db.close();
  });

  it("rejects malformed, duplicate, or over-counted page data without replacing the snapshot", async () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    const deps = { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: () => crypto.randomUUID() };
    const valid: CataloguePage = { consistencyToken: "stable", counts: { artists: 1, genres: 0, albums: 0, tracks: 0 }, snapshot: { artists: [{ sourceKey: "a", name: "Artist" }], genres: [], albums: [], tracks: [] }, nextCursor: null };
    await syncCatalogue(db, { fetchPage: async () => valid }, "p", "r1", deps);
    for (const bad of [
      { ...valid, counts: { ...valid.counts, artists: Number.NaN } },
      { ...valid, counts: { ...valid.counts, artists: -1 } },
      { ...valid, snapshot: { ...valid.snapshot, artists: [{ sourceKey: " ", name: "Bad" }] } },
      { ...valid, snapshot: { ...valid.snapshot, artists: [...valid.snapshot.artists, ...valid.snapshot.artists] } },
    ]) await expect(syncCatalogue(db, { fetchPage: async () => bad }, "p", "bad", deps)).rejects.toThrow();
    await expect(syncCatalogue(db, { fetchPage: async () => { throw new Error("offline"); } }, "p", "failed", deps)).rejects.toThrow("offline");
    const repeated = { ...valid, nextCursor: "again" };
    await expect(syncCatalogue(db, { fetchPage: async () => repeated }, "p", "loop", deps)).rejects.toThrow();
    expect(db.prepare("SELECT revision FROM catalogue_revisions WHERE status='published'").get()).toEqual({ revision: "r1" });
    expect(db.prepare("SELECT status FROM source_references WHERE source_key='a'").get()).toEqual({ status: "active" });
    db.close();
  });

  it("rejects overlapping syncs for one database, then permits recovery", async () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    const deps = { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: () => crypto.randomUUID() };
    let release!: (page: CataloguePage) => void;
    const blocked = new Promise<CataloguePage>(resolve => { release = resolve; });
    const source = { fetchPage: () => blocked };
    const first = syncCatalogue(db, source, "p", "r1", deps);
    await expect(syncCatalogue(db, { fetchPage: async () => { throw new Error("must not fetch"); } }, "p", "r2", deps)).rejects.toThrow("already in progress");
    release({ consistencyToken: "v", counts: { artists: 0, genres: 0, albums: 0, tracks: 0 }, snapshot: { artists: [], genres: [], albums: [], tracks: [] }, nextCursor: null });
    await first;
    const controller = new AbortController();
    controller.abort();
    await expect(syncCatalogue(db, { fetchPage: async () => { throw new Error("must not fetch"); } }, "p", "r3", deps, controller.signal)).rejects.toThrow();
    await syncCatalogue(db, { fetchPage: async () => ({ consistencyToken: "v", counts: { artists: 0, genres: 0, albums: 0, tracks: 0 }, snapshot: { artists: [], genres: [], albums: [], tracks: [] }, nextCursor: null }) }, "p", "r4", deps);
    db.close();
  });
});
