import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import React from "react";
import * as ReactNative from "react-native";
import { Alert, StyleSheet } from "react-native";
import { useLocalSearchParams } from "expo-router";
import MixesScreen from "../../app/(tabs)/mixes";
import { openMobileLibrary } from "../../src/application/mobile-library";
import { TAB_BAR_CLEARANCE, theme } from "../../src/components/theme";

const effects = { simulatorConstructions: 0 };
const mockReplace = jest.fn();
const mockPrepareTracks = jest.fn();
const mockSonosSession = {
  status: "connected" as string,
  playbackState: { status: "playing", source: "external" },
  refresh: jest.fn().mockResolvedValue(undefined),
};

jest.mock("expo-router", () => ({
  useLocalSearchParams: jest.fn(),
  useRouter: () => ({ back: jest.fn(), canGoBack: () => false, replace: mockReplace }),
  Redirect: ({ href }: { href: string }) => {
    const { Text } = jest.requireActual("react-native");
    return <Text testID="redirect">{href}</Text>;
  },
}));

jest.mock("../../src/application/mobile-library", () => ({
  openMobileLibrary: jest.fn(() => ({
    close: jest.fn(),
    getRevision: () => "published",
    previewQuery: () => ({ ok: true, totalMatches: 1, items: [{ id: "track-1", title: "Test track" }] }),
    listPlaylists: () => [],
    saveSmartPlaylist: jest.fn(),
    saveStaticPlaylist: jest.fn(),
    deletePlaylist: jest.fn(),
    getHomeRails: () => [],
    pinPlaylistToHome: jest.fn(),
    unpinPlaylistFromHome: jest.fn(),
    queries: {
      listAlbums: () => ({ items: [{ id: "test-album", title: "Test album", artistId: "test-artist", trackCount: 1 }] }),
      listArtists: () => ({ items: [] }),
      listGenres: () => ({ items: [] }),
      listTracks: () => ({ items: [{ id: "track-1", title: "Test track", albumId: "test-album", albumTitle: "Test album", discNumber: 1, trackNumber: 1 }] }),
    },
  })),
}));

jest.mock("../../src/providers/simulator/simulator-provider", () => ({
  SimulatorProvider: class {
    constructor() {
      effects.simulatorConstructions += 1;
    }
  },
}));
jest.mock("../../src/application/album-session", () => ({
  createAlbumSession: () => ({ preparePlayTracks: mockPrepareTracks }),
}));
jest.mock("../../src/components/NowPlayingBar", () => {
  const { Text } = jest.requireActual<typeof import("react-native")>("react-native");
  function MockNowPlayingBar() {
    return <Text>Now playing dock</Text>;
  }
  return MockNowPlayingBar;
});
jest.mock("expo/fetch", () => ({ fetch: jest.fn() }));
jest.mock("../../src/application/sonos-session-context", () => ({
  useOptionalSonosSession: () => mockSonosSession,
  useOptionalSonosSelector: (selector: (snapshot: unknown) => unknown, fallback: unknown) => {
    const { connect: _connect, disconnect: _disconnect, selectRoom: _selectRoom, refresh: _refresh, executeCommand: _executeCommand, ...snapshot } = mockSonosSession;
    if (!selector) return fallback;
    const first = selector(snapshot);
    const second = selector(snapshot);
    if (!Object.is(first, second)) {
      throw new Error("useOptionalSonosSelector selector must return a referentially stable value for the same snapshot.");
    }
    return first;
  },
  useOptionalSonosActions: () => ({ connect: mockSonosSession.connect, disconnect: mockSonosSession.disconnect, selectRoom: mockSonosSession.selectRoom, refresh: mockSonosSession.refresh, executeCommand: mockSonosSession.executeCommand }),
}));

const params = jest.mocked(useLocalSearchParams);
const openLibrary = jest.mocked(openMobileLibrary);

function setDevMode(value: boolean) {
  Object.defineProperty(globalThis, "__DEV__", { configurable: true, value });
}

