import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import { BACKGROUND_SYNC_TASK, disableBackgroundSyncTask } from "../../src/application/background-sync-task";

jest.mock("expo-background-task", () => ({
  BackgroundTaskResult: { Failed: "failed", Success: "success" },
  registerTaskAsync: jest.fn(),
}));

jest.mock("expo-task-manager", () => ({
  defineTask: jest.fn(),
  isAvailableAsync: jest.fn(),
  isTaskRegisteredAsync: jest.fn(),
  unregisterTaskAsync: jest.fn(),
}));

jest.mock("../../src/application/mobile-library", () => ({
  openMobileLibrary: jest.fn(),
}));

describe("disableBackgroundSyncTask", () => {
  beforeEach(() => jest.clearAllMocks());

  it("unregisters an already scheduled background sync task", async () => {
    (TaskManager.isAvailableAsync as jest.Mock).mockResolvedValue(true);
    (TaskManager.isTaskRegisteredAsync as jest.Mock).mockResolvedValue(true);

    await disableBackgroundSyncTask();

    expect(TaskManager.isTaskRegisteredAsync).toHaveBeenCalledWith(BACKGROUND_SYNC_TASK);
    expect(TaskManager.unregisterTaskAsync).toHaveBeenCalledWith(BACKGROUND_SYNC_TASK);
    expect(BackgroundTask.registerTaskAsync).not.toHaveBeenCalled();
  });
});
