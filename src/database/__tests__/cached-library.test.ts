import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { createCachedLibrary } from "../../application/cached-library";
import { createDemoCatalogueSource } from "../../providers/simulator/catalogue-source";
import { NodeSqliteDatabase } from "../node-driver";
import { readHomeRails } from "../home-rails";
import { migrate } from "../migrations";
import { publishCatalogue } from "../catalogue-publisher";
import { ensureDefaultHomeSections } from "../home-sections";

it("populates random artist Home cards with album artwork", () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    migrate(db);
    publishCatalogue(db, { providerId: "fixture", revision: "home-artist-art", snapshot: {
      artists: [{ sourceKey: "artist", name: "Fixture Artist" }], genres: [],
      albums: [{ sourceKey: "album", title: "Fixture Album", albumArtistKey: "artist", artworkUri: "album-cover" }],
      tracks: [],
    } }, deps);
    ensureDefaultHomeSections(db, "2026-01-01");
    const artist = readHomeRails(db, "home-artist-art", deps.clock.now(), { railId: "random-artists" })[0]?.items[0];
    expect(artist).toMatchObject({ artworkUris: ["album-cover"], artworkUri: "album-cover" });
  } finally {
    db.close();
  }
});

const deps = { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: () => crypto.randomUUID() };
const nodeSha256 = async (text: string) => createHash("sha256").update(text).digest("hex");

it("persists integration preferences and defaults invalid settings safely", () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    const library = createCachedLibrary(db, "speaker", deps);
    const defaults = { lastFmEnabled: false, musicBrainzEnabled: false, observationEnabled: false };
    expect(library.getIntegrationPreferences()).toEqual(defaults);
    const preferences = { lastFmEnabled: true, musicBrainzEnabled: true, observationEnabled: true };
    library.setIntegrationPreferences(preferences);
    expect(library.getIntegrationPreferences()).toEqual(preferences);
    db.prepare("UPDATE app_settings SET value_json = ? WHERE key = ?").run("{invalid", "integrations.preferences");
    expect(library.getIntegrationPreferences()).toEqual(defaults);
  } finally {
    db.close();
  }
});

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
      ["recently-added", ["First Light"]],
      ["new", []],
      ["rediscover", ["First Light"]],
      ["random-albums", ["First Light"]],
      ["random-artists", []],
      ["random-labels", []],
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

it("uses deterministic unplayed Rediscover albums and keeps paged and refreshed views aligned", async () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    const library = createCachedLibrary(db, "speaker", deps);
    const albums = Array.from({ length: 15 }, (_, index) => ({
      sourceKey: `album-${index}`, title: `Album ${index}`, releaseYear: 2020 + index % 5,
    }));
    await library.refresh({
      fetchPage: async () => ({
        consistencyToken: "fixture", nextCursor: null,
        counts: { albums: albums.length, tracks: 0, genres: 0, artists: 0 },
        snapshot: { albums, artists: [], tracks: [], genres: [] },
      }),
    });
    const getIds = () => library.getHomeRails()?.find(rail => rail.id === "rediscover")?.items;
    const initial = getIds();
    expect(initial).toHaveLength(12);
    expect(initial?.every(item => item.detail?.endsWith(" · Unplayed") && !item.detail.includes("Last played"))).toBe(true);
    expect(getIds()).toEqual(initial);

    const firstPage = library.getHomeRailPage("rediscover", { pageSize: 5 });
    expect(firstPage?.totalMatches).toBe(15);
    expect(firstPage?.items).toEqual(initial?.slice(0, 5));
    const cursor = firstPage?.nextCursor;
    if (!cursor) throw new Error("Missing Rediscover next page cursor");
    const secondPage = library.getHomeRailPage("rediscover", { pageSize: 5, cursor });
    expect(secondPage?.items).toEqual(library.getHomeRailPage("rediscover", { pageSize: 10 })?.items.slice(5));

    const refreshed = library.refreshHomeRail("rediscover")?.find(rail => rail.id === "rediscover")?.items;
    expect(refreshed).toHaveLength(12);
    expect(refreshed?.every(item => item.detail?.includes(" · Unplayed"))).toBe(true);
    const refreshedPage = library.getHomeRailPage("rediscover", { pageSize: 5 });
    expect(refreshedPage?.items).toEqual(refreshed?.slice(0, 5));
    expect(refreshedPage?.totalMatches).toBe(15);
  } finally {
    db.close();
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
    expect(rails?.find(rail => rail.id === "recently-added")?.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: "Inferred", detail: "First seen 2026-06-15" }),
      expect.objectContaining({ title: "Unknown", detail: "First seen 2026-06-15" }),
      expect.objectContaining({ title: "Future", detail: "First seen 2026-06-15" }),
      expect.objectContaining({ title: "Known", subtitle: "Fixture Artist", detail: "Added 2025-11-02" }),
    ]));
    expect(rails?.find(rail => rail.id === "new")?.items).toMatchObject([
      { title: "Inferred", detail: "Released 2026" },
      { title: "Known", detail: "Released 2025" },
    ]);
    expect(rails?.find(rail => rail.id === "rediscover")?.items).toMatchObject([
      { title: "Known", detail: "Rediscovery v1 · 2 recorded plays · Favourite · last played 2025-01-01" },
    ]);
    expect(rails?.find(rail => rail.id === "rediscover")?.items).toHaveLength(1);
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