describe("Mixes simulator boundary", () => {
  const originalDev = (globalThis as typeof globalThis & { __DEV__?: boolean }).__DEV__;

  beforeEach(() => {
    jest.clearAllMocks();
    mockReplace.mockClear();
    effects.simulatorConstructions = 0;
    params.mockReturnValue({});
    setDevMode(false);
  });

  afterEach(() => jest.restoreAllMocks());
  afterAll(() => setDevMode(originalDev ?? true));

  it.each([
    ["single demo mode", "demo"],
    ["repeated demo mode", ["cached", "demo"]],
  ])("shows an unavailable state for a production %s link before opening fixtures", async (_name, mode) => {
    params.mockReturnValue({ mode });

    await render(<MixesScreen />);

    expect(screen.getByText("Demo mode is unavailable in this build")).toBeTruthy();
    expect(screen.queryByTestId("redirect")).toBeNull();
    expect(openLibrary).not.toHaveBeenCalled();
    expect(effects.simulatorConstructions).toBe(0);
    await fireEvent.press(screen.getByRole("button", { name: "Open cached mixes" }));
    expect(mockReplace).toHaveBeenCalledWith("/(tabs)/mixes?mode=cached");
    expect(openLibrary).not.toHaveBeenCalled();
    expect(effects.simulatorConstructions).toBe(0);
  });

  it.each(["light", "dark"] as const)("uses the %s palette for rejected demo content", async (scheme) => {
    jest.spyOn(ReactNative, "useColorScheme").mockReturnValue(scheme);
    params.mockReturnValue({ mode: "demo" });

    await render(<MixesScreen />);

    const palette = theme[scheme];
    expect(StyleSheet.flatten(screen.toJSON()?.props.style)).toEqual(expect.objectContaining({ backgroundColor: palette.canvas }));
    expect(StyleSheet.flatten(screen.getByText("Demo mode is unavailable in this build").props.style)).toEqual(expect.objectContaining({ color: palette.textPrimary }));
    expect(StyleSheet.flatten(screen.getByRole("button", { name: "Open cached mixes" }).props.style)).toEqual(expect.objectContaining({ backgroundColor: palette.elevated }));
  });

  it("omits simulator construction and controls from an ordinary production Mixes screen", async () => {
    await render(<MixesScreen />);

    expect(openLibrary).toHaveBeenCalledWith("sonos");
    const scrollView = screen.toJSON();
    expect(JSON.stringify(scrollView)).toContain(`"paddingBottom":${TAB_BAR_CLEARANCE + 84}`);
    await fireEvent.press(screen.getByText("Track shuffle"));
    expect(await screen.findByText("Test track")).toBeTruthy();
    expect(screen.queryByText("Play mix in simulator")).toBeNull();
    expect(effects.simulatorConstructions).toBe(0);
  });

  it("does not offer simulated playback for a real cached library in development", async () => {
    setDevMode(true);
    await render(<MixesScreen />);

    expect(openLibrary).toHaveBeenCalledWith("sonos");
    await fireEvent.press(await screen.findByText("Surprise me"));
    expect(screen.queryByText("Play mix in simulator")).toBeNull();
    expect(effects.simulatorConstructions).toBe(0);
  });

  it("prepares a real mix and asks before replacing the selected room queue", async () => {
    mockSonosSession.playbackState = { status: "playing", source: "external" };
    const library = openLibrary("sonos");
    const play = jest.fn(async () => {});
    mockPrepareTracks.mockResolvedValueOnce({ rooms: ["Kitchen"], play });
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
    openLibrary.mockReturnValueOnce({
      ...library,
      getSelectedSonosConnection: () => ({ selectedHost: "192.168.1.1", selectedRoomName: "Kitchen", knownHosts: [] }),
      getPlaybackSource: () => ({ albumKey: "sonos:album:A%3AALBUM%2Fa", trackKey: "sonos:track:A%3AALBUM%2Fa%2Ft" }),
      queries: {
        ...library.queries,
        listAlbums: () => ({ items: [{ id: "a", title: "A", artistId: "artist", trackCount: 1 }], offset: 0, limit: 500 }),
        listTracks: () => ({ items: [{ id: "t", title: "T", albumId: "a", albumTitle: "A", discNumber: 1, trackNumber: 1 }], offset: 0, limit: 500 }),
      },
    });
    await render(<MixesScreen />);
    await fireEvent.press(await screen.findByText("Track shuffle"));
    await fireEvent.press(screen.getByText("Play mix"));
    await waitFor(() => expect(mockPrepareTracks).toHaveBeenCalledWith([{ albumId: "A:ALBUM/a", trackId: "t" }]));
    expect(alert).toHaveBeenCalledWith(expect.stringContaining("Play"), expect.stringContaining("Kitchen"), expect.any(Array));
    expect(play).not.toHaveBeenCalled();
  });

  it.each([
    ["stopped", "external"],
    ["playing", "local"],
  ])("plays without confirmation when connected playback is %s / %s", async (status, source) => {
    mockSonosSession.status = "connected";
    mockSonosSession.playbackState = { status, source };
    const library = openLibrary("sonos");
    const play = jest.fn(async () => {});
    mockPrepareTracks.mockResolvedValueOnce({ rooms: ["Kitchen"], play });
    openLibrary.mockReturnValueOnce({
      ...library,
      getSelectedSonosConnection: () => ({ selectedHost: "192.168.1.1", selectedRoomName: "Kitchen", knownHosts: [] }),
      getPlaybackSource: () => ({ albumKey: "sonos:album:A%3AALBUM%2Fa", trackKey: "sonos:track:A%3AALBUM%2Fa%2Ft" }),
      queries: {
        ...library.queries,
        listAlbums: () => ({ items: [{ id: "a", title: "A", artistId: "artist", trackCount: 1 }], offset: 0, limit: 500 }),
        listTracks: () => ({ items: [{ id: "t", title: "T", albumId: "a", albumTitle: "A", discNumber: 1, trackNumber: 1 }], offset: 0, limit: 500 }),
      },
    });
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
    await render(<MixesScreen />);
    await fireEvent.press(await screen.findByText("Track shuffle"));
    await fireEvent.press(screen.getByText("Play mix"));
    await waitFor(() => expect(mockPrepareTracks).toHaveBeenCalled());
    await waitFor(() => expect(play).toHaveBeenCalled());
    expect(alert).not.toHaveBeenCalled();
    await waitFor(() => expect(mockSonosSession.refresh).toHaveBeenCalled());
  });

  it("keeps the unavailable catalogue message readable in dark mode", async () => {
    jest.spyOn(ReactNative, "useColorScheme").mockReturnValue("dark");
    openLibrary.mockImplementationOnce(() => { throw new Error("Library offline"); });
    await render(<MixesScreen />);

    expect(screen.getByRole("header", { name: "Mixes & playlists" })).toHaveStyle({ color: theme.dark.textPrimary });
    expect(screen.getByText(/No catalogue has been published/)).toHaveStyle({ color: theme.dark.textSecondary });
  });

  it("recovers to cached mixes after the route receives cached params", async () => {
    params.mockReturnValue({ mode: "demo" });
    const route = await render(<MixesScreen />);
    expect(openLibrary).not.toHaveBeenCalled();
    expect(effects.simulatorConstructions).toBe(0);
    await fireEvent.press(screen.getByRole("button", { name: "Open cached mixes" }));
    expect(openLibrary).not.toHaveBeenCalled();
    expect(effects.simulatorConstructions).toBe(0);

    params.mockReturnValue({ mode: "cached" });
    await route.rerender(<MixesScreen />);
    expect(openLibrary).toHaveBeenCalledWith("sonos");
    expect(effects.simulatorConstructions).toBe(0);
  });

  it("preserves the development demo lifecycle and simulator control", async () => {
    setDevMode(true);
    params.mockReturnValue({ mode: "demo" });

    await render(<MixesScreen />);

    expect(openLibrary).toHaveBeenCalledWith("demo");
    await fireEvent.press(screen.getByText("Track shuffle"));
    expect(await screen.findByText("Mix plan")).toBeTruthy();
    expect(screen.getByText("Play mix in simulator")).toBeTruthy();
    expect(effects.simulatorConstructions).toBe(1);
  });
});
