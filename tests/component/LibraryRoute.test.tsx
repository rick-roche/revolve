import { fireEvent, render, screen } from "@testing-library/react-native";
import { useLocalSearchParams } from "expo-router";
import * as mockReact from "react";
import { StyleSheet, Text as mockText } from "react-native";
import * as ReactNative from "react-native";
import LibraryScreen from "../../app/(tabs)/library";
import { openMobileLibrary } from "../../src/application/mobile-library";
import { theme } from "../../src/components/theme";

const mockReplace = jest.fn();
const mockPush = jest.fn();
jest.mock("expo-router", () => ({
  useLocalSearchParams: jest.fn(),
  useRouter: () => ({ back: jest.fn(), canGoBack: () => false, push: mockPush, replace: mockReplace }),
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

const params = jest.mocked(useLocalSearchParams);
const openLibrary = jest.mocked(openMobileLibrary);

function setDevMode(value: boolean) {
  Object.defineProperty(globalThis, "__DEV__", { configurable: true, value });
}

function makeQueries() {
  return {
    listAlbums: jest.fn(() => ({ items: [], offset: 0, limit: 50 })),
    listArtists: jest.fn(() => ({ items: [], offset: 0, limit: 50 })),
    listGenres: jest.fn(() => ({ items: [], offset: 0, limit: 50 })),
    listTracks: jest.fn(() => ({ items: [], offset: 0, limit: 50 })),
    getAlbum: jest.fn(() => undefined),
    search: jest.fn(() => ({ albums: [], artists: [], genres: [], tracks: [] })),
    listFavourites: jest.fn(() => ({ items: [], offset: 0, limit: 50, totalCount: 2 })),
    countAlbums: jest.fn(() => 3),
    countArtists: jest.fn(() => 0),
    countGenres: jest.fn(() => 4),
    countTracks: jest.fn(() => 12),
    countFavourites: jest.fn(() => 2),
  };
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
      countPlaylists: jest.fn(() => 2),
      queries: makeQueries(),
      listPlaylists: jest.fn((offset = 0, limit = Number.MAX_SAFE_INTEGER) => [
        { id: "static-1", kind: "static", name: "Road Trip", trackIds: ["track-1"], createdAt: "a", updatedAt: "a", pinned: false },
        { id: "smart-1", kind: "smart", name: "Recent Jazz", query: { version: 1, entity: "album" }, createdAt: "b", updatedAt: "b", pinned: false },
      ].slice(offset, offset + limit)),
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

  it("shows populated and zero local counts, omits an unavailable count, and leaves playlists unchanged", () => {
    params.mockReturnValue({ mode: "cached" });

    const route = render(<LibraryScreen />);

    expect(screen.getByRole("button", { name: "Albums (3)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Artists (0)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Genres (4)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tracks (12)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Favourites (2)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Playlists (2)" })).toBeTruthy();

    const queries = openLibrary.mock.results[0]?.value.queries as ReturnType<typeof makeQueries>;
    queries.countGenres.mockImplementation(() => { throw new Error("offline database"); });
    route.rerender(<LibraryScreen />);

    expect(screen.getByRole("button", { name: "Albums (3)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Artists (0)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Genres" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Genres (4)" })).toBeNull();
    expect(screen.getByRole("button", { name: "Tracks (12)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Favourites (2)" })).toBeTruthy();
    expect(queries.countGenres).toHaveBeenCalledTimes(2);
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

  it("opens a truthful local playlist count and browses static and smart playlist titles read-only", () => {
    params.mockReturnValue({ mode: "cached" });
    render(<LibraryScreen />);
    expect(screen.getByRole("button", { name: "Playlists (2)" })).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Playlists (2)" }));
    expect(screen.getByText("Playlists (2)")).toBeTruthy();
    expect(screen.getByText("Road Trip")).toBeTruthy();
    expect(screen.getByText("Static playlist · 1 saved tracks")).toBeTruthy();
    expect(screen.getByText("Recent Jazz")).toBeTruthy();
    expect(screen.getByText("Smart playlist · saved query")).toBeTruthy();
    expect(openLibrary.mock.results[0]?.value.listPlaylists).toHaveBeenCalledWith(0, 50);
    expect(openLibrary.mock.results[0]?.value.saveStaticPlaylist).toBeUndefined();
  });

  it("offers explicit empty and recoverable error states for local playlists", () => {
    const library = {
      close: jest.fn(),
      getRevision: jest.fn(() => "cached-revision"),
      getActiveSonosHost: jest.fn(() => null),
      queries: makeQueries(),
      countPlaylists: jest.fn(() => 0),
      listPlaylists: jest.fn(() => []),
    };
    openLibrary.mockReturnValue(library as unknown as ReturnType<typeof openMobileLibrary>);
    params.mockReturnValue({ mode: "cached" });
    const route = render(<LibraryScreen />);
    fireEvent.press(screen.getByRole("button", { name: "Playlists (0)" }));
    expect(screen.getByText("No local playlists yet.")).toBeTruthy();
    route.unmount();

    const failing = {
      ...library,
      countPlaylists: jest.fn(() => 1),
      listPlaylists: jest.fn().mockImplementationOnce(() => { throw new Error("offline database"); })
        .mockReturnValue([{ id: "static-1", kind: "static", name: "Recovered", trackIds: [], createdAt: "a", updatedAt: "a", pinned: false }]),
    };
    openLibrary.mockReturnValue(failing as unknown as ReturnType<typeof openMobileLibrary>);
    const failedRoute = render(<LibraryScreen />);
    fireEvent.press(screen.getByRole("button", { name: "Playlists (1)" }));
    expect(screen.getByText("Couldn’t load local playlists.")).toBeTruthy();
    expect(screen.getByRole("header", { name: "Playlists (1)" })).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Retry" }));
    expect(screen.getByText("Recovered")).toBeTruthy();
    failedRoute.unmount();
  });

  it("does not fabricate a playlist count when counting fails and retries to the true count", () => {
    const library = {
      close: jest.fn(),
      getRevision: jest.fn(() => "cached-revision"),
      getActiveSonosHost: jest.fn(() => null),
      queries: makeQueries(),
      countPlaylists: jest.fn().mockReturnValueOnce(2).mockImplementationOnce(() => { throw new Error("offline database"); }).mockReturnValue(3),
      listPlaylists: jest.fn(() => [
        { id: "static-1", kind: "static", name: "Recovered", trackIds: [], createdAt: "a", updatedAt: "a", pinned: false },
      ]),
    };
    openLibrary.mockReturnValue(library as unknown as ReturnType<typeof openMobileLibrary>);
    params.mockReturnValue({ mode: "cached" });

    render(<LibraryScreen />);
    fireEvent.press(screen.getByRole("button", { name: "Playlists (2)" }));
    expect(screen.getByRole("header", { name: "Playlists" })).toBeTruthy();
    expect(screen.queryByRole("header", { name: "Playlists (0)" })).toBeNull();
    expect(screen.getByText("Couldn’t load local playlists.")).toBeTruthy();

    fireEvent.press(screen.getByRole("button", { name: "Retry" }));
    expect(screen.getByRole("header", { name: "Playlists (3)" })).toBeTruthy();
    expect(screen.getByText("Recovered")).toBeTruthy();
  });

  it("pages beyond 50 independently and sends the Mixes shortcut to its canonical cached route", () => {
    const items = Array.from({ length: 53 }, (_, index) => ({
      id: `playlist-${index}`, kind: "static" as const, name: `Playlist ${index}`, trackIds: [],
      createdAt: `${index}`, updatedAt: `${index}`, pinned: false,
    }));
    const library = {
      close: jest.fn(), getRevision: jest.fn(() => "cached-revision"), getActiveSonosHost: jest.fn(() => null), queries: makeQueries(),
      countPlaylists: jest.fn(() => items.length),
      listPlaylists: jest.fn((offset = 0, limit = Number.MAX_SAFE_INTEGER) => items.slice(offset, offset + limit)),
    };
    openLibrary.mockReturnValue(library as unknown as ReturnType<typeof openMobileLibrary>);
    params.mockReturnValue({ mode: "cached" });
    render(<LibraryScreen />);
    fireEvent.press(screen.getByRole("button", { name: "Playlists (53)" }));
    expect(screen.getByText("Playlist 0")).toBeTruthy();
    expect(screen.queryByText("Playlist 50")).toBeNull();
    fireEvent.press(screen.getByRole("button", { name: "More playlists" }));
    expect(screen.getByText("Playlist 50")).toBeTruthy();
    expect(screen.queryByText("Playlist 0")).toBeNull();
    expect(library.listPlaylists).toHaveBeenLastCalledWith(50, 50);
    fireEvent.press(screen.getByRole("button", { name: "Manage playlists in Mixes" }));
    expect(mockPush).toHaveBeenCalledWith("/(tabs)/mixes?mode=cached");
    expect(openLibrary).toHaveBeenCalledTimes(1);
  });
});
