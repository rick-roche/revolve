import { expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCachedLibrary } from "../../application/cached-library";
import { createBuiltinQueries } from "../../domain/query/builtins";
import { createHomeSectionsStore } from "../home-sections";
import { executeMusicQuery } from "../query-executor";
import { migrate } from "../migrations";
import { NodeSqliteDatabase } from "../node-driver";

it("persists Home edits and paginates a pinned smart playlist after reopening SQLite", async () => {
  const directory = mkdtempSync(join(tmpdir(), "revolve-home-sections-"));
  const path = join(directory, "library.sqlite");
  let db = new NodeSqliteDatabase(path);
  let nextId = 0;
  const deps = { clock: { now: () => new Date("2026-06-15T12:00:00Z") }, idGenerator: () => `fixture-id-${nextId++}` };
  try {
    let library = createCachedLibrary(db, "speaker", deps);
    const albums = Array.from({ length: 15 }, (_, index) => ({ sourceKey: `album-${index}`, title: `Fixture ${index}` }));
    await library.refresh({ fetchPage: async () => ({
      consistencyToken: "fixture", nextCursor: null,
      counts: { albums: albums.length, tracks: 0, genres: 0, artists: 0 },
      snapshot: { albums, artists: [], tracks: [], genres: [] },
    }) });
    library.listHomeSections();
    const builtin = library.listBuiltinQueries().find(item => item.id === "album-roulette");
    if (!builtin || !builtin.supported) throw new Error("Missing supported smart playlist query");
    const query = builtin.query;
    library.saveSmartPlaylist({ id: "smart-fixtures", name: "Smart fixtures", query });
    library.pinPlaylistToHome("smart-fixtures", { limitCount: 10 });
    const ids = library.listHomeSections().map(section => section.id);
    library.reorderHomeSections([...ids].reverse());
    const hiddenId = ids[0];
    if (!hiddenId) throw new Error("Missing default Home section");
    library.setHomeSectionEnabled(hiddenId, false);
    const expectedOrder = library.listHomeSections().map(section => section.id);
    db.close();
    db = new NodeSqliteDatabase(path);
    library = createCachedLibrary(db, "speaker", deps);
    expect(library.listHomeSections().map(section => section.id)).toEqual(expectedOrder);
    expect(library.listHomeSections().find(section => section.id === hiddenId)?.enabled).toBe(false);
    expect(library.listPlaylists().find(playlist => playlist.id === "smart-fixtures")?.pinned).toBe(true);

    const first = library.getHomeRailPage("playlist:smart-fixtures", { pageSize: 6 });
    expect(first?.items).toHaveLength(6);
    expect(first?.nextCursor).toBeTruthy();
    const cursor = first?.nextCursor;
    if (!cursor) throw new Error("Missing next page cursor");
    const second = library.getHomeRailPage("playlist:smart-fixtures", { pageSize: 6, cursor });
    expect(second?.items).toHaveLength(6);
    expect(new Set([...first!.items, ...second!.items].map(item => item.id)).size).toBe(12);
    expect(second?.nextCursor).toBeTruthy();
    const third = library.getHomeRailPage("playlist:smart-fixtures", { pageSize: 6, cursor: second!.nextCursor! });
    expect(third?.items).toHaveLength(3);
    expect(third?.nextCursor).toBeNull();
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it("persists ordered Home sections, changes visibility and allows adding/removing custom sections", () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    migrate(db);
    const store = createHomeSectionsStore(db, { idGenerator: () => "custom" });
    const defaults = store.list("2026-06-15");
    expect(defaults.map(section => section.id)).toEqual([
      "recently-added", "new", "rediscover", "random-albums", "random-artists", "random-labels", "favourite-albums",
    ]);
    store.reorder([...defaults].reverse().map(section => section.id));
    store.setEnabled("random-artists", false);
    store.rename("new", "New today");
    store.remove("rediscover");
    store.addBuiltin("album-roulette", "2026-06-15");
    store.addSection({ title: "My section", query: defaults[0]!.query });
    const changed = store.list("2026-06-15");
    expect(changed.map(section => section.id)).toEqual([
      "favourite-albums", "random-labels", "random-artists", "random-albums", "new", "recently-added", "album-roulette", "custom",
    ]);
    expect(changed.find(section => section.id === "random-artists")?.enabled).toBe(false);
    expect(changed.find(section => section.id === "new")?.title).toBe("New today");
    expect(createBuiltinQueries("2026-06-15").filter(query => query.supported).length).toBe(7);
    expect(createBuiltinQueries("2026-06-15").filter(query => !query.supported).every(query => query.reason.length > 0)).toBe(true);
    for (const builtin of createBuiltinQueries("2026-06-15")) {
      if (builtin.supported) expect(executeMusicQuery(db, builtin.query, { nowIso: "2026-06-15T00:00:00.000Z", catalogueRevision: "test", seed: 1 }).ok).toBe(true);
    }
    store.resetDefaults("2026-06-15");
    expect(store.list("2026-06-15").map(section => section.id)).toEqual(defaults.map(section => section.id));
  } finally { db.close(); }
});