it("preserves private device settings on personal-state restore and resets built-in Home sections", () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    const library = createCachedLibrary(db, "speaker", deps);
    db.prepare("INSERT OR REPLACE INTO app_settings(key,value_json,updated_at) VALUES('sonos.connection',?,'2026-01-01T00:00:00Z')").run(JSON.stringify({ selectedHost: "192.168.1.20" }));
    db.prepare("INSERT OR REPLACE INTO app_settings(key,value_json,updated_at) VALUES('installation_id',?,'2026-01-01T00:00:00Z')").run(JSON.stringify("local-install"));
    const exported = library.exportPersonalState();
    library.restorePersonalState({
      ...exported,
      app_settings: [
        { key: "sonos.connection", value_json: JSON.stringify({ selectedHost: "10.0.0.99" }), updated_at: "2026-01-02T00:00:00Z" },
        { key: "installation_id", value_json: JSON.stringify("foreign-install"), updated_at: "2026-01-02T00:00:00Z" },
      ],
    });
    const settings = db.prepare("SELECT key, value_json FROM app_settings WHERE key IN ('sonos.connection','installation_id') ORDER BY key").all();
    expect(settings).toEqual([
      { key: "installation_id", value_json: JSON.stringify("local-install") },
      { key: "sonos.connection", value_json: JSON.stringify({ selectedHost: "192.168.1.20" }) },
    ]);

    library.listHomeSections();
    library.removeHomeSection("random-labels");
    expect(library.listHomeSections().some(section => section.id === "random-labels")).toBe(false);
    library.addBuiltinHomeSection("random-labels");
    expect(library.listHomeSections().some(section => section.id === "random-labels")).toBe(true);
    library.resetHomeSections();
    expect(library.listHomeSections().some(section => section.id === "random-labels")).toBe(true);
  } finally {
    db.close();
  }
});

