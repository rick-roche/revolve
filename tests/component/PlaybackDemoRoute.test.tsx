import { act, render, screen } from "@testing-library/react-native";
import React from "react";

const mockRouteEffects = {
  simulatorConstructions: 0,
  libraryOpens: 0,
};
const mockReadPlaybackStatus = jest.fn().mockResolvedValue({ kind: "unavailable", targets: [] });
const mockCreateQueueManager = jest.fn(() => ({}));
const mockCreateRoomManager = jest.fn(() => ({}));
const mockCreateNowPlayingModel = jest.fn(() => ({ kind: "unknown", message: "Unavailable" }));
const originalDev = global.__DEV__;

jest.mock("../../src/providers/simulator/simulator-provider", () => ({
  SimulatorProvider: class {
    catalogue = { albums: [{ sourceKey: "album-1", title: "Demo album" }], tracks: [] };

    constructor() {
      mockRouteEffects.simulatorConstructions += 1;
    }

    observe() {
      return {
        [Symbol.asyncIterator]: () => ({
          next: () => new Promise(() => {}),
        }),
      };
    }
  },
}));

jest.mock("../../src/application/mobile-library", () => ({
  openMobileLibrary: () => {
    mockRouteEffects.libraryOpens += 1;
    return { close: jest.fn() };
  },
}));

jest.mock("expo-router", () => ({
  Redirect: ({ href }: { href: string }) => {
    const { Text: RouteText } = jest.requireActual("react-native");
    return <RouteText testID="route-redirect">{href}</RouteText>;
  },
  useRouter: () => ({ replace: jest.fn(), back: jest.fn(), canGoBack: () => false }),
}));

jest.mock("../../src/application/album-play", () => ({ playAlbumNow: jest.fn() }));
jest.mock("../../src/application/queue-manager", () => ({
  createQueueManager: mockCreateQueueManager,
  groupQueueDisplay: jest.fn(() => []),
  saveQueueAsPlaylist: jest.fn(),
}));
jest.mock("../../src/application/room-manager", () => ({
  createRoomManager: mockCreateRoomManager,
  describePlaybackSource: jest.fn(() => ({ label: "Unknown" })),
}));
jest.mock("../../src/application/now-playing", () => ({
  createNowPlayingModel: mockCreateNowPlayingModel,
  performNowPlayingAction: jest.fn(),
}));
jest.mock("../../src/application/playback-status", () => ({ readPlaybackStatus: mockReadPlaybackStatus }));

describe("playback demo route", () => {
  beforeEach(() => {
    mockRouteEffects.simulatorConstructions = 0;
    mockRouteEffects.libraryOpens = 0;
    mockReadPlaybackStatus.mockClear();
    mockCreateQueueManager.mockClear();
    mockCreateRoomManager.mockClear();
    mockCreateNowPlayingModel.mockClear();
  });

  afterEach(() => {
    global.__DEV__ = originalDev;
  });

  it("redirects production renders without mounting simulator or fixture library", async () => {
    global.__DEV__ = false;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { default: PlaybackDemoRoute } = require("../../app/playback-demo");

    await render(<PlaybackDemoRoute />);

    expect(screen.getByTestId("route-redirect")).toHaveTextContent("/");
    expect(mockRouteEffects.simulatorConstructions).toBe(0);
    expect(mockRouteEffects.libraryOpens).toBe(0);
    expect(mockReadPlaybackStatus).not.toHaveBeenCalled();
    expect(mockCreateQueueManager).not.toHaveBeenCalled();
    expect(mockCreateRoomManager).not.toHaveBeenCalled();
    expect(mockCreateNowPlayingModel).not.toHaveBeenCalled();
  });

  it("continues to mount the simulator demo in development", async () => {
    global.__DEV__ = true;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { default: PlaybackDemoRoute } = require("../../app/playback-demo");

    await render(<PlaybackDemoRoute />);

    expect(screen.getByText("Playback demo")).toBeTruthy();
    expect(mockRouteEffects.simulatorConstructions).toBe(1);
    await act(async () => {});
    expect(mockRouteEffects.libraryOpens).toBe(1);
  });
});
