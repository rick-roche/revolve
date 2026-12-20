import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createCachedLibrary } from "../../application/cached-library";
import { NodeSqliteDatabase } from "../node-driver";
import { migrate } from "../migrations";
import { createPlaylistStore } from "../playlists";

let nextId = 0;
const deps = { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: () => `generated-${++nextId}` };
const smartQuery = { version: 1, entity: "album", filter: { field: "title", operator: "contains", value: "A" } };

it("preserves static track order and intentional duplicates through edits and reopening", () => {
  const directory = mkdtempSync(join(tmpdir(), "revolve-playlists-"));
  const path = join(directory, "library.sqlite");
  let db = new NodeSqliteDatabase(path);
  try {
    migrate(db);
    let store = createPlaylistStore(db, deps);
    const saved = store.saveStatic({ name: " Mix ", trackIds: ["t2", "t1", "t2"] });
    expect(saved).toMatchObject({ name: "Mix", trackIds: ["t2", "t1", "t2"], pinned: false });
    store.saveStatic({ id: saved.id, name: "Edited", trackIds: ["t1", "t1"] });
    db.close();
    db = new NodeSqliteDatabase(path);
    store = createPlaylistStore(db, deps);
    expect(store.get(saved.id)).toMatchObject({ name: "Edited", trackIds: ["t1", "t1"] });
  } finally { db.close(); rmSync(directory, { recursive: true, force: true }); }
});

it("counts playlists and pages them in stable created-at/id order while keeping unpaged callers compatible", () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    migrate(db);
    const store = createPlaylistStore(db, deps);
    const ids = Array.from({ length: 53 }, (_, index) =>
      store.saveStatic({ id: `playlist-${String(index).padStart(2, "0")}`, name: `Playlist ${index}`, trackIds: [] }).id,
    );
    expect(store.count()).toBe(53);
    expect(store.list(0, 50).map(item => item.id)).toEqual(ids.slice(0, 50));
    expect(store.list(50, 50).map(item => item.id)).toEqual(ids.slice(50));
    expect(store.list()).toHaveLength(53);
    expect(store.list(51, 50)).toEqual([expect.objectContaining({ id: ids[51] }), expect.objectContaining({ id: ids[52] })]);
  } finally { db.close(); }
});

it("persists smart playlist queries, rejects invalid queries, and manages Home pinning", () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    migrate(db);
    const store = createPlaylistStore(db, deps);
    const saved = store.saveSmart({ name: "Smart", query: smartQuery });
    expect(store.get(saved.id)).toMatchObject({ kind: "smart", query: smartQuery });
    let tooDeep: unknown = smartQuery.filter;
    for (let depth = 0; depth < 9; depth++) tooDeep = { all: [tooDeep] };
    for (const query of [{ ...smartQuery, filter: { field: "albumTitle", operator: "equals", value: "A" } }, { ...smartQuery, filter: tooDeep }]) {
      expect(() => store.saveSmart({ name: "Bad", query })).toThrow();
    }
    store.pinToHome(saved.id);
    expect(store.get(saved.id)?.pinned).toBe(true);
    store.unpinFromHome(saved.id);
    expect(store.get(saved.id)?.pinned).toBe(false);
    store.pinToHome(saved.id);
    store.remove(saved.id);
    expect(db.prepare("SELECT id FROM home_sections WHERE id = ?").get(`playlist:${saved.id}`)).toBeUndefined();
  } finally { db.close(); }
});

it("previews validated queries with pre-limit total and structured validation errors", async () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    const library = createCachedLibrary(db, "fixture", deps);
    expect(library.previewQuery(smartQuery)).toBeNull();
    await library.refresh({ fetchPage: async () => ({
      consistencyToken: "fixture", nextCursor: null, counts: { albums: 3, tracks: 0, artists: 0, genres: 0 },
      snapshot: { albums: ["A1", "A2", "B"].map((title, index) => ({ sourceKey: `a${index}`, title, artist: `Artist ${index}`, albumArtist: `Artist ${index}`, trackCount: 0 })), artists: [], tracks: [], genres: [] },
    }) });
    expect(library.previewQuery({ version: 1, entity: "album" }, { pageSize: 1 })).toMatchObject({ ok: true, totalMatches: 3, items: expect.any(Array), revision: expect.any(String) });
    expect(library.previewQuery({ version: 1, entity: "album", filter: { all: [] } })).toMatchObject({ ok: false, message: expect.any(String) });
  } finally { db.close(); }
});