it("lists cached album, artist, and track favourites with stable pages and unavailable identities", async () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    const library = createCachedLibrary(db, "demo", deps);
    await library.refresh(createDemoCatalogueSource());
    expect(library.queries.countAlbums()).toBe(library.queries.listAlbums(0, 500).items.length);
    expect(library.queries.countArtists()).toBe(library.queries.listArtists(0, 500).items.length);
    expect(library.queries.countGenres()).toBe(library.queries.listGenres(0, 500).items.length);
    expect(library.queries.countTracks()).toBe(library.queries.listTracks(0, 500).items.length);
    const album = library.queries.listAlbums(0, 1).items[0]!;
    const artist = library.queries.listArtists(0, 1).items[0]!;
    const track = library.queries.listTracks(0, 1).items[0]!;
    library.setFavourite(album.id, true);
    library.setFavourite(artist.id, true);
    library.setFavourite(track.id, true);
    const all = library.queries.listFavourites();
    expect(library.queries.countFavourites()).toBe(all.totalCount);
    expect(all.totalCount).toBe(3);
    expect(all.items).toMatchObject([
      { id: album.id, kind: "album", label: expect.stringContaining(album.title), available: true },
      { id: artist.id, kind: "artist", label: expect.stringContaining(artist.name), available: true },
      { id: track.id, kind: "track", label: expect.stringContaining(track.title), available: true, albumId: track.albumId },
    ]);
    expect(library.queries.listFavourites(0, 2).items).toEqual(all.items.slice(0, 2));
    expect(library.queries.listFavourites(2, 2).items).toEqual(all.items.slice(2));
    expect(library.queries.listFavourites(3, 2).items).toEqual([]);
    expect(() => library.queries.listFavourites(-1)).toThrow(RangeError);
    library.setFavourite(album.id, false);
    expect(library.queries.listFavourites().totalCount).toBe(2);
    expect(library.queries.countFavourites()).toBe(2);
    library.setFavourite(album.id, true);

    await library.refresh({ fetchPage: async () => ({
      consistencyToken: "empty", nextCursor: null,
      counts: { albums: 0, tracks: 0, genres: 0, artists: 0 },
      snapshot: { artists: [], genres: [], albums: [], tracks: [] },
    }) });
    const unavailable = library.queries.listFavourites();
    expect(library.queries.countAlbums()).toBe(0);
    expect(library.queries.countArtists()).toBe(0);
    expect(library.queries.countGenres()).toBe(0);
    expect(library.queries.countTracks()).toBe(0);
    expect(library.queries.countFavourites()).toBe(unavailable.totalCount);
    expect(unavailable.totalCount).toBe(3);
    expect(unavailable.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: album.id, kind: "album", available: false, label: album.title }),
      expect.objectContaining({ id: artist.id, kind: "artist", available: false, label: artist.name }),
      expect.objectContaining({ id: track.id, kind: "track", available: false, label: track.title }),
    ]));
    expect(library.queries.listFavourites(100).totalCount).toBe(3);
  } finally {
    db.close();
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

it("imports a portable file idempotently without collapsing repeated occurrences", async () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    const library = createCachedLibrary(db, "speaker", deps, nodeSha256);
    const text = JSON.stringify([
      { artist: "Fixture Artist", track: "Same Song", playedAt: "2025-01-01T00:00:00Z" },
      { artist: "Fixture Artist", track: "Same Song", playedAt: "2025-01-01T00:00:00Z" },
    ]);
    expect(await library.importPortableHistory("json", text)).toEqual({ imported: 2, matched: 0, unmatched: 2 });
    expect(await library.importPortableHistory("json", text)).toEqual({ imported: 0, matched: 0, unmatched: 0 });
    expect(db.prepare("SELECT count(*) AS count FROM listening_observations WHERE source='file_import'").get()).toEqual({ count: 2 });
  } finally {
    db.close();
  }
});

it("keeps observations from distinct portable files distinct", async () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    const library = createCachedLibrary(db, "speaker", deps, nodeSha256);
    const file = (track: string) => JSON.stringify([{ artist: "Fixture Artist", track, playedAt: "2025-01-01T00:00:00Z" }]);
    expect(await library.importPortableHistory("json", file("Same Song"))).toMatchObject({ imported: 1 });
    expect(await library.importPortableHistory("json", file("Other Song"))).toMatchObject({ imported: 1 });
    expect(db.prepare("SELECT count(*) AS count FROM listening_observations WHERE source='file_import'").get()).toEqual({ count: 2 });
  } finally {
    db.close();
  }
});

