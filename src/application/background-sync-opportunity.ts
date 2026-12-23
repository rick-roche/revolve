import { createSyncOpportunityCoordinator } from "./sync-opportunity-coordinator";

type BackgroundSyncLibrary = {
  getIntegrationPreferences: () => {
    lastFmEnabled: boolean;
    musicBrainzEnabled: boolean;
  };
  syncLastFmHistory: () => Promise<unknown>;
  refresh: (signal: AbortSignal) => Promise<unknown>;
  enrichAlbumReleaseDates: (options: { maxItems: number; signal: AbortSignal }) => Promise<unknown>;
  close: () => void;
};

export function createBackgroundSyncOpportunity(
  openLibrary: () => BackgroundSyncLibrary,
) {
  return async (): Promise<boolean> => {
    let library: BackgroundSyncLibrary | undefined;
    let succeeded = false;
    try {
      library = openLibrary();
      const current = library;
      const controller = new AbortController();
      const coordinator = createSyncOpportunityCoordinator({
        syncLastFm: () => current.syncLastFmHistory(),
        refreshCatalogue: () => current.refresh(controller.signal),
        enrichCatalogue: () =>
          current.enrichAlbumReleaseDates({ maxItems: 25, signal: controller.signal }),
      });
      await coordinator.onResume(library.getIntegrationPreferences());
      succeeded = true;
    } catch {
      succeeded = false;
    } finally {
      try {
        library?.close();
      } catch {
        succeeded = false;
      }
    }
    return succeeded;
  };
}
