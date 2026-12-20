import { fireEvent, render, screen } from "@testing-library/react-native";
import { useLocalSearchParams } from "expo-router";
import * as mockReact from "react";
import { StyleSheet, Text as mockText } from "react-native";
import * as ReactNative from "react-native";
import LibraryScreen from "../../app/(tabs)/library";
import { openMobileLibrary } from "../../src/application/mobile-library";
import { theme } from "../../src/components/theme";

const mockReplace = jest.fn();
jest.mock("expo-router", () => ({
  useLocalSearchParams: jest.fn(),
  useRouter: () => ({ back: jest.fn(), canGoBack: () => false, replace: mockReplace }),
  Redirect: ({ href }: { href: string }) => mockReact.createElement(mockText, { testID: "redirect" }, href),
}));
jest.mock("expo/fetch", () => ({ fetch: jest.fn() }));
jest.mock("../../src/application/mobile-library", () => ({ openMobileLibrary: jest.fn() }));
jest.mock("../../src/application/mobile-artwork", () => ({ createMobileArtwork: jest.fn(() => jest.fn()) }));
jest.mock("../../src/application/album-session", () => ({
  createAlbumSession: jest.fn(),
  createDemoAlbumSession: jest.fn(),
}));
jest.mock("../../src/application/library-playback", () => ({ prepareLibraryPlayback: jest.fn() }));
jest.mock("../../src/components/AlbumArtwork", () => ({ AlbumArtwork: () => null, CachedAlbumArtwork: () => null }));
jest.mock("../../src/components/library-explorer", () => ({ LibraryExplorer: () => null }));

const params = jest.mocked(useLocalSearchParams);
const openLibrary = jest.mocked(openMobileLibrary);

function setDevMode(value: boolean) {
  Object.defineProperty(globalThis, "__DEV__", { configurable: true, value });
}

describe("library route demo-mode boundary", () => {
  const originalDev = (globalThis as typeof globalThis & { __DEV__?: boolean }).__DEV__;

  beforeEach(() => {
    jest.clearAllMocks();
    params.mockReturnValue({});
    setDevMode(false);
    openLibrary.mockReturnValue({
      close: jest.fn(),
      getRevision: jest.fn(() => "cached-revision"),
      getActiveSonosHost: jest.fn(() => null),
    } as ReturnType<typeof openMobileLibrary>);
  });

  afterEach(() => jest.restoreAllMocks());
  afterAll(() => setDevMode(originalDev ?? true));

  it.each(["demo", ["cached", "demo"]])("shows a safe unavailable state for release demo request %p before opening a library", mode => {
    params.mockReturnValue({ mode } as ReturnType<typeof useLocalSearchParams>);

    render(<LibraryScreen />);

    expect(screen.getByText("Demo mode is unavailable in this build")).toBeTruthy();
    expect(screen.queryByTestId("redirect")).toBeNull();
    expect(openLibrary).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Open cached library" })).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Open cached library" }));
    expect(mockReplace).toHaveBeenCalledWith("/(tabs)/library?mode=cached");
    expect(openLibrary).not.toHaveBeenCalled();
  });

  it.each(["light", "dark"] as const)("uses the %s palette for rejected demo content", scheme => {
    jest.spyOn(ReactNative, "useColorScheme").mockReturnValue(scheme);
    params.mockReturnValue({ mode: "demo" });

    const route = render(<LibraryScreen />);

    const palette = theme[scheme];
    expect(StyleSheet.flatten(route.toJSON()?.props.style)).toEqual(expect.objectContaining({ backgroundColor: palette.canvas }));
    expect(StyleSheet.flatten(screen.getByText("Demo mode is unavailable in this build").props.style)).toEqual(expect.objectContaining({ color: palette.textPrimary }));
    expect(StyleSheet.flatten(screen.getByRole("button", { name: "Open cached library" }).props.style)).toEqual(expect.objectContaining({ backgroundColor: palette.elevated }));
  });

  it("mounts the ordinary cached library route", () => {
    params.mockReturnValue({ mode: "cached" });

    render(<LibraryScreen />);

    expect(screen.queryByTestId("redirect")).toBeNull();
    expect(openLibrary).toHaveBeenCalledWith("sonos");
    expect(screen.queryByText("Open demo library")).toBeNull();
  });

  it("recovers to cached library after the route receives cached params", () => {
    params.mockReturnValue({ mode: "demo", albumId: "unsafe-stale-selection" });
    const route = render(<LibraryScreen />);
    expect(openLibrary).not.toHaveBeenCalled();
    fireEvent.press(screen.getByRole("button", { name: "Open cached library" }));
    expect(openLibrary).not.toHaveBeenCalled();

    params.mockReturnValue({ mode: "cached" });
    route.rerender(<LibraryScreen />);
    expect(openLibrary).toHaveBeenCalledWith("sonos");
  });
});