it("reports only newly imported matched and unmatched observations", async () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    const library = createCachedLibrary(db, "speaker", deps, nodeSha256);
    await library.refresh({ fetchPage: async () => ({
      consistencyToken: "fixture", nextCursor: null,
      counts: { albums: 1, tracks: 1, genres: 0, artists: 1 },
      snapshot: {
        artists: [{ sourceKey: "artist", name: "Fixture Artist" }], genres: [],
        albums: [{ sourceKey: "album", title: "Fixture Album", albumArtistKey: "artist" }],
        tracks: [{ sourceKey: "track", albumKey: "album", title: "Known Song", artistKeys: ["artist"], playableRef: "fixture" }],
      },
    }) });
    const text = JSON.stringify([
      { artist: "Fixture Artist", track: "Known Song", playedAt: "2025-01-01T00:00:00Z" },
      { artist: "Unknown Artist", track: "Unknown Song", playedAt: "2025-01-02T00:00:00Z" },
    ]);
    expect(await library.importPortableHistory("json", text)).toEqual({ imported: 2, matched: 1, unmatched: 1 });
    expect(await library.importPortableHistory("json", text)).toEqual({ imported: 0, matched: 0, unmatched: 0 });
  } finally {
    db.close();
  }
});

it("recognizes an exact legacy portable batch without replacing its observation", async () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    createCachedLibrary(db, "speaker", deps);
    db.prepare(`INSERT INTO listening_observations
      (id,source,source_event_key,artist_name,album_name,track_name,mbid,started_at,provenance_json,imported_at)
      VALUES('legacy-observation','file_import','portable:oldbatch:0','Fixture Artist',NULL,'Same Song',NULL,
      '2025-01-01T00:00:00.000Z','{"provider":"portable"}','2025-01-02T00:00:00.000Z')`).run();
    db.prepare(`INSERT INTO listening_events(id,matched_track_id,status,started_at,match_evidence,created_at)
      VALUES('legacy-event',NULL,'unresolved','2025-01-01T00:00:00.000Z','unresolved_or_ambiguous','2025-01-02T00:00:00.000Z')`).run();
    db.prepare("INSERT INTO event_observations(observation_id,event_id) VALUES('legacy-observation','legacy-event')").run();
    const library = createCachedLibrary(db, "speaker", deps, nodeSha256);
    const text = JSON.stringify([{ artist: "Fixture Artist", track: "Same Song", playedAt: "2025-01-01T00:00:00Z" }]);
    expect(await library.importPortableHistory("json", text)).toEqual({ imported: 0, matched: 0, unmatched: 0 });
    expect(db.prepare("SELECT id,source_event_key FROM listening_observations WHERE source='file_import'").all()).toEqual([
      { id: "legacy-observation", source_event_key: "portable:oldbatch:0" },
    ]);
  } finally {
    db.close();
  }
});

it("does not choose between ambiguous identical legacy batches", async () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    createCachedLibrary(db, "speaker", deps);
    for (const batchId of ["legacy-a", "legacy-b"]) {
      const observationId = `${batchId}-observation`;
      const eventId = `${batchId}-event`;
      db.prepare(`INSERT INTO listening_observations
        (id,source,source_event_key,artist_name,album_name,track_name,mbid,started_at,provenance_json,imported_at)
        VALUES(?, 'file_import', ?, 'Fixture Artist', NULL, 'Same Song', NULL,
        '2025-01-01T00:00:00.000Z','{"provider":"portable"}','2025-01-02T00:00:00.000Z')`)
        .run(observationId, `portable:${batchId}:0`);
      db.prepare(`INSERT INTO listening_events(id,matched_track_id,status,started_at,match_evidence,created_at)
        VALUES(?,NULL,'unresolved','2025-01-01T00:00:00.000Z','unresolved_or_ambiguous','2025-01-02T00:00:00.000Z')`)
        .run(eventId);
      db.prepare("INSERT INTO event_observations(observation_id,event_id) VALUES(?,?)").run(observationId, eventId);
    }
    const library = createCachedLibrary(db, "speaker", deps, nodeSha256);
    const text = JSON.stringify([{ artist: "Fixture Artist", track: "Same Song", playedAt: "2025-01-01T00:00:00Z" }]);
    expect(await library.importPortableHistory("json", text)).toEqual({ imported: 1, matched: 0, unmatched: 1 });
    expect(db.prepare("SELECT count(*) AS count FROM listening_observations WHERE source='file_import'").get()).toEqual({ count: 3 });
  } finally {
    db.close();
  }
});
