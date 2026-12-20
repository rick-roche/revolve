import { fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";
import * as ReactNative from "react-native";
import { StyleSheet } from "react-native";
import { useLocalSearchParams } from "expo-router";
import MixesScreen from "../../app/(tabs)/mixes";
import { openMobileLibrary } from "../../src/application/mobile-library";
import { theme } from "../../src/components/theme";

const effects = { simulatorConstructions: 0 };
const mockReplace = jest.fn();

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
      listAlbums: () => ({ items: [] }),
      listArtists: () => ({ items: [] }),
      listGenres: () => ({ items: [] }),
      listTracks: () => ({ items: [] }),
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
  ])("shows an unavailable state for a production %s link before opening fixtures", (_name, mode) => {
    params.mockReturnValue({ mode });

    render(<MixesScreen />);

    expect(screen.getByText("Demo mode is unavailable in this build")).toBeTruthy();
    expect(screen.queryByTestId("redirect")).toBeNull();
    expect(openLibrary).not.toHaveBeenCalled();
    expect(effects.simulatorConstructions).toBe(0);
    fireEvent.press(screen.getByRole("button", { name: "Open cached mixes" }));
    expect(mockReplace).toHaveBeenCalledWith("/(tabs)/mixes?mode=cached");
    expect(openLibrary).not.toHaveBeenCalled();
    expect(effects.simulatorConstructions).toBe(0);
  });

  it.each(["light", "dark"] as const)("uses the %s palette for rejected demo content", scheme => {
    jest.spyOn(ReactNative, "useColorScheme").mockReturnValue(scheme);
    params.mockReturnValue({ mode: "demo" });

    const route = render(<MixesScreen />);

    const palette = theme[scheme];
    expect(StyleSheet.flatten(route.toJSON()?.props.style)).toEqual(expect.objectContaining({ backgroundColor: palette.canvas }));
    expect(StyleSheet.flatten(screen.getByText("Demo mode is unavailable in this build").props.style)).toEqual(expect.objectContaining({ color: palette.textPrimary }));
    expect(StyleSheet.flatten(screen.getByRole("button", { name: "Open cached mixes" }).props.style)).toEqual(expect.objectContaining({ backgroundColor: palette.elevated }));
  });

  it("omits simulator construction and controls from an ordinary production Mixes screen", async () => {
    render(<MixesScreen />);

    expect(openLibrary).toHaveBeenCalledWith("sonos");
    expect(await screen.findByText("Test track")).toBeTruthy();
    fireEvent.press(screen.getByText("Surprise me"));
    expect(screen.queryByText("Play mix in simulator")).toBeNull();
    expect(effects.simulatorConstructions).toBe(0);
  });

  it("recovers to cached mixes after the route receives cached params", () => {
    params.mockReturnValue({ mode: "demo" });
    const route = render(<MixesScreen />);
    expect(openLibrary).not.toHaveBeenCalled();
    expect(effects.simulatorConstructions).toBe(0);
    fireEvent.press(screen.getByRole("button", { name: "Open cached mixes" }));
    expect(openLibrary).not.toHaveBeenCalled();
    expect(effects.simulatorConstructions).toBe(0);

    params.mockReturnValue({ mode: "cached" });
    route.rerender(<MixesScreen />);
    expect(openLibrary).toHaveBeenCalledWith("sonos");
    expect(effects.simulatorConstructions).toBe(0);
  });

  it("preserves the development demo lifecycle and simulator control", async () => {
    setDevMode(true);
    params.mockReturnValue({ mode: "demo" });

    render(<MixesScreen />);

    expect(openLibrary).toHaveBeenCalledWith("demo");
    expect(await screen.findByText("Test track")).toBeTruthy();
    fireEvent.press(screen.getByText("Surprise me"));
    expect(screen.getByText("Play mix in simulator")).toBeTruthy();
    expect(effects.simulatorConstructions).toBe(1);
  });
});
