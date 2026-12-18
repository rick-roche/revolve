import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { createCachedLibrary } from "../../application/cached-library";
import { createDemoCatalogueSource } from "../../providers/simulator/catalogue-source";
import { NodeSqliteDatabase } from "../node-driver";

const deps = { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: () => crypto.randomUUID() };

it("reopens the published library without contacting the source and retains it after a failed refresh", async () => {
  const directory = mkdtempSync(join(tmpdir(), "revolve-library-"));
  const path = join(directory, "library.sqlite");
  let db = new NodeSqliteDatabase(path);
  try {
    const library = createCachedLibrary(db, "speaker", deps);
    expect(library.getRevision()).toBeNull();
    const revision = await library.refresh({
      fetchPage: async () => ({
        consistencyToken: "fixture",
        nextCursor: null,
        counts: { albums: 1, tracks: 1, genres: 0, artists: 0 },
        snapshot: {
          genres: [], artists: [],
          albums: [{ sourceKey: "album-1", title: "First Light" }],
          tracks: [{ sourceKey: "track-1", albumKey: "album-1", title: "Open Window", playableRef: "fixture" }],
        },
      }),
    });
    const published = library.queries.search("window").tracks;
    expect(published).toMatchObject([{ title: "Open Window", albumTitle: "First Light" }]);
    db.close();
    db = new NodeSqliteDatabase(path);
    const reopened = createCachedLibrary(db, "speaker", deps);
    expect(reopened.getRevision()).toBe(revision);
    expect(reopened.queries.search("window").tracks).toEqual(published);

    await expect(reopened.refresh({ fetchPage: async () => { throw new Error("Offline"); } })).rejects.toThrow("Offline");
    expect(reopened.getRevision()).toBe(revision);
    expect(reopened.queries.search("window").tracks).toEqual(published);
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it("publishes the demo albums, multi-disc tracks, and searchable synthetic genres", async () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    const library = createCachedLibrary(db, "demo", deps);
    await library.refresh(createDemoCatalogueSource());
    const [album] = library.queries.search("remaster").albums;
    expect(album).toMatchObject({ title: "First Light (Remaster Edition)", trackCount: 24 });
    if (!album) throw new Error("Missing demo album");
    const tracks = library.queries.listTracks(0, 50, { albumId: album.id }).items;
    expect(tracks.map(track => track.discNumber)).toEqual([
      1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3,
    ]);
    const [genre] = library.queries.search("ambient").genres;
    expect(genre).toMatchObject({ name: "Ambient" });
    if (!genre) throw new Error("Missing demo genre");
    expect(library.queries.listAlbums(0, 50, { genreId: genre.id }).items).toContainEqual(album);
  } finally {
    db.close();
  }
});
