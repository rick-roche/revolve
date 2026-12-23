import { runSyncJobExclusive } from "./sync-job-lock";

export type SyncOpportunityPreferences = {
  lastFmEnabled: boolean;
  musicBrainzEnabled: boolean;
};

export type SyncOpportunityTasks = {
  syncLastFm: () => Promise<unknown>;
  refreshCatalogue: () => Promise<unknown>;
  enrichCatalogue: () => Promise<unknown>;
};

export function createSyncOpportunityCoordinator(tasks: SyncOpportunityTasks) {
  let running = false;

  return {
    async onResume(preferences: SyncOpportunityPreferences): Promise<void> {
      if (running) return;
      running = true;
      try {
        if (preferences.lastFmEnabled) {
          try { await runSyncJobExclusive("lastfm", tasks.syncLastFm); } catch { /* best-effort opportunity */ }
        }
        try { await tasks.refreshCatalogue(); } catch { /* best-effort opportunity */ }
        if (preferences.musicBrainzEnabled) {
          try { await runSyncJobExclusive("musicbrainz", tasks.enrichCatalogue); } catch { /* best-effort opportunity */ }
        }
      } finally {
        running = false;
      }
    },
  };
}
