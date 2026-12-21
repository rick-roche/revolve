import { describe, expect, it } from "vitest";
import { NodeSqliteDatabase } from "../node-driver";
import { migrate } from "../migrations";
import { publishCatalogue } from "../catalogue-publisher";
import { createLibraryQueries } from "../library-queries";

describe("published catalogue queries", () => {
  it("returns up to four distinct album artwork paths for artists, preferring their own albums", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    publishCatalogue(db, { providerId: "fixture", revision: "artist-artwork", snapshot: {
      artists: [{ sourceKey: "artist", name: "Artist" }, { sourceKey: "guest", name: "Guest" }],
      genres: [],
      albums: [
        { sourceKey: "own-z", title: "Own Z", albumArtistKey: "artist", artworkUri: "shared" },
        { sourceKey: "own-a", title: "Own A", albumArtistKey: "artist", artworkUri: "own-a" },
        { sourceKey: "own-b", title: "Own B", albumArtistKey: "artist", artworkUri: "own-b" },
        { sourceKey: "own-c", title: "Own C", albumArtistKey: "artist", artworkUri: "own-c" },
        { sourceKey: "own-d", title: "Own D", albumArtistKey: "artist", artworkUri: "own-d" },
        { sourceKey: "guest", title: "Guest", albumArtistKey: "guest", artworkUri: "guest-art" },
      ],
      tracks: [{ sourceKey: "guest-track", albumKey: "guest", title: "Guest track", artistKeys: ["artist"], playableRef: "fixture" }],
    } }, { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: (() => { let n = 0; return () => `art-${++n}`; })() });
    const queries = createLibraryQueries(db);
    expect(queries.listArtists().items.find(artist => artist.id === "art-1")).toMatchObject({
      artworkUris: ["own-a", "own-b", "own-c", "own-d"],
      artworkUri: "own-a",
    });
    db.close();
  });

  it("keeps stable IDs as deterministic ties across artist and year page boundaries", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    publishCatalogue(db, { providerId: "fixture", revision: "sorting-ties", snapshot: {
      artists: [{ sourceKey: "artist", name: "Equal" }],
      genres: [],
      albums: ["one", "two", "three"].map(sourceKey => ({
        sourceKey, title: "Same", albumArtistKey: "artist", releaseYear: 2000,
      })),
      tracks: [],
    } }, { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: (() => { let n = 0; return () => `tie-${++n}`; })() });
    const q = createLibraryQueries(db);
    const stableIds = q.listAlbums(0, 3).items.map(item => item.id);
    for (const sort of ["artist", "year"] as const) {
      expect([...q.listAlbums(0, 1, { sort }).items, ...q.listAlbums(1, 2, { sort }).items].map(item => item.id)).toEqual(stableIds);
    }
    db.close();
  });

  it("orders albums globally by artist or newest year with unknown years last across pages", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    publishCatalogue(db, { providerId: "fixture", revision: "sorting", snapshot: {
      artists: [{ sourceKey: "z", name: "Zulu" }, { sourceKey: "a", name: "Alpha" }],
      genres: [],
      albums: [
        { sourceKey: "one", title: "Same", albumArtistKey: "z", releaseYear: 2000 },
        { sourceKey: "two", title: "Same", albumArtistKey: "a" },
        { sourceKey: "three", title: "Older", albumArtistKey: "a", releaseYear: 1990 },
        { sourceKey: "four", title: "Newer", albumArtistKey: "z", releaseYear: 2020 },
      ], tracks: [],
    } }, { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: (() => { let n = 0; return () => `sort-${++n}`; })() });
    const q = createLibraryQueries(db);
    expect(q.listAlbums(0, 1, { sort: "artist" }).items[0]).toMatchObject({ title: "Older", artistName: "Alpha" });
    expect(q.listAlbums(1, 3, { sort: "artist" }).items.map(item => [item.title, item.artistName])).toEqual([
      ["Same", "Alpha"], ["Newer", "Zulu"], ["Same", "Zulu"],
    ]);
    expect([...q.listAlbums(0, 2, { sort: "year" }).items, ...q.listAlbums(2, 2, { sort: "year" }).items].map(item => [item.title, item.releaseYear])).toEqual([
      ["Newer", 2020], ["Same", 2000], ["Older", 1990], ["Same", null],
    ]);
    db.close();
  });
  it("separates album-artist albums from explicitly credited tracks by stable artist ID", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    publishCatalogue(db, {
      providerId: "fixture", revision: "artist-roles",
      snapshot: {
        artists: [{ sourceKey: "album-artist", name: "Shared Name" }, { sourceKey: "guest", name: "Shared Name" }],
        genres: [],
        albums: [{ sourceKey: "album", title: "Guest Appearance", albumArtistKey: "album-artist" }],
        tracks: [{ sourceKey: "track", albumKey: "album", title: "Guest Track", artistKeys: ["guest"], playableRef: "synthetic" }],
      },
    }, { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: (() => { let n = 0; return () => `role-${++n}`; })() });
    const queries = createLibraryQueries(db);

    expect(queries.getArtist("role-2")).toMatchObject({ id: "role-2", name: "Shared Name" });
    expect(queries.listAlbums(0, 50, { artistId: "role-2" }).items).toEqual([]);
    expect(queries.listTracks(0, 50, { artistId: "role-2" }).items.map(item => item.id)).toEqual(["role-4"]);
    expect(queries.listAlbums(0, 50, { artistId: "role-1" }).items.map(item => item.id)).toEqual(["role-3"]);
    expect(queries.listTracks(0, 50, { artistId: "role-1" }).items).toEqual([]);
    db.close();
  });

  it("lists album artists by album ownership and filters before deterministic sorting and paging", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    publishCatalogue(db, { providerId: "fixture", revision: "album-artist-filter", snapshot: {
      artists: [
        { sourceKey: "album", name: "Shared Name" },
        { sourceKey: "guest", name: "Shared Name" },
        { sourceKey: "other", name: "Zulu" },
      ],
      genres: [],
      albums: [
        { sourceKey: "a", title: "Zulu", albumArtistKey: "album" },
        { sourceKey: "b", title: "Alpha", albumArtistKey: "album" },
        { sourceKey: "c", title: "Middle", albumArtistKey: "other" },
      ],
      tracks: [{ sourceKey: "track", albumKey: "c", title: "Guest credit", artistKeys: ["guest"], playableRef: "synthetic" }],
    } }, { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: (() => { let n = 0; return () => `album-role-${++n}`; })() });
    const queries = createLibraryQueries(db);

    expect(queries.listAlbumArtists(0, 1).items.map(artist => artist.id)).toEqual(["album-role-1"]);
    expect(queries.listAlbumArtists(1, 1).items.map(artist => artist.id)).toEqual(["album-role-3"]);
    expect(queries.listAlbumArtists(2, 1).items).toEqual([]);
    expect(queries.listAlbums(0, 1, { artistId: "album-role-1", sort: "title" }).items.map(album => album.title)).toEqual(["Alpha"]);
    expect(queries.listAlbums(1, 1, { artistId: "album-role-1", sort: "title" }).items.map(album => album.title)).toEqual(["Zulu"]);
    expect(queries.listAlbums(0, 10, { artistId: "album-role-2" }).items).toEqual([]);
    db.close();
  });

  it("filters albums by direct or linked-track genre, deduplicates results, and composes artist", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    publishCatalogue(db, { providerId: "fixture", revision: "album-genre-filter", snapshot: {
      artists: [{ sourceKey: "a", name: "Alpha" }, { sourceKey: "b", name: "Beta" }],
      genres: [{ sourceKey: "direct", name: "Direct" }, { sourceKey: "track", name: "Track" }],
      albums: [
        { sourceKey: "one", title: "One", albumArtistKey: "a", genreKeys: ["direct", "track"] },
        { sourceKey: "two", title: "Two", albumArtistKey: "b" },
      ],
      tracks: [
        { sourceKey: "one-track", albumKey: "one", title: "One track", genreKeys: ["track"], playableRef: "one" },
        { sourceKey: "two-track", albumKey: "two", title: "Two track", genreKeys: ["track"], playableRef: "two" },
      ],
    } }, { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: (() => { let n = 0; return () => `ag-${++n}`; })() });
    const q = createLibraryQueries(db);
    const genres = q.listGenres(0, 50).items;
    const artists = q.listAlbumArtists(0, 50).items;
    const albums = q.listAlbums(0, 50).items;
    const albumIds = albums.map(item => item.id).sort();
    expect(q.listAlbums(0, 50, { genreId: genres.find(item => item.name === "Direct")!.id }).items).toHaveLength(1);
    expect(q.listAlbums(0, 50, { genreId: genres.find(item => item.name === "Track")!.id }).items.map(item => item.id).sort()).toEqual(albumIds);
    expect(q.listAlbums(0, 50, { genreId: genres[0]!.id, artistId: artists[0]!.id }).items.map(item => item.id)).toEqual([albums.find(item => item.artistId === artists[0]!.id)!.id]);
    expect(q.listAlbumGenres(0, 50).items.map(item => item.id)).toEqual(genres.map(item => item.id));
    db.close();
  });

  it("lists only genres attached to albums or tracks in cached albums, with stable paging", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    publishCatalogue(db, { providerId: "fixture", revision: "album-genre-options", snapshot: {
      artists: [],
      genres: [
        { sourceKey: "unused", name: "Unused" },
        { sourceKey: "track-only", name: "Track only" },
        { sourceKey: "direct", name: "Direct" },
        { sourceKey: "sparse", name: "Sparse" },
      ],
      albums: [
        { sourceKey: "direct-album", title: "Direct album", genreKeys: ["direct"] },
        { sourceKey: "track-album", title: "Track album" },
      ],
      tracks: [{ sourceKey: "track", albumKey: "track-album", title: "Track", genreKeys: ["track-only"], playableRef: "synthetic" }],
    } }, { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: (() => { let n = 0; return () => `option-${++n}`; })() });
    const q = createLibraryQueries(db);
    expect(q.listAlbumGenres(0, 1).items.map(item => item.name)).toEqual(["Direct"]);
    expect(q.listAlbumGenres(1, 1).items.map(item => item.name)).toEqual(["Track only"]);
    expect(q.listAlbumGenres(2, 1).items).toEqual([]);
    db.close();
  });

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
    expect(q.getAlbum("id-3")).toMatchObject({ artistId: "id-1", genres: [{ id: "id-2", name: "Art-Pop" }] });
    expect(q.getTrack("id-4")).toMatchObject({ id: "id-4", albumId: "id-3", title: "Army of Me", trackNumber: 1, durationSeconds: 240, albumTitle: "Post – Live", albumArtistName: "Björk" });
    expect(q.getTrack("not-cached")).toBeUndefined();
    expect(q.listTracks(0, 10, { albumId: "id-3" }).items).toHaveLength(1);
    expect(q.getArtist("id-1")).toEqual({ id: "id-1", name: "Björk", sortName: "Björk", artworkUri: null, artworkUris: [] });
    expect(q.getGenre("id-2")?.albums).toHaveLength(1);
    expect(q.search('Björk" OR *').artists).toHaveLength(0);
    expect(q.search("bjork").artists).toHaveLength(1);
    const genre = db.prepare("SELECT identity_id FROM genres").get()?.identity_id;
    if (typeof genre !== "string") throw new Error("Fixture genre identity missing");
    db.prepare("INSERT INTO catalogue_fts VALUES (?, 'genre', ?, '')").run(genre, "Art-Pop");
    expect(q.search("Art-Pop").genres).toHaveLength(1);
    expect(q.search('" OR *')).toEqual({ albums: [], artists: [], genres: [], tracks: [] });
    expect(() => q.listTracks(-1, 10)).toThrow(RangeError);
    db.close();
  });

  it("searches Latin variants and punctuation-insensitively without changing catalogue display values", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    publishCatalogue(db, { providerId: "fixture", revision: "latin-search", snapshot: {
      artists: [{ sourceKey: "artist", name: "ØXN!" }], genres: [],
      albums: [{ sourceKey: "album", title: "Rock & Roll", albumArtistKey: "artist" }],
      tracks: [{ sourceKey: "track", albumKey: "album", title: "Track", playableRef: "fixture" }],
    } }, { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: (() => { let n = 0; return () => `latin-${++n}`; })() });
    const q = createLibraryQueries(db);
    expect(q.search("oxn").artists.map(item => item.name)).toEqual(["ØXN!"]);
    expect(q.search("rockroll").albums.map(item => item.title)).toEqual(["Rock & Roll"]);
    expect(q.search("rock-roll").albums.map(item => item.title)).toEqual(["Rock & Roll"]);
    db.close();
  });

  it("refreshes persisted FTS text when the search normalization migration is applied", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    publishCatalogue(db, { providerId: "fixture", revision: "legacy-search", snapshot: {
      artists: [{ sourceKey: "artist", name: "ØXN" }], genres: [], albums: [], tracks: [],
    } }, { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: () => "legacy-artist" });
    db.prepare("UPDATE catalogue_fts SET title='ØXN', artist='ØXN'").run();
    db.prepare("DELETE FROM schema_migrations WHERE version=10").run();
    migrate(db);
    expect(createLibraryQueries(db).search("oxn").artists.map(item => item.name)).toEqual(["ØXN"]);
    db.close();
  });

  it("returns all album tracks and stable typed search rows with available ordinal metadata", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    const tracks = Array.from({ length: 205 }, (_, i) => ({
      sourceKey: `t-${i}`, albumKey: "al", title: "Repeated Song", discNumber: 1,
      trackNumber: i + 1, durationSeconds: 100, playableRef: `synthetic-${i}`,
    }));
    publishCatalogue(db, { providerId: "p", revision: "r", snapshot: {
      artists: [{ sourceKey: "a", name: "Artist", artworkUri: "art" }],
      genres: [], albums: [{ sourceKey: "al", title: "Album", albumArtistKey: "a", artworkUri: "cover" }], tracks,
    } }, { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: (() => { let n = 0; return () => `x-${++n}`; })() });
    const q = createLibraryQueries(db);
    const detail = q.getAlbum("x-2");
    expect(q.listTracks(0, 500, { albumId: "x-2" }).items).toHaveLength(205);
    expect(q.listTracks(204, 10, { albumId: "x-2" }).items[0]).toMatchObject({ title: "Repeated Song", discNumber: 1, trackNumber: 205, albumId: "x-2", albumTitle: "Album" });
    expect(detail).toMatchObject({ artistName: "Artist", artworkUri: "cover" });
    expect(q.search("Repeated").tracks.map(track => track.trackNumber)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
    expect(q.search("Repeated").tracks[0]).toMatchObject({ albumTitle: "Album", trackNumber: 1 });
    db.close();
  });

  it("uses source order within albums before disc and track metadata", () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    publishCatalogue(db, { providerId: "p", revision: "r", snapshot: {
      artists: [], genres: [], albums: [{ sourceKey: "al", title: "Album" }],
      tracks: [
        { sourceKey: "late", albumKey: "al", title: "Later ordinal", sourceOrder: 1, trackNumber: 1, playableRef: "x" },
        { sourceKey: "early", albumKey: "al", title: "Earlier ordinal", sourceOrder: 0, trackNumber: 9, playableRef: "x" },
      ],
    } }, { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: (() => { let n = 0; return () => `o-${++n}`; })() });
    expect(createLibraryQueries(db).listTracks(0, 10, { albumId: "o-1" }).items.map(track => track.title)).toEqual(["Earlier ordinal", "Later ordinal"]);
    db.close();
  });
});
