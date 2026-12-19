import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { createCachedLibrary } from "../../application/cached-library";
import { createDemoCatalogueSource } from "../../providers/simulator/catalogue-source";
import { NodeSqliteDatabase } from "../node-driver";

const deps = { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: () => crypto.randomUUID() };

it("resolves only active source references for the requested album and its track", async () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    const library = createCachedLibrary(db, "speaker", deps);
    await library.refresh({ fetchPage: async () => ({
      consistencyToken: "fixture", nextCursor: null,
      counts: { albums: 2, tracks: 2, genres: 0, artists: 0 },
      snapshot: {
        artists: [], genres: [],
        albums: [{ sourceKey: "a", title: "First" }, { sourceKey: "b", title: "Second" }],
        tracks: [
          { sourceKey: "ta", albumKey: "a", title: "One", playableRef: "a" },
          { sourceKey: "tb", albumKey: "b", title: "Two", playableRef: "b" },
        ],
      },
    }) });
    const first = library.queries.search("First").albums[0]!;
    const one = library.queries.search("One").tracks[0]!;
    const two = library.queries.search("Two").tracks[0]!;
    expect(library.getPlaybackSource(first.id, one.id)).toEqual({ albumKey: "a", trackKey: "ta" });
    expect(library.getPlaybackSource(first.id)).toEqual({ albumKey: "a" });
    expect(() => library.getPlaybackSource(first.id, two.id)).toThrow(/track/i);
    db.prepare("UPDATE source_references SET status='missing' WHERE source_key='a'").run();
    expect(() => library.getPlaybackSource(first.id)).toThrow(/source/i);
  } finally {
    db.close();
  }
});

it("reopens the published library without contacting the source and retains it after a failed refresh", async () => {
  const directory = mkdtempSync(join(tmpdir(), "revolve-library-"));
  const path = join(directory, "library.sqlite");
  let db = new NodeSqliteDatabase(path);
  try {
    const library = createCachedLibrary(db, "speaker", deps);
    expect(library.getRevision()).toBeNull();
    expect(library.getHomeRails()).toBeNull();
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
    const rails = reopened.getHomeRails();
    expect(rails?.map(({ id, items }) => [id, items.map(item => item.title)])).toEqual([
      ["recently-added", []],
      ["new", []],
      ["rediscover", []],
      ["random-albums", ["First Light"]],
      ["random-artists", []],
      ["favourite-albums", []],
    ]);

    await expect(reopened.refresh({ fetchPage: async () => { throw new Error("Offline"); } })).rejects.toThrow("Offline");
    expect(reopened.getRevision()).toBe(revision);
    expect(reopened.queries.search("window").tracks).toEqual(published);
    expect(reopened.getHomeRails()).toEqual(rails);
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it("keeps addition provenance, original release precision, and recorded history separate on Home", async () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    const library = createCachedLibrary(db, "speaker", {
      ...deps, clock: { now: () => new Date("2026-06-15T12:00:00Z") },
    });
    const original = [
      { sourceKey: "known", title: "Known", releaseYear: 2025, addedAt: "2025-11-02T00:00:00Z", albumArtistKey: "artist" },
      { sourceKey: "unknown", title: "Unknown" },
      { sourceKey: "future", title: "Future", releaseYear: 2027 },
    ];
    const sync = (albums: typeof original) => library.refresh({
      fetchPage: async () => ({
        consistencyToken: "fixture",
        nextCursor: null,
        counts: { albums: albums.length, tracks: 0, genres: 0, artists: 1 },
        snapshot: { albums, artists: [{ sourceKey: "artist", name: "Fixture Artist" }], tracks: [], genres: [] },
      }),
    });
    await sync(original);
    await sync([...original, { sourceKey: "inferred", title: "Inferred", releaseYear: 2026 }]);
    const [known] = library.queries.search("Known").albums.filter(album => album.title === "Known");
    if (!known) throw new Error("Missing fixture album");
    db.prepare("INSERT INTO listening_stats VALUES (?, ?, ?)").run(known.id, 2, "2025-01-01T00:00:00.000Z");
    db.prepare("INSERT INTO favourites VALUES (?, ?)").run(known.id, "2025-01-01T00:00:00.000Z");
    const rails = library.getHomeRails();
    expect(rails?.find(rail => rail.id === "recently-added")?.items).toMatchObject([
      { title: "Inferred", detail: "First seen 2026-06-15" },
      { title: "Known", subtitle: "Fixture Artist", detail: "Added 2025-11-02" },
    ]);
    expect(rails?.find(rail => rail.id === "new")?.items).toMatchObject([
      { title: "Inferred", detail: "Released 2026" },
      { title: "Known", detail: "Released 2025" },
    ]);
    expect(rails?.find(rail => rail.id === "rediscover")?.items).toMatchObject([
      { title: "Known", detail: "Rediscovery v1 · 2 recorded plays · Favourite · last played 2025-01-01" },
    ]);
    expect(rails?.find(rail => rail.id === "favourite-albums")?.items.map(item => item.id)).toEqual([known.id]);
  } finally {
    db.close();
  }
});

it("caps a Home preview at 12 and preserves explicit browsing beyond it", async () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    const library = createCachedLibrary(db, "speaker", deps);
    const albums = Array.from({ length: 15 }, (_, index) => ({ sourceKey: `album-${index}`, title: `Fixture ${index}` }));
    await library.refresh({
      fetchPage: async () => ({
        consistencyToken: "fixture",
        nextCursor: null,
        counts: { albums: albums.length, tracks: 0, genres: 0, artists: 0 },
        snapshot: { albums, artists: [], tracks: [], genres: [] },
      }),
    });
    const preview = library.getHomeRails()?.find(rail => rail.id === "random-albums");
    expect(new Set(preview?.items.map(item => item.id)).size).toBe(12);
    expect(library.queries.listAlbums().items).toHaveLength(15);
  } finally {
    db.close();
  }
});

