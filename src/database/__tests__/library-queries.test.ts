import { describe, expect, it } from "vitest";
import { NodeSqliteDatabase } from "../node-driver";
import { migrate } from "../migrations";
import { publishCatalogue } from "../catalogue-publisher";
import { createLibraryQueries } from "../library-queries";

describe("published catalogue queries", () => {
  it("pages and filters real SQLite rows and searches punctuation safely across entity types", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    publishCatalogue(db, {
      providerId: "fixture", revision: "one",
      snapshot: {
        artists: [{ sourceKey: "a", name: "Björk" }],
        genres: [{ sourceKey: "g", name: "Art-Pop" }],
        albums: [{ sourceKey: "al", title: "Post – Live", albumArtistKey: "a", genreKeys: ["g"] }],
        tracks: [{ sourceKey: "t", albumKey: "al", title: "Army of Me", trackNumber: 1, durationSeconds: 240, playableRef: "synthetic" }],
      },
    }, { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: (() => { let n = 0; return () => `id-${++n}`; })() });
    const q = createLibraryQueries(db);
    expect(q.listAlbums(0, 1).items[0]).toMatchObject({ title: "Post – Live", artistName: "Björk" });
    expect(q.listAlbums(0, 10, { genreId: "id-2" }).items).toHaveLength(1);
    expect(q.listTracks(0, 10, { artistId: "id-1" }).items[0]).toMatchObject({ title: "Army of Me" });
    expect(q.getAlbum("id-3")).toMatchObject({ artistId: "id-1", genres: [{ id: "id-2", name: "Art-Pop" }], tracks: [{ id: "id-4" }] });
    expect(q.getArtist("id-1")?.albums).toHaveLength(1);
    expect(q.getGenre("id-2")?.albums).toHaveLength(1);
    expect(q.search('Björk" OR *').artists).toHaveLength(0);
    expect(q.search("bjork").artists).toHaveLength(1);
    expect(q.search("Art-Pop").genres).toHaveLength(1);
    expect(q.search('" OR *')).toEqual({ albums: [], artists: [], genres: [], tracks: [] });
    expect(() => q.listTracks(-1, 10)).toThrow(RangeError);
    db.close();
  });
});
