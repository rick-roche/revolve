import { randomUUID } from "expo-crypto";
import { fetch as expoFetch } from "expo/fetch";

import { openAppDatabase, openDemoDatabase } from "../database/expo-driver";
import { createDemoCatalogueSource } from "../providers/simulator/catalogue-source";
import { createCachedLibrary } from "./cached-library";
import { createSonosCatalogueSource } from "./sonos-catalogue";
import { sha256 } from "./portable-backup-crypto";
import { readSonosConnection, writeSonosConnection } from "./sonos-connection-store";
import { discoverSonosHousehold } from "./sonos-discovery";
import { backfillCatalogueAddedAt, backfillMissingReleaseYears } from "../database/catalogue-publisher";
import { secureCredentialStore } from "../providers/secure-store/expo-secure-credential-store";
import { createLastFmCredentialManager, type LastFmCredentials } from "./lastfm-credentials";
import type { LastFmWindowContinuation } from "../providers/lastfm/sync-window";
import type { HistoryRecord } from "../providers/lastfm/lastfm-client";
import Constants from "expo-constants";
import { getSharedMusicBrainzClient } from "./musicbrainz-enrichment";
import { createRequestPacer } from "../providers/rate-limit";
import type { EnrichmentProgress } from "../database/enrichment";

export type LibraryMode = "demo" | "sonos";
const backfilledModes = new Set<LibraryMode>();
const sharedLastFmPacer = createRequestPacer({ minIntervalMs: 250 });