it("refreshes only the selected random rail and persists its order after reopening", async () => {
  const directory = mkdtempSync(join(tmpdir(), "revolve-rail-refresh-"));
  const path = join(directory, "library.sqlite");
  let db = new NodeSqliteDatabase(path);
  try {
    const library = createCachedLibrary(db, "speaker", deps);
    const artists = Array.from({ length: 15 }, (_, index) => ({ sourceKey: `artist-${index}`, name: `Artist ${index}` }));
    const albums = artists.map((artist, index) => ({
      sourceKey: `album-${index}`, title: `Album ${index}`, albumArtistKey: artist.sourceKey,
    }));
    await library.refresh({
      fetchPage: async () => ({
        consistencyToken: "fixture",
        nextCursor: null,
        counts: { albums: albums.length, tracks: 0, genres: 0, artists: artists.length },
        snapshot: { albums, artists, tracks: [], genres: [] },
      }),
    });
    const order = (railId: "random-albums" | "random-artists") =>
      library.getHomeRails()?.find(rail => rail.id === railId)?.items.map(item => item.id);
    const albumOrder = order("random-albums");
    const artistOrder = order("random-artists");
    const refreshed = library.refreshHomeRail("random-albums");
    const refreshedAlbumOrder = refreshed?.find(rail => rail.id === "random-albums")?.items.map(item => item.id);
    expect(refreshedAlbumOrder).not.toEqual(albumOrder);
    expect(order("random-artists")).toEqual(artistOrder);

    db.close();
    db = new NodeSqliteDatabase(path);
    const reopened = createCachedLibrary(db, "speaker", deps);
    expect(reopened.getHomeRails()?.find(rail => rail.id === "random-albums")?.items.map(item => item.id)).toEqual(refreshedAlbumOrder);
    expect(reopened.getHomeRails()?.find(rail => rail.id === "random-artists")?.items.map(item => item.id)).toEqual(artistOrder);
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it("paginates random albums in seeded Home order and rejects a cursor after rail refresh", async () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    const library = createCachedLibrary(db, "speaker", deps);
    const albums = Array.from({ length: 15 }, (_, index) => ({ sourceKey: `album-${index}`, title: `Album ${index}` }));
    await library.refresh({
      fetchPage: async () => ({
        consistencyToken: "fixture",
        nextCursor: null,
        counts: { albums: albums.length, tracks: 0, genres: 0, artists: 0 },
        snapshot: { albums, artists: [], tracks: [], genres: [] },
      }),
    });
    const homeOrder = library.getHomeRails()?.find(rail => rail.id === "random-albums")?.items.map(item => item.id);
    const firstPage = library.getHomeRailPage("random-albums", { pageSize: 10 });
    expect(firstPage?.items.map(item => item.id)).toEqual(homeOrder?.slice(0, 10));
    expect(firstPage?.items).toHaveLength(10);
    expect(firstPage?.nextCursor).toBeTruthy();
    const cursor = firstPage?.nextCursor;
    if (!cursor) throw new Error("Missing next page cursor");
    const secondPage = library.getHomeRailPage("random-albums", { pageSize: 10, cursor });
    expect(secondPage?.items).toHaveLength(5);
    expect([...firstPage!.items, ...secondPage!.items].map(item => item.id)).toEqual(
      library.getHomeRailPage("random-albums", { pageSize: 15 })?.items.map(item => item.id),
    );
    library.refreshHomeRail("random-albums");
    expect(() => library.getHomeRailPage("random-albums", { pageSize: 10, cursor })).toThrow();
  } finally {
    db.close();
  }
});

it("persists independent album, artist, and track favourites across reopening", async () => {
  const directory = mkdtempSync(join(tmpdir(), "revolve-favourite-"));
  const path = join(directory, "library.sqlite");
  let db = new NodeSqliteDatabase(path);
  try {
    const library = createCachedLibrary(db, "demo", deps);
    await library.refresh(createDemoCatalogueSource());
    const album = library.queries.listAlbums().items[0];
    const artist = library.queries.listArtists().items[0];
    const track = library.queries.listTracks().items[0];
    if (!album || !artist || !track) throw new Error("Missing demo entities");
    expect(library.isAlbumFavourite(album.id)).toBe(false);
    library.setAlbumFavourite(album.id, true);
    library.setFavourite(artist.id, true);
    library.setFavourite(track.id, true);
    expect(library.isFavourite(artist.id)).toBe(true);
    expect(library.isFavourite(track.id)).toBe(true);
    expect(library.isFavourite(album.id)).toBe(true);
    library.setFavourite(artist.id, false);
    expect(library.isFavourite(album.id)).toBe(true);
    expect(library.isFavourite(track.id)).toBe(true);
    library.setFavourite(artist.id, true);
    db.close();
    db = new NodeSqliteDatabase(path);
    const reopened = createCachedLibrary(db, "demo", deps);
    expect(reopened.isAlbumFavourite(album.id)).toBe(true);
    expect(reopened.isFavourite(artist.id)).toBe(true);
    expect(reopened.isFavourite(track.id)).toBe(true);
    expect(reopened.getHomeRails()?.find(rail => rail.id === "favourite-albums")?.items.map(item => item.id)).toContain(album.id);
    reopened.setAlbumFavourite(album.id, false);
    expect(reopened.isAlbumFavourite(album.id)).toBe(false);
    expect(reopened.getHomeRails()?.find(rail => rail.id === "favourite-albums")?.items).toEqual([]);
    expect(() => reopened.setAlbumFavourite("missing-album", true)).toThrow();
    expect(() => reopened.setFavourite("missing-id", true)).toThrow();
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
