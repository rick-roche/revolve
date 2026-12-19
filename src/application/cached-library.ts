import type { PublishDependencies } from "../database/catalogue-publisher";
import { syncCatalogue, type CatalogueSource } from "../database/catalogue-sync";
import type { SqlDatabase } from "../database/driver";
import { readHomeRailPage, readHomeRails } from "../database/home-rails";
import { createHomeSectionsStore } from "../database/home-sections";
import { createBuiltinQueries } from "../domain/query/builtins";
import { createLibraryQueries } from "../database/library-queries";
import { migrate } from "../database/migrations";
import { createRepositories } from "../database/repositories";
import { createPlaylistStore } from "../database/playlists";
import { executeMusicQuery } from "../database/query-executor";
import { hashQueryIdentity } from "../domain/query/ranking";
import { getListeningWindowStats, rebuildListeningStats, recordObservedPlay } from "../database/listening-stats";
import { getReleaseDateCoverage, runAlbumEnrichment, setManualReleaseDateOverride } from "../database/enrichment";
import { importHistoryBatches } from "../database/history-import";
import { parsePortableHistoryCsv, parsePortableHistoryJson } from "../providers/lastfm/lastfm-client";
import { createListeningSessionsStore } from "../database/listening-sessions";

/** One local database per library. Opening it never contacts a provider. */
export function createCachedLibrary(db: SqlDatabase, providerId: string, deps: PublishDependencies) {
  migrate(db);
  const queries = createLibraryQueries(db);
  const repositories = createRepositories(db);
  const playlists = createPlaylistStore(db, deps);
  const sections = createHomeSectionsStore(db, deps);
  const sessions = createListeningSessionsStore(db, deps);
  function getOrCreateInstallationId(): string {
    const row = db.prepare("SELECT value_json FROM app_settings WHERE key = 'installation_id'").get();
    if (row && typeof row.value_json === "string") {
      const value: unknown = JSON.parse(row.value_json);
      if (typeof value === "string") return value;
      throw new Error("Invalid installation ID setting.");
    }
    const id = deps.idGenerator();
    db.prepare("INSERT INTO app_settings (key, value_json, updated_at) VALUES ('installation_id', ?, ?)").run(JSON.stringify(id), deps.clock.now().toISOString());
    return id;
  }
  function getRevision(): string | null {
    const row = db.prepare("SELECT revision FROM catalogue_revisions WHERE provider_id = ? AND status = 'published'").get(providerId);
    if (!row) return null;
    if (typeof row.revision !== "string") throw new Error("Invalid local catalogue revision.");
    return row.revision;
  }
  function localDate(now: Date): string { return [String(now.getFullYear()).padStart(4, "0"), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-"); }
  const today = () => localDate(deps.clock.now());
  return {
    startListeningSession: sessions.startSession,
    getActiveListeningSession: sessions.getActiveSession,
    reconcileListeningSession: sessions.reconcileSession,
    recordObservedPlay: (input: Parameters<typeof recordObservedPlay>[1]) => recordObservedPlay(db, input, deps),
    runAlbumEnrichment: (client: Parameters<typeof runAlbumEnrichment>[1], options: Parameters<typeof runAlbumEnrichment>[3]) => runAlbumEnrichment(db, client, deps, options),
    setManualReleaseDateOverride: (albumId: string, rawDate: string) => setManualReleaseDateOverride(db, albumId, rawDate, deps),
    getReleaseDateCoverage: () => getReleaseDateCoverage(db),
    rebuildListeningStats: () => rebuildListeningStats(db),
    getListeningWindowStats: (identityId: string) => getListeningWindowStats(db, identityId, deps.clock.now()),
    async importPortableHistory(format: "json" | "csv", text: string) {
      const entries = format === "json" ? parsePortableHistoryJson(text) : parsePortableHistoryCsv(text);
      const batchId = deps.idGenerator();
      const records = entries.map((entry, index) => ({
        sourceEventKey: `portable:${batchId}:${index}`,
        artist: entry.artist, album: entry.album ?? null, track: entry.track, mbid: null,
        startedAt: new Date(entry.playedAt).toISOString(),
      }));
      await importHistoryBatches(db, "portable", async () => ({ records, nextCheckpoint: null, hasMore: false }), deps);
      const counts = db.prepare(`SELECT SUM(CASE WHEN e.status='matched' THEN 1 ELSE 0 END) AS matched,
        SUM(CASE WHEN e.status!='matched' THEN 1 ELSE 0 END) AS unmatched
        FROM listening_observations o JOIN event_observations eo ON eo.observation_id=o.id
        JOIN listening_events e ON e.id=eo.event_id WHERE o.source='file_import' AND o.source_event_key LIKE ?`).get(`portable:${batchId}:%`);
      return { imported: records.length, matched: Number(counts?.matched ?? 0), unmatched: Number(counts?.unmatched ?? 0) };
    },
    queries,
    exportPersonalState: repositories.exportPersonalState,
    restorePersonalState: (state: Record<string, Record<string, unknown>[]>) => {
      const current = repositories.exportPersonalState();
      const privateSettings = (current.app_settings ?? []).filter(row =>
        row.key === "sonos.connection" || row.key === "installation_id",
      );
      repositories.restorePersonalState({
        ...state,
        app_settings: [...(state.app_settings ?? []).filter(row =>
          row.key !== "sonos.connection" && row.key !== "installation_id",
        ), ...privateSettings],
      });
    },
    getRevision,
    getPlaybackSource(albumId: string, trackId?: string) {
      const source = (id: string) => {
        const rows = db.prepare("SELECT source_key FROM source_references WHERE provider_id = ? AND identity_id = ? AND status = 'active'").all(providerId, id);
        if (rows.length !== 1 || typeof rows[0]?.source_key !== "string") {
          throw new Error("The library item does not have an unambiguous active playback source. Refresh the library.");
        }
        return rows[0].source_key;
      };
      if (!queries.getAlbum(albumId)) throw new Error("The album is not available in the library.");
      const albumKey = source(albumId);
      if (trackId === undefined) return { albumKey };
      const track = db.prepare("SELECT identity_id FROM tracks WHERE identity_id = ? AND album_id = ?").get(trackId, albumId);
      if (!track) throw new Error("The selected track is not in this album.");
      return { albumKey, trackKey: source(trackId) };
    },
    listPlaylists: playlists.list,
    getPlaylist: playlists.get,
    saveStaticPlaylist: playlists.saveStatic,
    saveSmartPlaylist: playlists.saveSmart,
    deletePlaylist: playlists.remove,
    pinPlaylistToHome: playlists.pinToHome,
    unpinPlaylistFromHome: playlists.unpinFromHome,
    listHomeSections: () => sections.list(today()),
    reorderHomeSections: sections.reorder,
    setHomeSectionEnabled: sections.setEnabled,
    renameHomeSection: sections.rename,
    removeHomeSection: sections.remove,
    addHomeSection: sections.addSection,
    addBuiltinHomeSection: (id: string) => sections.addBuiltin(id, today()),
    resetHomeSections: () => sections.resetDefaults(today()),
    listBuiltinQueries: () => createBuiltinQueries(today()),
    previewQuery(query: unknown, options: { pageSize?: number; cursor?: string } = {}) {
      const revision = getRevision();
      if (revision === null) return null;
      const now = deps.clock.now(), date = localDate(now);
      const seed = hashQueryIdentity(`${getOrCreateInstallationId()}:${date}`);
      const result = executeMusicQuery(db, query, { nowIso: now.toISOString(), seed, catalogueRevision: revision, ...options });
      return result.ok ? { ok: true as const, totalMatches: result.value.totalCount, items: result.value.items, nextCursor: result.value.nextCursor, revision }
        : { ok: false as const, message: result.message };
    },
    isFavourite(id: string) {
      return repositories.isFavourite(id);
    },
    setFavourite(id: string, value: boolean) {
      const exists = db.prepare("SELECT 1 AS found FROM identities WHERE identity_id = ? AND entity_type IN ('album','artist','track') AND tombstoned_at IS NULL").get(id);
      if (!exists) throw new Error("Favourite entity is not available in the local library.");
      repositories.setFavourite(id, value, deps.clock.now().toISOString());
    },
    isAlbumFavourite(id: string) {
      return this.isFavourite(id);
    },
    setAlbumFavourite(id: string, value: boolean) {
      if (!queries.getAlbum(id)) throw new Error("Album is not available in the local library.");
      this.setFavourite(id, value);
    },
    getHomeRails() {
      const revision = getRevision();
      return revision === null ? null : readHomeRails(db, revision, deps.clock.now(), { installationId: getOrCreateInstallationId() });
    },
    refreshHomeRail(railId: string) {
      const rail = readHomeRails(db, getRevision() ?? "", deps.clock.now(), { railId })[0];
      if (!rail) throw new Error(`Unknown home rail: ${railId}`);
      const defaults = db.prepare("SELECT position, title, query_json, seed, limit_count FROM home_sections WHERE id = ?").get(railId);
      const value = (key: string, fallback: string | number): string | number =>
        typeof defaults?.[key] === "string" || typeof defaults?.[key] === "number" ? defaults[key] as string | number : fallback;
      db.prepare(`INSERT INTO home_sections (id, position, title, query_json, seed, limit_count, enabled, refresh_counter)
        VALUES (?, ?, ?, ?, ?, ?, 1, 1)
        ON CONFLICT(id) DO UPDATE SET refresh_counter = refresh_counter + 1`).run(
        railId, value("position", 0), value("title", rail.title), value("query_json", "{}"), value("seed", ""), value("limit_count", 12),
      );
      return this.getHomeRails();
    },
    getHomeRailPage(railId: string, options: { cursor?: string; pageSize?: number } = {}) {
      const revision = getRevision();
      return revision === null ? null : readHomeRailPage(db, revision, deps.clock.now(), railId, { installationId: getOrCreateInstallationId(), ...options });
    },
    async refresh(source: CatalogueSource, signal?: AbortSignal): Promise<string> {
      const revision = deps.idGenerator();
      await syncCatalogue(db, source, providerId, revision, deps, signal);
      return revision;
    },
  };
}
