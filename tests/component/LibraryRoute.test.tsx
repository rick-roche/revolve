import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { useLocalSearchParams } from "expo-router";
import * as mockReact from "react";
import { StyleSheet, Text as mockText } from "react-native";
import * as ReactNative from "react-native";
import LibraryScreen from "../../app/(tabs)/library";
import { prepareLibraryMixPlayback, prepareLibraryPlayback } from "../../src/application/library-playback";
import { openMobileLibrary } from "../../src/application/mobile-library";
import { theme } from "../../src/components/theme";

const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockRefresh = jest.fn(async () => {});
let mockSonosSnapshot: {
  status: string;
  error: string | null;
  topology: unknown;
  activeRoom: { host: string } | null;
  playbackState: { status: string; source: string } | null;
  queue: unknown;
  provider: unknown;
} = { status: "disconnected", error: null, topology: null, activeRoom: null, playbackState: null, queue: null, provider: null };
jest.mock("expo-router", () => ({
  useLocalSearchParams: jest.fn(),
  useFocusEffect: (callback: () => void) => mockReact.useEffect(callback, [callback]),
  useRouter: () => ({ back: jest.fn(), canGoBack: () => false, push: mockPush, replace: mockReplace }),
  Redirect: ({ href }: { href: string }) => mockReact.createElement(mockText, { testID: "redirect" }, href),
}));
jest.mock("../../src/application/sonos-session-context", () => ({
  useOptionalSonosSession: () => ({ refresh: mockRefresh, selectRoom: jest.fn(async () => {}) }),
  useOptionalSonosSelector: (selector: (snapshot: unknown) => unknown, fallback: unknown) => {
    if (!selector) return fallback;
    const first = selector(mockSonosSnapshot);
    const second = selector(mockSonosSnapshot);
    if (!Object.is(first, second)) {
      throw new Error("useOptionalSonosSelector selector must return a referentially stable value for the same snapshot.");
    }
    return first;
  },
  useOptionalSonosActions: () => ({ connect: jest.fn(), disconnect: jest.fn(), selectRoom: jest.fn(async () => {}), refresh: mockRefresh, executeCommand: jest.fn(async () => {}) }),
}));
jest.mock("expo/fetch", () => ({ fetch: jest.fn() }));
jest.mock("../../src/application/mobile-library", () => ({ openMobileLibrary: jest.fn() }));
jest.mock("../../src/application/sonos-discovery", () => ({ discoverSonosHousehold: jest.fn() }));
jest.mock("../../src/application/sonos-connection-store", () => ({ saveSonosConnection: jest.fn() }));
jest.mock("../../src/application/mobile-artwork", () => ({ createMobileArtwork: jest.fn(() => jest.fn()) }));
jest.mock("../../src/application/album-session", () => ({
  createAlbumSession: jest.fn(),
  createDemoAlbumSession: jest.fn(),
}));
jest.mock("../../src/application/library-playback", () => ({ prepareLibraryPlayback: jest.fn(), prepareLibraryMixPlayback: jest.fn() }));
jest.mock("../../src/components/AlbumArtwork", () => ({ AlbumArtwork: () => null, CachedAlbumArtwork: () => null }));
jest.mock("../../src/components/NowPlayingBar", () => {
  const { Text } = jest.requireActual<typeof import("react-native")>("react-native");
  function MockNowPlayingBar() {
    return <Text>Now playing dock</Text>;
  }
  return MockNowPlayingBar;
});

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
    mockSonosSnapshot = { status: "disconnected", error: null, topology: null, activeRoom: null, playbackState: null, queue: null, provider: null };
    params.mockReturnValue({});
    setDevMode(false);
    openLibrary.mockReturnValue({
      close: jest.fn(),
      getRevision: jest.fn(() => "cached-revision"),
      getActiveSonosHost: jest.fn(() => null),
      getSelectedSonosConnection: jest.fn(() => ({ selectedHost: null, selectedRoomName: null, knownHosts: [] })),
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

  it.each(["demo", ["cached", "demo"]])("shows a safe unavailable state for release demo request %p before opening a library", async (mode) => {
    params.mockReturnValue({ mode } as ReturnType<typeof useLocalSearchParams>);

    await render(<LibraryScreen />);

    expect(screen.getByText("Demo mode is unavailable in this build")).toBeTruthy();
    expect(screen.queryByTestId("redirect")).toBeNull();
    expect(openLibrary).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Open cached library" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Open cached library" }));
    expect(mockReplace).toHaveBeenCalledWith("/(tabs)/library?mode=cached");
    expect(openLibrary).not.toHaveBeenCalled();
  });

  it.each(["light", "dark"] as const)("uses the %s palette for rejected demo content", async (scheme) => {
    jest.spyOn(ReactNative, "useColorScheme").mockReturnValue(scheme);
    params.mockReturnValue({ mode: "demo" });

    await render(<LibraryScreen />);

    const palette = theme[scheme];
    expect(StyleSheet.flatten(screen.toJSON()?.props.style)).toEqual(expect.objectContaining({ backgroundColor: palette.canvas }));
    expect(StyleSheet.flatten(screen.getByText("Demo mode is unavailable in this build").props.style)).toEqual(expect.objectContaining({ color: palette.textPrimary }));
    expect(StyleSheet.flatten(screen.getByRole("button", { name: "Open cached library" }).props.style)).toEqual(expect.objectContaining({ backgroundColor: palette.elevated }));
  });

  it("mounts the ordinary cached library route", async () => {
    params.mockReturnValue({ mode: "cached" });

    await render(<LibraryScreen />);

    expect(screen.queryByTestId("redirect")).toBeNull();
    expect(openLibrary).toHaveBeenCalledWith("sonos");
    expect(screen.queryByText("Open demo library")).toBeNull();
    expect(screen.getByText("Now playing dock")).toBeTruthy();
  });

  it("keeps speaker and room selection out of Library options", async () => {
    params.mockReturnValue({ mode: "cached" });
    await render(<LibraryScreen />);
    await fireEvent.press(screen.getByRole("button", { name: "Library options" }));
    expect(screen.queryByRole("button", { name: /^Speaker:/ })).toBeNull();
    expect(screen.queryByText("Choose a Sonos room")).toBeNull();
  });

  it("leaves playback untouched on Cancel and starts it only on confirmation", async () => {
    const album = { id: "album-1", title: "Blue", artistName: "Artist", artworkUri: null, artistId: "artist-1", trackCount: 1, labels: [] };
    const source = { albumKey: "sonos:album:blue" };
    const play = jest.fn(async () => {});
    const alert = jest.spyOn(ReactNative.Alert, "alert").mockImplementation(() => {});
    const prepare = jest.mocked(prepareLibraryPlayback);
    prepare.mockResolvedValue({ album: { id: "blue", title: "Blue", artist: "Artist", tracks: [] }, rooms: ["Living Room"], play });
    params.mockReturnValue({ mode: "cached", albumId: album.id });
    openLibrary.mockReturnValue({
      ...openLibrary(),
      isFavourite: jest.fn(() => false),
      getPlaybackSource: jest.fn(() => source),
      getSelectedSonosConnection: jest.fn(() => ({ selectedHost: "192.168.1.20" })),
      queries: {
        ...makeQueries(),
        getAlbum: jest.fn(() => album),
        listTracks: jest.fn(() => ({
          items: [{ id: "track-1", title: "Blue Song", albumTitle: "Blue", albumId: album.id, trackNumber: 1, discNumber: 1 }],
          offset: 0, limit: 50,
        })),
      },
    } as ReturnType<typeof openMobileLibrary>);

    await render(<LibraryScreen />);
    const pressPlay = async () => await fireEvent.press(screen.getByRole("button", { name: "Play album Blue" }));
    await pressPlay();
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    expect(prepare).toHaveBeenCalledWith("sonos", source, undefined);
    expect(alert.mock.calls[0]?.[1]).toContain("Living Room");
    expect(alert.mock.calls[0]?.[2]?.[0]).toMatchObject({ text: "Cancel", style: "cancel" });
    alert.mock.calls[0]?.[2]?.[0]?.onPress?.();
    expect(play).not.toHaveBeenCalled();

    await pressPlay();
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(2));
    expect(play).not.toHaveBeenCalled();
    await act(async () => { alert.mock.calls[1]?.[2]?.[1]?.onPress?.(); });
    expect(play).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    expect(screen.getByText("Sonos confirmed playback.")).toBeTruthy();
  });

  it("recovers from a playback preparation error on the next Play press", async () => {
    mockSonosSnapshot = {
      status: "connected", error: null, topology: null, activeRoom: { host: "192.168.1.20" },
      playbackState: { status: "stopped", source: "local" }, queue: null, provider: null,
    };
    const album = { id: "album-1", title: "Blue", artistName: "Artist", artworkUri: null, artistId: "artist-1", trackCount: 1, labels: [] };
    const source = { albumKey: "sonos:album:blue" };
    const play = jest.fn(async () => {});
    const prepare = jest.mocked(prepareLibraryPlayback);
    prepare.mockRejectedValueOnce(new Error("Catalogue unavailable")).mockResolvedValueOnce({
      album: { id: "blue", title: "Blue", artist: "Artist", tracks: [] }, rooms: ["Living Room"], play,
    });
    params.mockReturnValue({ mode: "cached", albumId: album.id });
    openLibrary.mockReturnValue({
      ...openLibrary(),
      isFavourite: jest.fn(() => false),
      getPlaybackSource: jest.fn(() => source),
      getSelectedSonosConnection: jest.fn(() => ({ selectedHost: "192.168.1.20" })),
      queries: { ...makeQueries(), getAlbum: jest.fn(() => album), listTracks: jest.fn(() => ({ items: [], offset: 0, limit: 50 })) },
    } as ReturnType<typeof openMobileLibrary>);

    await render(<LibraryScreen />);
    const playButton = screen.getByRole("button", { name: "Play album Blue" });
    await fireEvent.press(playButton);
    expect(await screen.findByText("Catalogue unavailable")).toBeTruthy();
    await fireEvent.press(playButton);
    await waitFor(() => expect(screen.getByText("Sonos confirmed playback.")).toBeTruthy());
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("does not prepare playback when no Sonos host is selected", async () => {
    const album = { id: "album-1", title: "Blue", artistName: "Artist", artworkUri: null, artistId: "artist-1", trackCount: 1, labels: [] };
    const prepare = jest.mocked(prepareLibraryPlayback);
    params.mockReturnValue({ mode: "cached", albumId: album.id });
    openLibrary.mockReturnValue({
      ...openLibrary(),
      isFavourite: jest.fn(() => false),
      getPlaybackSource: jest.fn(() => ({ albumKey: "sonos:album:blue" })),
      getSelectedSonosConnection: jest.fn(() => ({ selectedHost: null })),
      queries: { ...makeQueries(), getAlbum: jest.fn(() => album), listTracks: jest.fn(() => ({ items: [], offset: 0, limit: 50 })) },
    } as ReturnType<typeof openMobileLibrary>);

    await render(<LibraryScreen />);
    await fireEvent.press(screen.getByRole("button", { name: "Play album Blue" }));
    expect(await screen.findByText("Connect to a Sonos room on Home first.")).toBeTruthy();
    expect(prepare).not.toHaveBeenCalled();
  });

  it("starts playback immediately without confirmation when connected and stopped or playing local content", async () => {
    mockSonosSnapshot = {
      status: "connected",
      error: null,
      topology: null,
      activeRoom: { host: "192.168.1.20" },
      playbackState: { status: "stopped", source: "local" },
      queue: null,
      provider: null,
    };
    const album = { id: "album-1", title: "Blue", artistName: "Artist", artworkUri: null, artistId: "artist-1", trackCount: 1, labels: [] };
    const source = { albumKey: "sonos:album:blue" };
    const play = jest.fn(async () => {});
    const alert = jest.spyOn(ReactNative.Alert, "alert").mockImplementation(() => {});
    const prepare = jest.mocked(prepareLibraryPlayback);
    prepare.mockResolvedValue({ album: { id: "blue", title: "Blue", artist: "Artist", tracks: [] }, rooms: ["Living Room"], play });
    params.mockReturnValue({ mode: "cached", albumId: album.id });
    openLibrary.mockReturnValue({
      ...openLibrary(),
      isFavourite: jest.fn(() => false),
      getPlaybackSource: jest.fn(() => source),
      getSelectedSonosConnection: jest.fn(() => ({ selectedHost: "192.168.1.20" })),
      queries: {
        ...makeQueries(),
        getAlbum: jest.fn(() => album),
        listTracks: jest.fn(() => ({
          items: [{ id: "track-1", title: "Blue Song", albumTitle: "Blue", albumId: album.id, trackNumber: 1, discNumber: 1 }],
          offset: 0, limit: 50,
        })),
      },
    } as ReturnType<typeof openMobileLibrary>);

    await render(<LibraryScreen />);
    await fireEvent.press(screen.getByRole("button", { name: "Play album Blue" }));

    await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
    expect(alert).not.toHaveBeenCalled();
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    expect(screen.getByText("Sonos confirmed playback.")).toBeTruthy();
  });

  it("keeps cached browsing compact and puts maintenance behind labeled Library options", async () => {
    params.mockReturnValue({ mode: "cached" });

    await render(<LibraryScreen />);

    expect(screen.getByRole("button", { name: "Library options" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Refresh from Sonos" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Library options" }));
    expect(screen.getByRole("button", { name: "Refresh from Sonos" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Load Sonos artwork over Wi-Fi" })).toBeTruthy();
  });

  it("shows populated and zero local counts, omits an unavailable count, and leaves playlists unchanged", async () => {
    params.mockReturnValue({ mode: "cached" });

    const route = await render(<LibraryScreen />);

    expect(screen.getByRole("button", { name: "Albums (3)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Artists (0)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Genres (4)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tracks (12)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Favourites (2)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Playlists (2)" })).toBeTruthy();

    const queries = openLibrary.mock.results[0]?.value.queries as ReturnType<typeof makeQueries>;
    queries.countGenres.mockImplementation(() => { throw new Error("offline database"); });
    await route.rerender(<LibraryScreen />);

    expect(screen.getByRole("button", { name: "Albums (3)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Artists (0)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Genres" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Genres (4)" })).toBeNull();
    expect(screen.getByRole("button", { name: "Tracks (12)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Favourites (2)" })).toBeTruthy();
    expect(queries.countGenres).toHaveBeenCalledTimes(2);
  });

  it("recovers to cached library after the route receives cached params", async () => {
    params.mockReturnValue({ mode: "demo", albumId: "unsafe-stale-selection" });
    const route = await render(<LibraryScreen />);
    expect(openLibrary).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole("button", { name: "Open cached library" }));
    expect(openLibrary).not.toHaveBeenCalled();

    params.mockReturnValue({ mode: "cached" });
    await route.rerender(<LibraryScreen />);
    expect(openLibrary).toHaveBeenCalledWith("sonos");
  });

  it("opens a truthful local playlist count and browses static and smart playlist titles read-only", async () => {
    params.mockReturnValue({ mode: "cached" });
    await render(<LibraryScreen />);
    expect(screen.getByRole("button", { name: "Playlists (2)" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Playlists (2)" }));
    expect(screen.getByText("Playlists (2)")).toBeTruthy();
    expect(screen.getByText("Road Trip")).toBeTruthy();
    expect(screen.getByText("Static playlist · 1 saved tracks")).toBeTruthy();
    expect(screen.getByText("Recent Jazz")).toBeTruthy();
    expect(screen.getByText("Smart playlist · saved query")).toBeTruthy();
    expect(openLibrary.mock.results[0]?.value.listPlaylists).toHaveBeenCalledWith(0, 50);
    expect(openLibrary.mock.results[0]?.value.saveStaticPlaylist).toBeUndefined();
  });

  it("offers explicit empty and recoverable error states for local playlists", async () => {
    const library = {
      close: jest.fn(),
      getRevision: jest.fn(() => "cached-revision"),
      getActiveSonosHost: jest.fn(() => null),
      queries: makeQueries(),
      getSelectedSonosConnection: jest.fn(() => ({ selectedHost: null, selectedRoomName: null, knownHosts: [] })),
      countPlaylists: jest.fn(() => 0),
      listPlaylists: jest.fn(() => []),
    };
    openLibrary.mockReturnValue(library as unknown as ReturnType<typeof openMobileLibrary>);
    params.mockReturnValue({ mode: "cached" });
    const route = await render(<LibraryScreen />);
    await fireEvent.press(screen.getByRole("button", { name: "Playlists (0)" }));
    expect(screen.getByText("No local playlists yet.")).toBeTruthy();
    await route.unmount();

    const failing = {
      ...library,
      countPlaylists: jest.fn(() => 1),
      listPlaylists: jest.fn().mockImplementationOnce(() => { throw new Error("offline database"); })
        .mockReturnValue([{ id: "static-1", kind: "static", name: "Recovered", trackIds: [], createdAt: "a", updatedAt: "a", pinned: false }]),
    };
    openLibrary.mockReturnValue(failing as unknown as ReturnType<typeof openMobileLibrary>);
    const failedRoute = await render(<LibraryScreen />);
    await fireEvent.press(screen.getByRole("button", { name: "Playlists (1)" }));
    expect(screen.getByText("Couldn’t load local playlists.")).toBeTruthy();
    expect(screen.getByRole("header", { name: "Playlists (1)" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Retry playlists" }));
    expect(screen.getByText("Recovered")).toBeTruthy();
    await failedRoute.unmount();
  });

  it("does not fabricate a playlist count when counting fails and retries to the true count", async () => {
    const library = {
      close: jest.fn(),
      getRevision: jest.fn(() => "cached-revision"),
      getActiveSonosHost: jest.fn(() => null),
      queries: makeQueries(),
      getSelectedSonosConnection: jest.fn(() => ({ selectedHost: null, selectedRoomName: null, knownHosts: [] })),
      countPlaylists: jest.fn(() => 2),
      listPlaylists: jest.fn(() => [
        { id: "static-1", kind: "static", name: "Recovered", trackIds: [], createdAt: "a", updatedAt: "a", pinned: false },
      ]),
    };
    openLibrary.mockReturnValue(library as unknown as ReturnType<typeof openMobileLibrary>);
    params.mockReturnValue({ mode: "cached" });

    await render(<LibraryScreen />);
    library.countPlaylists.mockImplementationOnce(() => { throw new Error("offline database"); }).mockReturnValue(3);
    await fireEvent.press(screen.getByRole("button", { name: "Playlists (2)" }));
    expect(screen.getByRole("header", { name: "Playlists" })).toBeTruthy();
    expect(screen.queryByRole("header", { name: "Playlists (0)" })).toBeNull();
    expect(screen.getByText("Couldn’t load local playlists.")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Retry playlists" }));
    expect(screen.getByRole("header", { name: "Playlists (3)" })).toBeTruthy();
    expect(screen.getByText("Recovered")).toBeTruthy();
  });

  it("pages beyond 50 independently and sends the Mixes shortcut to its canonical cached route", async () => {
    const items = Array.from({ length: 53 }, (_, index) => ({
      id: `playlist-${index}`, kind: "static" as const, name: `Playlist ${index}`, trackIds: [],
      createdAt: `${index}`, updatedAt: `${index}`, pinned: false,
    }));
    const library = {
      close: jest.fn(), getRevision: jest.fn(() => "cached-revision"), getActiveSonosHost: jest.fn(() => null), queries: makeQueries(),
      getSelectedSonosConnection: jest.fn(() => ({ selectedHost: null, selectedRoomName: null, knownHosts: [] })),
      countPlaylists: jest.fn(() => items.length),
      listPlaylists: jest.fn((offset = 0, limit = Number.MAX_SAFE_INTEGER) => items.slice(offset, offset + limit)),
    };
    openLibrary.mockReturnValue(library as unknown as ReturnType<typeof openMobileLibrary>);
    params.mockReturnValue({ mode: "cached" });
    await render(<LibraryScreen />);
    await fireEvent.press(screen.getByRole("button", { name: "Playlists (53)" }));
    expect(screen.getByText("Playlist 0")).toBeTruthy();
    expect(screen.queryByText("Playlist 50")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "More playlists" }));
    expect(screen.getByText("Playlist 50")).toBeTruthy();
    expect(screen.queryByText("Playlist 0")).toBeNull();
    expect(library.listPlaylists).toHaveBeenLastCalledWith(50, 50);
    await fireEvent.press(screen.getByRole("button", { name: "Manage playlists in Mixes" }));
    expect(mockPush).toHaveBeenCalledWith("/(tabs)/mixes?mode=cached");
    expect(openLibrary).toHaveBeenCalledTimes(1);
  });

  it("queues all tracks across albums for a selected record label", async () => {
    mockSonosSnapshot = {
      status: "connected",
      error: null,
      topology: null,
      activeRoom: { host: "192.168.1.20" },
      playbackState: { status: "stopped", source: "local" },
      queue: null,
      provider: null,
    };
    const play = jest.fn(async () => {});
    const prepareMix = jest.mocked(prepareLibraryMixPlayback);
    prepareMix.mockResolvedValue({ rooms: ["Living Room"], play });
    const getPlaybackSource = jest.fn((albumId: string, trackId?: string) => ({
      albumKey: `sonos:album:A:ALBUM/${albumId}`,
      ...(trackId ? { trackKey: `sonos:track:A:ALBUM/${albumId}/${trackId}` } : {}),
    }));
    params.mockReturnValue({ mode: "cached", labelId: "label-1" });
    openLibrary.mockReturnValue({
      ...openLibrary(),
      getPlaybackSource,
      getSelectedSonosConnection: jest.fn(() => ({ selectedHost: "192.168.1.20" })),
      queries: {
        ...makeQueries(),
        getLabel: jest.fn(() => ({ id: "label-1", name: "Blue Note", albumCount: 2, artworkUri: null, artworkUris: [] })),
        listAlbums: jest.fn(() => ({
          items: [
            { id: "album-1", title: "Blue Train", artistName: "John Coltrane", artworkUri: null, releaseYear: 1958, trackCount: 1, artistId: "artist-1" },
            { id: "album-2", title: "Moanin'", artistName: "Art Blakey", artworkUri: null, releaseYear: 1958, trackCount: 1, artistId: "artist-2" },
          ],
          offset: 0, limit: 50,
        })),
        listTracks: jest.fn((_offset = 0, _limit = 50, filters?: { albumId?: string }) => ({
          items: filters?.albumId === "album-1"
            ? [{ id: "track-1", title: "Blue Train", albumTitle: "Blue Train", albumId: "album-1", trackNumber: 1, discNumber: 1 }]
            : [{ id: "track-2", title: "Moanin'", albumTitle: "Moanin'", albumId: "album-2", trackNumber: 1, discNumber: 1 }],
          offset: 0, limit: 50,
        })),
      },
    } as ReturnType<typeof openMobileLibrary>);

    await render(<LibraryScreen />);
    expect(screen.getByRole("header", { name: "Blue Note" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Play all albums from Blue Note" }));

    await waitFor(() => expect(prepareMix).toHaveBeenCalledTimes(1));
    expect(prepareMix).toHaveBeenCalledWith(
      [{ albumId: "album-1", id: "track-1" }, { albumId: "album-2", id: "track-2" }],
      getPlaybackSource,
      undefined,
    );
    await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    expect(screen.getByText("Sonos confirmed playback.")).toBeTruthy();
  });
});