export function openMobileLibrary(mode: LibraryMode) {
  const demo = mode === "demo";
  if (demo && (typeof __DEV__ !== "boolean" || __DEV__ !== true)) {
    throw new Error("Demo libraries are only available in development.");
  }
  const db = demo ? openDemoDatabase() : openAppDatabase();
  try {
    if (!backfilledModes.has(mode)) {
      backfillCatalogueAddedAt(db);
      backfillMissingReleaseYears(db);
      backfilledModes.add(mode);
    }
    const library = createCachedLibrary(db, demo ? "demo" : "sonos:local", {
      clock: { now: () => new Date() },
      idGenerator: randomUUID,
    }, sha256);
    const lastFmCredentials = createLastFmCredentialManager(secureCredentialStore);
    const saved = demo ? null : readSonosConnection(db);
    let activeSonosHost: string | null = saved?.selectedHost ?? null;

    const refresh = async (signal: AbortSignal, manualHost?: string) => {
      if (demo) {
        const result = await library.refresh(createDemoCatalogueSource(), signal);
        backfillCatalogueAddedAt(db);
        backfillMissingReleaseYears(db);
        return result;
      }
      const current = readSonosConnection(db);
      const discovery = await discoverSonosHousehold({
        fetchFn: expoFetch,
        savedHosts: current.knownHosts,
        ...(manualHost?.trim() ? { manualHost: manualHost.trim() } : {}),
      });
      const firstRoom = discovery.topology.visibleRooms[0];
      const chosenRoom =
        discovery.topology.visibleRooms.find(room => room.host === current.selectedHost)
        ?? discovery.topology.visibleRooms.find(room => room.host === discovery.seedHost)
        ?? firstRoom;
      activeSonosHost = discovery.seedHost;
      writeSonosConnection(db, {
        selectedHost: chosenRoom?.host ?? discovery.seedHost,
        selectedRoomName: chosenRoom?.name ?? current.selectedRoomName,
        knownHosts: discovery.topology.visibleRooms.map(room => room.host),
      });
      const source = createSonosCatalogueSource(discovery.seedHost, expoFetch);
      const result = await library.refresh(source, signal);
      backfillCatalogueAddedAt(db);
      backfillMissingReleaseYears(db);
      return result;
    };

    return {
      queries: library.queries,
      getLastFmSyncStatus: library.getLastFmSyncStatus,
      listUnmatchedLastFmTracks: library.listUnmatchedLastFmTracks,
      getPendingEnrichmentCount: library.getPendingEnrichmentCount,
      getPendingLabelEnrichmentCount: library.getPendingLabelEnrichmentCount,
      getLabelCoverage: library.getLabelCoverage,
      enrichAlbumLabels: (options?: { maxItems?: number; signal?: AbortSignal; onProgress?: (progress: EnrichmentProgress) => void }) => {
        if (demo) throw new Error("Live MusicBrainz enrichment is disabled in demo mode.");
        const fetchFn: typeof fetch = (input, init) => {
          const url = input instanceof Request ? input.url : String(input);
          const requestInit: NonNullable<Parameters<typeof expoFetch>[1]> = {};
          if (init?.headers) requestInit.headers = init.headers;
          if (init?.signal) requestInit.signal = init.signal;
          return expoFetch(url, requestInit);
        };
        const version = Constants.expoConfig?.version;
        const client = getSharedMusicBrainzClient({ fetchFn, ...(version ? { version } : {}) });
        return library.enrichAlbumLabels(client, options);
      },
      enrichAlbumReleaseDates: (options?: { maxItems?: number; signal?: AbortSignal; onProgress?: (progress: EnrichmentProgress) => void }) => {
        if (demo) throw new Error("Live MusicBrainz enrichment is disabled in demo mode.");
        const fetchFn: typeof fetch = (input, init) => {
          const url = input instanceof Request ? input.url : String(input);
          const requestInit: NonNullable<Parameters<typeof expoFetch>[1]> = {};
          if (init?.headers) requestInit.headers = init.headers;
          if (init?.signal) requestInit.signal = init.signal;
          return expoFetch(url, requestInit);
        };
        const version = Constants.expoConfig?.version;
        const client = getSharedMusicBrainzClient({ fetchFn, ...(version ? { version } : {}) });
        return library.enrichAlbumReleaseDates(client, options);
      },
      loadLastFmCredentials: () => demo ? Promise.resolve(null) : lastFmCredentials.load(),
      saveLastFmCredentials: async (credentials: LastFmCredentials) => { if (demo) throw new Error("Last.fm credentials are disabled in demo mode."); return lastFmCredentials.save(credentials); },
      clearLastFmCredentials: async () => { if (demo) return; return lastFmCredentials.clear(); },
      syncLastFmHistory: async (options?: { maxPages?: number; pageSize?: number; signal?: AbortSignal; continuation?: LastFmWindowContinuation; priorRecords?: HistoryRecord[] }) => {
        if (demo) throw new Error("Live Last.fm sync is disabled in demo mode.");
        const credentials = await lastFmCredentials.load();
        return library.syncLastFmHistory({ credentials, pacer: sharedLastFmPacer, fetchFn: (input, init) => expoFetch(String(input), init?.signal ? { signal: init.signal } : {}), ...options });
      },
      getAppearancePreference: library.getAppearancePreference,
      setAppearancePreference: library.setAppearancePreference,
      getIntegrationPreferences: library.getIntegrationPreferences,
      setIntegrationPreferences: library.setIntegrationPreferences,
      exportPersonalState: library.exportPersonalState,
      restorePersonalState: library.restorePersonalState,
      getPlaybackSource: library.getPlaybackSource,
      getSelectedSonosConnection: () => readSonosConnection(db),
      getActiveSonosHost: () => activeSonosHost,
      recordObservedPlay: library.recordObservedPlay,
      runAlbumEnrichment: library.runAlbumEnrichment,
      setManualReleaseDateOverride: library.setManualReleaseDateOverride,
      getReleaseDateCoverage: library.getReleaseDateCoverage,
      rebuildListeningStats: library.rebuildListeningStats,
      getListeningWindowStats: library.getListeningWindowStats,
      importPortableHistory: library.importPortableHistory,
      listPlaylists: library.listPlaylists,
      countPlaylists: library.countPlaylists,
      getPlaylist: library.getPlaylist,
      saveStaticPlaylist: library.saveStaticPlaylist,
      startListeningSession: library.startListeningSession,
      getActiveListeningSession: library.getActiveListeningSession,
      reconcileListeningSession: library.reconcileListeningSession,
      saveSmartPlaylist: library.saveSmartPlaylist,
      deletePlaylist: library.deletePlaylist,
      pinPlaylistToHome: library.pinPlaylistToHome,
      unpinPlaylistFromHome: library.unpinPlaylistFromHome,
      listHomeSections: library.listHomeSections,
      reorderHomeSections: library.reorderHomeSections,
      setHomeSectionEnabled: library.setHomeSectionEnabled,
      renameHomeSection: library.renameHomeSection,
      removeHomeSection: library.removeHomeSection,
      addHomeSection: library.addHomeSection,
      addBuiltinHomeSection: library.addBuiltinHomeSection,
      resetHomeSections: library.resetHomeSections,
      listBuiltinQueries: library.listBuiltinQueries,
      previewQuery: library.previewQuery,
      getRevision: library.getRevision,
      getCatalogueRevision: library.getCatalogueRevision,
      getHomeRails: library.getHomeRails,
      refreshHomeRail: library.refreshHomeRail,
      getHomeRailPage: library.getHomeRailPage,
      isFavourite: library.isFavourite,
      setFavourite: library.setFavourite,
      isAlbumFavourite: library.isAlbumFavourite,
      setAlbumFavourite: library.setAlbumFavourite,
      refresh,
      close: () => db.close(),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
