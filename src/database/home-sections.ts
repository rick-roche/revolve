import { MusicQuerySchema, type MusicQuery } from "../contracts/query";
import { createDefaultRails } from "../domain/query/default-rails";
import { createBuiltinQueries } from "../domain/query/builtins";
import type { SqlDatabase } from "./driver";

type HomeSection = { id: string; title: string; position: number; query: MusicQuery; limitCount: number; enabled: boolean; refreshCounter: number };
const readSection = (row: Record<string, unknown>): HomeSection => {
  if (typeof row.id !== "string" || typeof row.title !== "string" || typeof row.position !== "number" ||
      typeof row.query_json !== "string" || typeof row.limit_count !== "number" ||
      typeof row.enabled !== "number" || typeof row.refresh_counter !== "number") throw new Error("Invalid home section row");
  return { id: row.id, title: row.title, position: row.position, query: MusicQuerySchema.parse(JSON.parse(row.query_json)), limitCount: row.limit_count, enabled: row.enabled === 1, refreshCounter: row.refresh_counter };
};

export function ensureDefaultHomeSections(db: SqlDatabase, localDate: string): void {
  const rows = db.prepare("SELECT id FROM home_sections ORDER BY position ASC").all();
  if (rows.length) return;
  const insert = db.prepare(`INSERT OR IGNORE INTO home_sections (id,position,title,query_json,seed,limit_count,enabled,refresh_counter) VALUES (?,?,?,?,?, ?,1,0)`);
  createDefaultRails(localDate).forEach((section, position) => insert.run(section.id, position, section.title, JSON.stringify(section.query), "", section.limit));
}

export function createHomeSectionsStore(db: SqlDatabase, _deps: { idGenerator?: () => string } = {}) {
  return {
    list(localDate: string): HomeSection[] {
      ensureDefaultHomeSections(db, localDate);
      const currentNewQuery = createDefaultRails(localDate).find(section => section.id === "new")?.query;
      return db.prepare("SELECT * FROM home_sections ORDER BY position ASC").all().map(readSection).map(section =>
        section.id === "new" && currentNewQuery ? { ...section, query: currentNewQuery } : section);
    },
    reorder(orderedIds: readonly string[]) {
      db.transaction(() => {
        const present = db.prepare("SELECT id FROM home_sections ORDER BY position ASC").all().map(row => row.id);
        if (orderedIds.length !== present.length || new Set(orderedIds).size !== present.length || orderedIds.some(id => !present.includes(id))) throw new Error("Order must contain every home section exactly once");
        const update = db.prepare("UPDATE home_sections SET position = ? WHERE id = ?");
        orderedIds.forEach((id, position) => update.run(position, id));
      });
    },
    setEnabled(id: string, enabled: boolean) { db.prepare("UPDATE home_sections SET enabled = ? WHERE id = ?").run(enabled ? 1 : 0, id); },
    rename(id: string, title: string) {
      const clean = title.trim();
      if (!clean) throw new Error("Home section title must not be empty");
      db.prepare("UPDATE home_sections SET title = ? WHERE id = ?").run(clean, id);
    },
    remove(id: string) { db.prepare("DELETE FROM home_sections WHERE id = ?").run(id); },
    addSection(input: { id?: string; title: string; query: unknown; limitCount?: number }) {
      const title = input.title.trim();
      if (!title) throw new Error("Home section title must not be empty");
      const query = MusicQuerySchema.parse(input.query);
      const id = input.id ?? _deps.idGenerator?.();
      if (!id) throw new Error("Section ID is required");
      const position = Number(db.prepare("SELECT COALESCE(MAX(position),-1)+1 AS position FROM home_sections").get()?.position ?? 0);
      db.prepare("INSERT INTO home_sections (id,position,title,query_json,seed,limit_count,enabled,refresh_counter) VALUES (?,?,?,?,?,?,1,0)").run(id, position, title, JSON.stringify(query), "", input.limitCount ?? 12);
      return id;
    },
    resetDefaults(localDate: string) {
      db.transaction(() => {
        db.prepare("DELETE FROM home_sections").run();
        const insert = db.prepare("INSERT INTO home_sections (id,position,title,query_json,seed,limit_count,enabled,refresh_counter) VALUES (?,?,?,?,?,?,1,0)");
        createDefaultRails(localDate).forEach((section, position) => insert.run(section.id, position, section.title, JSON.stringify(section.query), "", section.limit));
      });
    },
    listBuiltinQueries(localDate: string) { return createBuiltinQueries(localDate); },
    addBuiltin(id: string, localDate: string) {
      const builtin = createBuiltinQueries(localDate).find(item => item.id === id);
      if (!builtin || !builtin.supported) throw new Error(`Unsupported built-in query: ${id}`);
      return this.addSection({ id: builtin.id, title: builtin.title, query: builtin.query });
    },
  };
}
