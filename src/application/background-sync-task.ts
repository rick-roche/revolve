import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import { openMobileLibrary } from "./mobile-library";
import { createBackgroundSyncOpportunity } from "./background-sync-opportunity";

export const BACKGROUND_SYNC_TASK = "revolve-background-sync";
const MINIMUM_INTERVAL_MINUTES = 12 * 60;

const runBackgroundSync = createBackgroundSyncOpportunity(() => openMobileLibrary("sonos"));

TaskManager.defineTask(BACKGROUND_SYNC_TASK, async ({ error }) => {
  if (error) return BackgroundTask.BackgroundTaskResult.Failed;
  const succeeded = await runBackgroundSync();
  return succeeded
    ? BackgroundTask.BackgroundTaskResult.Success
    : BackgroundTask.BackgroundTaskResult.Failed;
});

export async function registerBackgroundSyncTask(): Promise<void> {
  if (!(await TaskManager.isAvailableAsync())) return;
  if (await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK)) return;
  await BackgroundTask.registerTaskAsync(BACKGROUND_SYNC_TASK, {
    minimumInterval: MINIMUM_INTERVAL_MINUTES,
  });
}

export async function disableBackgroundSyncTask(): Promise<void> {
  if (!(await TaskManager.isAvailableAsync())) return;
  if (!(await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK))) return;
  await TaskManager.unregisterTaskAsync(BACKGROUND_SYNC_TASK);
}
