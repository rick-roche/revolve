import type { SqlDatabase, SqlValue } from "./driver";
import type { ColorSchemePreference } from "../domain/appearance";

export interface HistoryEntry { id: string; identityId: string; source: "observed" | "lastfm"; playedAt: string; dedupeKey: string }
const personalTables = ["identities", "favourites", "listening_history", "playlists", "playlist_items", "home_sections", "app_settings"] as const;
export type PersonalStateRows = {
  [K in (typeof personalTables)[number]]: Record<string, unknown>[];
};
export type IntegrationPreferences = { lastFmEnabled: boolean; musicBrainzEnabled: boolean; observationEnabled: boolean };
const defaultIntegrationPreferences: IntegrationPreferences = { lastFmEnabled: false, musicBrainzEnabled: false, observationEnabled: false };
function isSqlValue(value: unknown): value is SqlValue {
  return value === null || typeof value === "string" || typeof value === "number" || typeof value === "bigint" || value instanceof Uint8Array;
}
export function createRepositories(db: SqlDatabase) {
  return {
    getAppearancePreference(): ColorSchemePreference {
      const row = db.prepare("SELECT value_json FROM app_settings WHERE key = ?").get("appearance.preference");
      if (typeof row?.value_json !== "string") return "system";
      try {
        const value: unknown = JSON.parse(row.value_json);
        return value === "light" || value === "dark" || value === "system" ? value : "system";
      } catch {
        return "system";
      }
    },
    setAppearancePreference(preference: ColorSchemePreference, updatedAt = new Date().toISOString()): void {
      db.prepare(
        `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      ).run("appearance.preference", JSON.stringify(preference), updatedAt);
    },
    getIntegrationPreferences(): IntegrationPreferences {
      const row = db.prepare("SELECT value_json FROM app_settings WHERE key = ?").get("integrations.preferences");
      if (typeof row?.value_json !== "string") return { ...defaultIntegrationPreferences };
      try {
        const value: unknown = JSON.parse(row.value_json);
        if (typeof value !== "object" || value === null || Array.isArray(value)) return { ...defaultIntegrationPreferences };
        const parsed = value;
        return {
          lastFmEnabled: "lastFmEnabled" in parsed && typeof parsed.lastFmEnabled === "boolean" ? parsed.lastFmEnabled : false,
          musicBrainzEnabled: "musicBrainzEnabled" in parsed && typeof parsed.musicBrainzEnabled === "boolean" ? parsed.musicBrainzEnabled : false,
          observationEnabled: "observationEnabled" in parsed && typeof parsed.observationEnabled === "boolean" ? parsed.observationEnabled : false,
        };
      } catch {
        return { ...defaultIntegrationPreferences };
      }
    },
    setIntegrationPreferences(preferences: IntegrationPreferences, updatedAt = new Date().toISOString()): void {
      db.prepare(
        `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      ).run("integrations.preferences", JSON.stringify(preferences), updatedAt);
    },
    isFavourite(identityId: string): boolean {
      return db.prepare("SELECT 1 AS found FROM favourites WHERE identity_id = ?").get(identityId)?.found === 1;
    },
    setFavourite(identityId: string, value: boolean, createdAt = new Date().toISOString()): void {
      if (value) db.prepare("INSERT INTO favourites (identity_id, created_at) VALUES (?, ?) ON CONFLICT(identity_id) DO NOTHING").run(identityId, createdAt);
      else db.prepare("DELETE FROM favourites WHERE identity_id = ?").run(identityId);
    },
    listHomeSections(): Record<string, unknown>[] {
      return db.prepare("SELECT * FROM home_sections ORDER BY position").all();
    },
    saveHomeSections(sections: readonly { id: string; position: number; title: string; queryJson: string; seed: string; limitCount: number; enabled: boolean }[]): void {
      db.transaction(() => {
        db.prepare("DELETE FROM home_sections").run();
        const insert = db.prepare("INSERT INTO home_sections VALUES (?, ?, ?, ?, ?, ?, ?)");
        for (const section of sections) insert.run(section.id, section.position, section.title, section.queryJson, section.seed, section.limitCount, section.enabled ? 1 : 0);
      });
    },
    savePlaylist(value: { id: string; kind: "static" | "smart"; name: string; queryJson: string | null; createdAt: string; updatedAt: string }, itemIds: readonly string[] = []): void {
      db.transaction(() => {
        db.prepare("INSERT INTO playlists VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET kind=excluded.kind, name=excluded.name, query_json=excluded.query_json, updated_at=excluded.updated_at").run(value.id, value.kind, value.name, value.queryJson, value.createdAt, value.updatedAt);
        db.prepare("DELETE FROM playlist_items WHERE playlist_id = ?").run(value.id);
        const insert = db.prepare("INSERT INTO playlist_items VALUES (?, ?, ?)");
        itemIds.forEach((item, index) => insert.run(value.id, item, index));
      });
    },
    appendListeningHistory(entry: HistoryEntry): void {
      db.transaction(() => {
        const result = db.prepare("INSERT INTO listening_history VALUES (?, ?, ?, ?, ?) ON CONFLICT(dedupe_key) DO NOTHING").run(entry.id, entry.identityId, entry.source, entry.playedAt, entry.dedupeKey);
        if (result.changes > 0) {
          db.prepare("INSERT INTO listening_stats (identity_id, play_count, last_played_at) VALUES (?, 1, ?) ON CONFLICT(identity_id) DO UPDATE SET play_count = play_count + 1, last_played_at = MAX(COALESCE(last_played_at, excluded.last_played_at), excluded.last_played_at)").run(entry.identityId, entry.playedAt);
        }
      });
    },
    getListeningHistory(): Record<string, unknown>[] {
      return db.prepare("SELECT * FROM listening_history ORDER BY played_at DESC, id").all();
    },
    exportPersonalState(): PersonalStateRows {
      return {
        identities: db.prepare("SELECT * FROM identities").all(),
        favourites: db.prepare("SELECT * FROM favourites").all(),
        listening_history: db.prepare("SELECT * FROM listening_history").all(),
        playlists: db.prepare("SELECT * FROM playlists").all(),
        playlist_items: db.prepare("SELECT * FROM playlist_items").all(),
        home_sections: db.prepare("SELECT * FROM home_sections").all(),
        app_settings: db.prepare("SELECT * FROM app_settings").all(),
      };
    },
    restorePersonalState(state: Record<string, Record<string, unknown>[]>): void {
      for (const table of personalTables) {
        if (!Array.isArray(state[table])) throw new Error(`Invalid personal backup: ${table}`);
      }
      db.transaction(() => {
        // Identities are shared with the catalogue and referenced by many non-personal
        // tables, so restoring must never delete them. Imported identities are added only.
        for (const table of [...personalTables].filter(table => table !== "identities").reverse()) db.prepare(`DELETE FROM ${table}`).run();
        for (const table of personalTables) {
          for (const row of state[table] ?? []) {
            const columns = Object.keys(row);
            if (!columns.length || columns.some(column => !/^[a-z_]+$/.test(column))) throw new Error("Invalid backup columns");
            const values = columns.map(column => row[column]);
            if (!values.every(isSqlValue)) throw new Error("Invalid backup value");
            const placeholders = columns.map(() => "?").join(", ");
            const sql = `INSERT ${table === "identities" ? "OR IGNORE " : ""}INTO ${table} (${columns.join(", ")}) VALUES (${placeholders})`;
            db.prepare(sql).run(...values);
          }
        }
      });
    },
    search(query: string, limit = 50): Record<string, unknown>[] {
      if (!query.trim()) return [];
      return db.prepare("SELECT identity_id AS identityId, entity_type AS entityType FROM catalogue_fts WHERE catalogue_fts MATCH ? LIMIT ?").all(`${query.replaceAll('"', '""')}*`, limit);
    },
    getCatalogueRevision(): Record<string, unknown> | undefined {
      return db.prepare("SELECT revision, provider_id AS providerId, published_at AS publishedAt, track_count AS trackCount, album_count AS albumCount, artist_count AS artistCount FROM catalogue_revisions WHERE status='published'").get();
    },
  };
}
