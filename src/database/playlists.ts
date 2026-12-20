import { MusicQuerySchema, type MusicQuery } from "../contracts/query";
import { compileMusicQuery } from "../domain/query/sql-compiler";
import type { SqlDatabase } from "./driver";

export type StaticPlaylist = { id: string; kind: "static"; name: string; trackIds: string[]; createdAt: string; updatedAt: string; pinned: boolean };
export type SmartPlaylist = { id: string; kind: "smart"; name: string; query: MusicQuery; createdAt: string; updatedAt: string; pinned: boolean };
export type Playlist = StaticPlaylist | SmartPlaylist;

export function createPlaylistStore(db: SqlDatabase, deps: { clock: { now(): Date }; idGenerator(): string }) {
  const pinned = (id: string) => db.prepare("SELECT 1 AS yes FROM home_sections WHERE id = ? AND enabled = 1").get(`playlist:${id}`) !== undefined;
  const get = (id: string): Playlist | null => {
    const row = db.prepare("SELECT id, kind, name, query_json, created_at, updated_at FROM playlists WHERE id = ?").get(id);
    if (!row) return null;
    if (typeof row.id !== "string" || typeof row.name !== "string" || typeof row.created_at !== "string" || typeof row.updated_at !== "string") throw new Error("Invalid playlist row");
    const common = { id: row.id, name: row.name, createdAt: row.created_at, updatedAt: row.updated_at, pinned: pinned(row.id) };
    if (row.kind === "static") {
      return { ...common, kind: "static", trackIds: db.prepare("SELECT item_id FROM playlist_items WHERE playlist_id = ? ORDER BY position ASC").all(row.id).map(item => {
        if (typeof item.item_id !== "string") throw new Error("Invalid playlist item row");
        return item.item_id;
      }) };
    }
    if (row.kind === "smart" && typeof row.query_json === "string") return { ...common, kind: "smart", query: MusicQuerySchema.parse(JSON.parse(row.query_json)) };
    throw new Error("Invalid playlist kind or query");
  };
  const list = (offset = 0, limit = Number.MAX_SAFE_INTEGER): Playlist[] => db.prepare("SELECT id FROM playlists ORDER BY created_at ASC, id ASC LIMIT ? OFFSET ?").all(limit, offset).flatMap(row => {
    if (typeof row.id !== "string") throw new Error("Invalid playlist row");
    const playlist = get(row.id);
    return playlist ? [playlist] : [];
  });
  const nameOf = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) throw new Error("Playlist name must not be empty");
    return trimmed;
  };
  return {
    list, get,
    count: () => {
      const row = db.prepare("SELECT COUNT(*) AS count FROM playlists").get();
      if (typeof row?.count !== "number") throw new Error("Invalid playlist count");
      return row.count;
    },
    saveStatic(input: { id?: string; name: string; trackIds: readonly string[] }): StaticPlaylist {
      const id = input.id ?? deps.idGenerator(), name = nameOf(input.name), now = deps.clock.now().toISOString();
      db.transaction(() => {
        db.prepare(`INSERT INTO playlists (id,kind,name,query_json,created_at,updated_at) VALUES (?,'static',?,NULL,?,?)
          ON CONFLICT(id) DO UPDATE SET kind='static',name=excluded.name,query_json=NULL,updated_at=excluded.updated_at`).run(id,name,now,now);
        db.prepare("DELETE FROM playlist_items WHERE playlist_id = ?").run(id);
        const insert = db.prepare("INSERT INTO playlist_items (playlist_id,item_id,position) VALUES (?,?,?)");
        input.trackIds.forEach((trackId, position) => insert.run(id, trackId, position));
      });
      return get(id) as StaticPlaylist;
    },
    saveSmart(input: { id?: string; name: string; query: unknown }): SmartPlaylist {
      const id = input.id ?? deps.idGenerator(), name = nameOf(input.name), query = MusicQuerySchema.parse(input.query);
      const check = compileMusicQuery(query, { nowIso: deps.clock.now().toISOString(), seed: 1, catalogueRevision: "validation" });
      if (!check.ok) throw new Error(check.message);
      const now = deps.clock.now().toISOString();
      db.transaction(() => {
        db.prepare(`INSERT INTO playlists (id,kind,name,query_json,created_at,updated_at) VALUES (?,'smart',?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET kind='smart',name=excluded.name,query_json=excluded.query_json,updated_at=excluded.updated_at`).run(id,name,JSON.stringify(query),now,now);
        db.prepare("DELETE FROM playlist_items WHERE playlist_id = ?").run(id);
      });
      return get(id) as SmartPlaylist;
    },
    remove(id: string) { db.transaction(() => { db.prepare("DELETE FROM playlists WHERE id = ?").run(id); db.prepare("DELETE FROM home_sections WHERE id = ?").run(`playlist:${id}`); }); },
    pinToHome(playlistId: string, options: { limitCount?: number } = {}) {
      const playlist = get(playlistId);
      if (!playlist) throw new Error(`Playlist not found: ${playlistId}`);
      if (playlist.kind !== "smart") throw new Error("Only smart playlists can be pinned to Home");
      const position = Number(db.prepare("SELECT COALESCE(MAX(position),-1)+1 AS position FROM home_sections").get()?.position ?? 0);
      db.prepare(`INSERT INTO home_sections (id,position,title,query_json,seed,limit_count,enabled,refresh_counter)
        VALUES (?,?,?,?,?,?,1,0) ON CONFLICT(id) DO UPDATE SET title=excluded.title,query_json=excluded.query_json,position=excluded.position,limit_count=excluded.limit_count,enabled=1,refresh_counter=0`)
        .run(`playlist:${playlist.id}`,position,playlist.name,JSON.stringify(playlist.query),"",options.limitCount ?? 12);
    },
    unpinFromHome(id: string) { db.prepare("DELETE FROM home_sections WHERE id = ?").run(`playlist:${id}`); },
  };
}
