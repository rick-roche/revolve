import { randomUUID } from "expo-crypto";
import { fetch as expoFetch } from "expo/fetch";

import { openAppDatabase, openDemoDatabase } from "../database/expo-driver";
import { createDemoCatalogueSource } from "../providers/simulator/catalogue-source";
import { personalSonosHost } from "./album-session";
import { createCachedLibrary } from "./cached-library";
import { createSonosCatalogueSource } from "./sonos-catalogue";

export type LibraryMode = "demo" | "sonos";

export function openMobileLibrary(mode: LibraryMode) {
  const demo = mode === "demo";
  const db = demo ? openDemoDatabase() : openAppDatabase();
  try {
    const library = createCachedLibrary(db, demo ? "demo" : `sonos:${personalSonosHost}`, {
      clock: { now: () => new Date() },
      idGenerator: randomUUID,
    });
    const source = demo ? createDemoCatalogueSource() : createSonosCatalogueSource(personalSonosHost, expoFetch);
    return {
      queries: library.queries,
      recordObservedPlay: library.recordObservedPlay,
      runAlbumEnrichment: library.runAlbumEnrichment,
      setManualReleaseDateOverride: library.setManualReleaseDateOverride,
      getReleaseDateCoverage: library.getReleaseDateCoverage,
      rebuildListeningStats: library.rebuildListeningStats,
      getListeningWindowStats: library.getListeningWindowStats,
      importPortableHistory: library.importPortableHistory,
      listPlaylists: library.listPlaylists,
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
      getHomeRails: library.getHomeRails,
      refreshHomeRail: library.refreshHomeRail,
      getHomeRailPage: library.getHomeRailPage,
      isFavourite: library.isFavourite,
      setFavourite: library.setFavourite,
      isAlbumFavourite: library.isAlbumFavourite,
      setAlbumFavourite: library.setAlbumFavourite,
      refresh: (signal: AbortSignal) => library.refresh(source, signal),
      close: () => db.close(),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
