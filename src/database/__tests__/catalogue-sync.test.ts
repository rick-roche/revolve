import { describe, expect, it } from "vitest";
import { NodeSqliteDatabase } from "../node-driver";
import { migrate } from "../migrations";
import { syncCatalogue, type CataloguePage } from "../catalogue-sync";

describe("catalogue sync", () => {
  it("publishes only a complete consistent paginated snapshot", async () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    const deps = { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: () => crypto.randomUUID() };
    const page = (revision: string, nextCursor: string | null, track: boolean): CataloguePage => ({
      revision, counts: { artists: 1, genres: 0, albums: 1, tracks: 1 },
      snapshot: { artists: track ? [{ sourceKey: "a", name: "Artist" }] : [], genres: [], albums: track ? [{ sourceKey: "al", title: "Album" }] : [], tracks: track ? [{ sourceKey: "t", albumKey: "al", title: "Track", playableRef: "ref" }] : [] },
      nextCursor,
    });
    await expect(syncCatalogue(db, { fetchPage: async cursor => cursor === null ? page("r1", "next", true) : page("r1", null, false) }, "p", "r1", deps)).resolves.toBeUndefined();
    expect(db.prepare("SELECT revision FROM catalogue_revisions WHERE status='published'").get()).toEqual({ revision: "r1" });
    await expect(syncCatalogue(db, { fetchPage: async cursor => cursor === null ? page("r2", "next", true) : page("drift", null, false) }, "p", "r2", deps)).rejects.toThrow();
    expect(db.prepare("SELECT revision FROM catalogue_revisions WHERE status='published'").get()).toEqual({ revision: "r1" });
    expect(db.prepare("SELECT status FROM source_references WHERE source_key='t'").get()).toEqual({ status: "active" });
    db.close();
  });
});
