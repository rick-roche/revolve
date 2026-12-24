import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react-native";
import * as ReactNative from "react-native";
import { FlatList, View } from "react-native";
import { LibraryExplorer } from "../../src/components/library-explorer";
import { theme } from "../../src/components/theme";
import type { createLibraryQueries } from "../../src/application/library-queries";

const album = { id: "album-1", title: "Blue", artistName: "Artist", artworkUri: null };
const track = { id: "track-1", title: "Blue Song", albumTitle: "Blue", albumId: "album-1", trackNumber: 1, discNumber: 1 };
const genre = { id: "genre-1", name: "Jazz" };
const createQueries = () => ({
  search: jest.fn(() => ({ albums: [album], artists: [{ id: "artist-1", name: "Artist" }], genres: [{ id: "genre-1", name: "Jazz" }], tracks: [track] })),
  getAlbum: jest.fn(() => ({ ...album, artistId: "artist-1", trackCount: 1, labels: [] })),
  getTrack: jest.fn(() => ({ ...track, durationSeconds: 180, albumArtistName: "Artist" })),
  getArtist: jest.fn(() => ({ id: "artist-1", name: "Artist", sortName: "Artist", artworkUri: null })),
  getGenre: jest.fn(() => ({ ...genre, albums: [], tracks: [] })),
  getLabel: jest.fn(() => ({ id: "label-1", name: "Blue Note" })),
  getGenreHeader: jest.fn(() => ({ ...genre })),
  listTracks: jest.fn(() => ({ items: [track] })),
  listAlbums: jest.fn(() => ({ items: [] })),
  listAlbumGenres: jest.fn(() => ({ items: [{ id: "genre-stable-id", name: "Jazz" }] })),
  listArtists: jest.fn(() => ({ items: [{ id: "artist-1", name: "Artist", sortName: "Artist", artworkUri: null }] })),
  listGenres: jest.fn(() => ({ items: [] })),
  countAlbums: jest.fn(() => 1),
  countArtists: jest.fn(() => 1),
  countGenres: jest.fn(() => 1),
  countTracks: jest.fn(() => 1),
  countFavourites: jest.fn(() => 3),
  listFavourites: jest.fn(() => ({ items: [
    { id: "album-1", kind: "album", label: "Blue · Artist", available: true },
    { id: "artist-1", kind: "artist", label: "Artist", available: true },
    { id: "track-1", kind: "track", label: "Blue Song · Blue", available: true, albumId: "album-1" },
  ], totalCount: 3 })),
} as unknown as ReturnType<typeof createLibraryQueries>);
let queries = createQueries();

describe("LibraryExplorer search type filter", () => {
  beforeEach(() => {
    queries = createQueries();
  });
  afterEach(() => {
    jest.useRealTimers();
    cleanup();
    jest.restoreAllMocks();
  });

  it("uses the dark palette for album browse errors and empty states", async () => {
    jest.spyOn(ReactNative, "useColorScheme").mockReturnValue("dark");
    const listAlbums = jest.fn(() => ({ items: [] }))
      .mockImplementationOnce(() => { throw new Error("Catalogue unavailable"); });
    await render(<LibraryExplorer queries={{ ...queries, listAlbums }} />);

    expect(screen.getByRole("alert")).toHaveStyle({ color: theme.dark.textPrimary });
    await fireEvent.press(screen.getByRole("button", { name: "Retry albums" }));
    expect(screen.getByText("No items in this library")).toHaveStyle({ color: theme.dark.textSecondary });
  });

  it("keeps repeated album browse failures visible until a retry succeeds", async () => {
    const listAlbums = jest.fn()
      .mockImplementationOnce(() => { throw new Error("Catalogue unavailable"); })
      .mockImplementationOnce(() => { throw new Error("Catalogue unavailable"); })
      .mockReturnValue({ items: [album] });
    await render(<LibraryExplorer queries={{ ...queries, listAlbums }} />);

    expect(screen.getByRole("alert")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Retry albums" }));
    expect(screen.getByRole("alert")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Retry albums" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByLabelText("Blue · Artist")).toBeTruthy();
    expect(listAlbums).toHaveBeenCalledTimes(3);
  });

  it("uses the dark palette for album titles in the grid", async () => {
    jest.spyOn(ReactNative, "useColorScheme").mockReturnValue("dark");
    await render(<LibraryExplorer queries={{ ...queries, listAlbums: () => ({ items: [album] }) }} />);

    expect(screen.getByText("Blue")).toHaveStyle({ color: theme.dark.textPrimary });
  });

  it("shows the categories as an editorial text strip while keeping counts accessible", async () => {
    await render(<LibraryExplorer queries={queries} />);

    for (const category of ["Albums", "Artists", "Genres", "Tracks", "Favourites"]) {
      expect(screen.getByRole("button", { name: new RegExp(`^${category} \\(`) })).toBeTruthy();
    }
    expect(screen.getByRole("button", { name: "Albums (1)" })).not.toHaveStyle({ borderRadius: 999 });
    await fireEvent.press(screen.getByRole("button", { name: "Artists (1)" }));
    expect(screen.getByRole("button", { name: "Artists (1)" })).toHaveStyle({ borderBottomWidth: 2 });
  });

  it("keeps the album sleeve compact and puts the album identity before the track list", async () => {
    const renderArtwork = ({ title, size }: { title: string; artworkUri: string | null; size?: number }) =>
      <View accessibilityRole="image" accessibilityLabel={`${title} artwork`} style={{ width: size, height: size }} />;
    await render(<LibraryExplorer queries={{
      ...queries,
      listAlbums: () => ({ items: [album] }),
      getAlbum: () => ({ ...album, artistId: "artist-1", trackCount: 1, labels: [{ id: "label-1", name: "Blue Note" }] }),
    }} renderArtwork={renderArtwork} onPlayAlbum={jest.fn()} />);

    await fireEvent.press(screen.getByLabelText("Blue · Artist"));
    expect(screen.getByText("Record label · Blue Note")).toBeTruthy();

    const artwork = screen.getByLabelText("Blue artwork");
    expect(artwork.props.style.width).toBeLessThanOrEqual(260);
    expect(artwork.props.style.width).toBeGreaterThanOrEqual(216);
    expect(screen.queryByText("Album detail")).toBeNull();
    expect(screen.getByRole("header", { name: "Blue" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play album Blue" })).toBeTruthy();
  });

  it("keeps the album title and accessible Play action above a scrollable track list", async () => {
    const onPlayAlbum = jest.fn();
    (queries.listTracks as jest.Mock).mockReturnValue({ items: [track] });
    await render(<LibraryExplorer queries={queries} initialAlbumId="album-1" onPlayAlbum={onPlayAlbum} />);
    expect(screen.getByRole("header", { name: "Blue" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Play album Blue" }));
    expect(onPlayAlbum).toHaveBeenCalledWith("album-1");
    expect(screen.getByRole("button", { name: "Back to library" })).toBeTruthy();
    expect(screen.getByText("1. Blue Song")).toBeTruthy();
  });

  it("opens a label detail with albums filtered to that label, hides library chrome, and queues all albums", async () => {
    const labelledAlbum = { ...album, id: "label-album", labels: [{ id: "label-1", name: "Blue Note" }] };
    const onPlayLabel = jest.fn();
    const labelQueries = {
      ...queries,
      getLabel: jest.fn(() => ({ id: "label-1", name: "Blue Note", albumCount: 2, artworkUri: null, artworkUris: [] })),
      listAlbums: jest.fn(() => ({ items: [labelledAlbum] })),
    };
    await render(<LibraryExplorer queries={labelQueries} initialLabelId="label-1" onPlayLabel={onPlayLabel} />);

    expect(screen.getByRole("header", { name: "Blue Note" })).toBeTruthy();
    expect(screen.getByText("2 albums")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Filter albums by artist" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Albums \(/ })).toBeNull();
    expect(labelQueries.getLabel).toHaveBeenCalledWith("label-1");
    expect(labelQueries.listAlbums).toHaveBeenCalledWith(0, 50, { labelId: "label-1" });
    expect(screen.getByLabelText("Blue · Artist")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Play all albums from Blue Note" }));
    expect(onPlayLabel).toHaveBeenCalledWith("label-1");

    await fireEvent.press(screen.getByLabelText("Blue · Artist"));
    expect(screen.getByRole("header", { name: "Blue" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Back to library" }));
    expect(screen.getByRole("header", { name: "Blue Note" })).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Back to library" }));
    expect(screen.getByRole("button", { name: "Albums (1)" })).toBeTruthy();
  });

  it("uses a compact editorial album header and a primary play pill", async () => {
    jest.spyOn(ReactNative, "useColorScheme").mockReturnValue("dark");
    await render(<LibraryExplorer queries={queries} initialAlbumId="album-1" onPlayAlbum={jest.fn()}
      renderArtwork={() => <View testID="detail-artwork" />} />);

    expect(screen.getByRole("header", { name: "Blue" })).toHaveStyle({ color: theme.dark.textPrimary });
    expect(screen.getByText("Artist · 1 tracks")).toHaveStyle({ color: theme.dark.textSecondary });
    expect(screen.getByRole("button", { name: "Play album Blue" })).toHaveStyle({ backgroundColor: theme.dark.accent });
  });

  it("places album artwork and controls in the scrollable album list header", async () => {
    await render(<LibraryExplorer queries={queries} initialAlbumId="album-1"
      onPlayAlbum={jest.fn()} renderArtwork={() => <View testID="detail-artwork" />} />);
    expect(screen.getByTestId("detail-artwork")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play album Blue" })).toBeTruthy();
  });

  it("offers album sort orders and resets paging when the order changes", async () => {
    (queries.listAlbums as jest.Mock).mockReturnValue({ items: [album] });
    await render(<LibraryExplorer queries={queries} />);
    const scrollToOffset = jest.spyOn(FlatList.prototype, "scrollToOffset").mockImplementation(() => {});
    const list = screen.getByTestId("album-library-list");
    await fireEvent.scroll(list, { nativeEvent: { contentOffset: { x: 0, y: 720 } } });
    await fireEvent.press(screen.getByLabelText("Sort by artist"));
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });
    expect(queries.listAlbums).toHaveBeenLastCalledWith(0, 50, { entity: "albums", offset: 0, sort: "artist" });
    expect(screen.getByLabelText("Sort by artist").props.accessibilityState).toEqual({ selected: true });
    await fireEvent.press(screen.getByRole("button", { name: "List view" }));
    await fireEvent.press(screen.getByLabelText("Blue · Artist"));
    await fireEvent.press(screen.getByRole("button", { name: "Back to library" }));
    expect(screen.getByLabelText("Sort by artist").props.accessibilityState).toEqual({ selected: true });
  });

  it("filters only cached album browsing by album artist, resets scroll and page, and retains the filter through album detail", async () => {
    const albums = Array.from({ length: 51 }, (_, index) => ({ ...album, id: `owned-${index}`, title: `Owned ${index}` }));
    (queries.listAlbums as jest.Mock).mockImplementation((offset = 0, limit = 50, filters = {}) =>
      "artistId" in filters ? { items: albums.slice(offset, offset + limit) } : { items: albums.slice(offset, offset + limit) });
    (queries as unknown as { listAlbumArtists: jest.Mock }).listAlbumArtists = jest.fn(() => ({
      items: [{ id: "artist-stable-id", name: "Album owner", sortName: "Album owner", artworkUri: null }],
    }));
    await render(<LibraryExplorer queries={queries} />);
    const scrollToOffset = jest.spyOn(FlatList.prototype, "scrollToOffset").mockImplementation(() => {});

    await fireEvent.press(screen.getByRole("button", { name: "Filter albums by artist" }));
    await fireEvent.press(screen.getByRole("button", { name: "Album owner" }));
    expect(queries.listAlbums).toHaveBeenLastCalledWith(0, 50, expect.objectContaining({ artistId: "artist-stable-id", sort: "title" }));
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });
    expect(screen.getByText("Album artist: Album owner")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Next page"));
    expect(queries.listAlbums).toHaveBeenLastCalledWith(50, 50, expect.objectContaining({ artistId: "artist-stable-id" }));
    await fireEvent.press(screen.getByLabelText("Owned 50 · Artist"));
    await fireEvent.press(screen.getByRole("button", { name: "Back to library" }));
    expect(screen.getByText("Album artist: Album owner")).toBeTruthy();
    expect(queries.listAlbums).toHaveBeenLastCalledWith(50, 50, expect.objectContaining({ artistId: "artist-stable-id" }));

    await fireEvent.press(screen.getByRole("button", { name: "Clear album artist filter" }));
    expect(queries.listAlbums).toHaveBeenLastCalledWith(0, 50, expect.objectContaining({ sort: "title" }));
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });
  });

  it("distinguishes no cached albums for the selected artist and allows clearing the filter", async () => {
    (queries.listAlbums as jest.Mock).mockReturnValue({ items: [] });
    (queries as unknown as { listAlbumArtists: jest.Mock }).listAlbumArtists = jest.fn(() => ({
      items: [{ id: "artist-stable-id", name: "Album owner", sortName: "Album owner", artworkUri: null }],
    }));
    await render(<LibraryExplorer queries={queries} />);
    await fireEvent.press(screen.getByRole("button", { name: "Filter albums by artist" }));
    await fireEvent.press(screen.getByRole("button", { name: "Album owner" }));
    expect(screen.getByText("No albums match these filters")).toBeTruthy();
    expect(screen.queryByText("No items in this library")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Clear album artist filter" }));
    expect(screen.getByText("No items in this library")).toBeTruthy();
  });

  it("composes genre and artist filters, and clears genre independently", async () => {
    (queries.listAlbums as jest.Mock).mockReturnValue({ items: [album] });
    (queries as unknown as { listAlbumArtists: jest.Mock }).listAlbumArtists = jest.fn(() => ({
      items: [{ id: "artist-stable-id", name: "Album owner", sortName: "Album owner", artworkUri: null }],
    }));
    await render(<LibraryExplorer queries={queries} />);
    await fireEvent.press(screen.getByRole("button", { name: "Filter albums by artist" }));
    await fireEvent.press(screen.getByRole("button", { name: "Album owner" }));
    await fireEvent.press(screen.getByRole("button", { name: "Filter albums by genre" }));
    await fireEvent.press(screen.getByRole("button", { name: "Jazz" }));
    expect(queries.listAlbums).toHaveBeenLastCalledWith(0, 50, expect.objectContaining({ artistId: "artist-stable-id", genreId: "genre-stable-id" }));
    await fireEvent.press(screen.getByLabelText("Blue · Artist"));
    await fireEvent.press(screen.getByRole("button", { name: "Back to library" }));
    expect(queries.listAlbums).toHaveBeenLastCalledWith(0, 50, expect.objectContaining({ artistId: "artist-stable-id", genreId: "genre-stable-id" }));
    expect(screen.getByText("Album genre: Jazz")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Clear album genre filter" }));
    expect(queries.listAlbums).toHaveBeenLastCalledWith(0, 50, expect.objectContaining({ artistId: "artist-stable-id" }));
    expect(screen.getByText("Album artist: Album owner")).toBeTruthy();
  });

  it("shows later cached genres in the album list header and selects one", async () => {
    (queries.listAlbumGenres as jest.Mock).mockImplementation((offset = 0, limit = 50) => ({
      items: Array.from({ length: offset === 0 ? limit : 1 }, (_, index) => {
        const number = offset + index;
        return { id: `genre-${number}`, name: `Genre ${number}` };
      }),
    }));
    (queries.listAlbums as jest.Mock).mockReturnValue({ items: [album] });
    await render(<LibraryExplorer queries={queries} />);
    await fireEvent.press(screen.getByRole("button", { name: "Filter albums by genre" }));
    expect(screen.getByLabelText("Album genre choices").props.style).toBeUndefined();
    await fireEvent.press(screen.getByLabelText("Next album genre choices"));
    expect(screen.getByRole("button", { name: "Genre 50" })).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Previous album genre choices"));
    expect(screen.getByRole("button", { name: "Genre 0" })).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Next album genre choices"));
    await fireEvent.press(screen.getByRole("button", { name: "Genre 50" }));
    expect(queries.listAlbums).toHaveBeenLastCalledWith(0, 50, expect.objectContaining({ genreId: "genre-50" }));
    expect(screen.getByText("Album genre: Genre 50")).toBeTruthy();
  });

  it("keeps ordinary album filters and their complete paging controls inside the album list scroll surface", async () => {
    (queries as unknown as { listAlbumArtists: jest.Mock }).listAlbumArtists = jest.fn((offset = 0, limit = 50) => ({
      items: Array.from({ length: limit }, (_, index) => ({ id: `artist-${offset + index}`, name: `Artist ${offset + index}`, sortName: `Artist ${offset + index}`, artworkUri: null })),
    }));
    (queries.listAlbumGenres as jest.Mock).mockImplementation((offset = 0, limit = 50) => ({
      items: Array.from({ length: limit }, (_, index) => ({ id: `genre-${offset + index}`, name: `Genre ${offset + index}` })),
    }));
    (queries.listAlbums as jest.Mock).mockImplementation((offset = 0, limit = 50) => ({
      items: Array.from({ length: limit }, (_, index) => ({ ...album, id: `album-${offset + index}` })),
    }));
    await render(<LibraryExplorer queries={queries} />);
    await fireEvent.press(screen.getByLabelText("Filter albums by artist"));
    await fireEvent.press(screen.getByLabelText("Filter albums by genre"));
    await fireEvent.press(screen.getByLabelText("Next album artist choices"));
    await fireEvent.press(screen.getByLabelText("Next album genre choices"));
    expect(screen.getByLabelText("Album artist choices").props.style).toBeUndefined();
    expect(screen.getByLabelText("Album genre choices").props.style).toBeUndefined();
    const headerLabels = [
      "Filter albums by artist", "Filter albums by genre", "Next album artist choices",
      "Next album genre choices", "Next page", "Artist 50", "Genre 50",
      "Previous album artist choices", "Previous album genre choices",
    ];
    for (const label of ["Filter albums by artist", "Filter albums by genre", "Next album artist choices", "Next album genre choices", "Next page"]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    for (const label of headerLabels.slice(5)) expect(screen.getByLabelText(label)).toBeTruthy();
    (queries as unknown as { listAlbumArtists: jest.Mock }).listAlbumArtists = jest.fn(() => ({
      items: [{ id: "artist-1", name: "Artist", sortName: "Artist", artworkUri: null }],
    }));
  });

  it("reports empty genre choices and retries failed genre-choice loading", async () => {
    (queries.listAlbumGenres as jest.Mock)
      .mockReturnValueOnce({ items: [] })
      .mockImplementationOnce(() => { throw new Error("offline"); })
      .mockReturnValue({ items: [{ id: "genre-stable-id", name: "Jazz" }] });
    await render(<LibraryExplorer queries={queries} />);
    await fireEvent.press(screen.getByRole("button", { name: "Filter albums by genre" }));
    expect(screen.getByText("No cached album genres")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Filter albums by genre" }));
    await fireEvent.press(screen.getByRole("button", { name: "Filter albums by genre" }));
    expect(screen.getByText("Couldn’t load album genres. Please try again.")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Retry album genres"));
    expect(screen.getByRole("button", { name: "Jazz" })).toBeTruthy();
  });

  it("opens track detail from search and navigates to its parent album without playing", async () => {
    const onPlayTrack = jest.fn();
    await render(<LibraryExplorer queries={queries} onPlayTrack={onPlayTrack} />);
    await fireEvent.changeText(screen.getByLabelText("Search library"), "blue");
    const searchCalls = (queries.search as jest.Mock).mock.calls.length;
    expect(screen.getByLabelText("Artist")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: /^Tracks/ }));
    expect(screen.getByLabelText("Blue Song · Blue")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tracks" }).props.accessibilityState).toEqual({ selected: true });
    expect((queries.search as jest.Mock).mock.calls).toHaveLength(searchCalls);
    await fireEvent.press(screen.getByRole("button", { name: "All" }));
    expect(screen.getByLabelText("Artist")).toBeTruthy();

    await fireEvent.press(await screen.findByLabelText("Blue Song · Blue"));
    expect(onPlayTrack).not.toHaveBeenCalled();
    expect(screen.getByText("Blue Song")).toBeTruthy();
    expect(screen.getByText("Track 1")).toBeTruthy();
    expect(screen.getByText("Duration 3:00")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Album · Blue" }));
    expect(screen.getByText("Tracks (1)")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Back to track" }));
    expect(screen.getByText("Blue Song")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Back to search results" }));
    expect(screen.getByLabelText("Blue Song · Blue")).toBeTruthy();
    expect((queries.search as jest.Mock).mock.calls.length).toBeGreaterThanOrEqual(searchCalls);
    expect(screen.getByLabelText("Search library").props.value).toBe("blue");
  });

  it("opens track detail from the Tracks shortcut and returns to the track list", async () => {
    await render(<LibraryExplorer queries={queries} />);
    await fireEvent.press(screen.getByRole("button", { name: /^Tracks/ }));
    await fireEvent.press(await screen.findByLabelText("Blue Song · Blue"));
    expect(screen.getByText("Blue Song")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Back to library" }));
    expect(screen.getByLabelText("Blue Song · Blue")).toBeTruthy();
  });

  it("toggles a track favourite by stable track id and shows it in Favourites", async () => {
    const saved = new Set<string>();
    const favouriteActions = {
      isFavourite: (id: string) => saved.has(id),
      setFavourite: (id: string, value: boolean) => value ? saved.add(id) : saved.delete(id),
    };
    const localQueries = {
      ...queries,
      countFavourites: () => saved.has("track-1") ? 1 : 0,
      listFavourites: () => ({
        items: saved.has("track-1")
          ? [{ id: "track-1", kind: "track" as const, label: "Blue Song · Blue", available: true, albumId: "album-1" }]
          : [],
        totalCount: saved.has("track-1") ? 1 : 0,
      }),
    } as unknown as ReturnType<typeof createLibraryQueries>;
    const view = await render(<LibraryExplorer queries={localQueries} favourites={favouriteActions} />);
    await fireEvent.press(screen.getByRole("button", { name: /^Tracks/ }));
    await fireEvent.press(screen.getByLabelText("Blue Song · Blue"));
    expect(screen.getByRole("button", { name: "Add to favourites" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Add to favourites" }));
    expect(saved.has("track-1")).toBe(true);
    expect(screen.getByRole("button", { name: "Remove from favourites" }).props.accessibilityState).toEqual({ selected: true });
    await view.unmount();
    await render(<LibraryExplorer queries={localQueries} favourites={favouriteActions} />);
    await fireEvent.press(screen.getByRole("button", { name: /^Tracks/ }));
    await fireEvent.press(screen.getByLabelText("Blue Song · Blue"));
    expect(screen.getByRole("button", { name: "Remove from favourites" }).props.accessibilityState).toEqual({ selected: true });
    await fireEvent.press(screen.getByRole("button", { name: "Back to library" }));
    await fireEvent.press(screen.getByRole("button", { name: /^Favourites/ }));
    expect(screen.getByLabelText("Blue Song · Blue")).toBeTruthy();
  });

  it("keeps track favourite state truthful when the mutation fails", async () => {
    const favouriteActions = { isFavourite: () => false, setFavourite: () => { throw new Error("write failed"); } };
    await render(<LibraryExplorer queries={queries} favourites={favouriteActions} />);
    await fireEvent.press(screen.getByRole("button", { name: /^Tracks/ }));
    await fireEvent.press(screen.getByLabelText("Blue Song · Blue"));
    await fireEvent.press(screen.getByRole("button", { name: "Add to favourites" }));
    expect(screen.getByRole("button", { name: "Add to favourites" }).props.accessibilityState).toEqual({ selected: false });
    expect(screen.getByRole("alert").props.children).toBe("Couldn’t update favourite. Please try again.");
  });

  it("hides track detail while loading without looking it up, then restores it", async () => {
    const view = await render(<LibraryExplorer queries={queries} />);
    await fireEvent.changeText(screen.getByLabelText("Search library"), "Blue");
    expect(screen.getByLabelText("Search library").props.value).toBe("Blue");
    await fireEvent.press(screen.getByRole("button", { name: "Tracks" }));
    expect(screen.getByLabelText("Search library").props.value).toBe("Blue");
    await fireEvent.press(screen.getByLabelText("Blue Song · Blue"));
    expect(screen.getByText("Blue Song")).toBeTruthy();
    const lookups = (queries.getTrack as jest.Mock).mock.calls.length;

    await view.rerender(<LibraryExplorer queries={queries} loading />);
    expect(screen.getByLabelText("Loading library")).toBeTruthy();
    expect(screen.queryByText("Blue Song")).toBeNull();
    expect(screen.queryByRole("button", { name: "Album · Blue" })).toBeNull();
    expect(queries.getTrack).toHaveBeenCalledTimes(lookups);

    await view.rerender(<LibraryExplorer queries={queries} />);
    expect(screen.getByText("Blue Song")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Back to search results" })).toBeTruthy();
    expect(queries.getTrack).toHaveBeenCalledTimes(lookups + 1);
  });

  it("reports missing tracks and retries cached lookup errors", async () => {
    (queries.getTrack as jest.Mock)
      .mockReturnValueOnce(undefined)
      .mockImplementationOnce(() => { throw new Error("offline"); })
      .mockReturnValueOnce({ ...track, durationSeconds: 180, albumArtistName: "Artist" });
    const view = await render(<LibraryExplorer queries={queries} />);
    await fireEvent.press(screen.getByRole("button", { name: /^Tracks/ }));
    await fireEvent.press(screen.getByLabelText("Blue Song · Blue"));
    expect(screen.getByText("This track is no longer available in the local library")).toBeTruthy();
    await view.unmount();

    const retryView = await render(<LibraryExplorer queries={queries} />);
    await fireEvent.changeText(screen.getByLabelText("Search library"), "Blue");
    await fireEvent.press(screen.getByRole("button", { name: /^Tracks/ }));
    await fireEvent.press(screen.getByLabelText("Blue Song · Blue"));
    expect(screen.getByText("Couldn’t load this track. Please try again.")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Retry track"));
    expect(screen.getByText("Blue Song")).toBeTruthy();
    await retryView.unmount();
  });

  it("keeps the query and reports an empty selected group", async () => {
    (queries.search as jest.Mock).mockReturnValueOnce({ albums: [], artists: [{ id: "artist-1", name: "Artist" }], genres: [], tracks: [] });
    await render(<LibraryExplorer queries={queries} />);
    const input = screen.getByLabelText("Search library");
    await fireEvent.changeText(input, "blue");
    await fireEvent.press(screen.getByRole("button", { name: "Tracks" }));
    expect(screen.getByText("No tracks found")).toBeTruthy();
    expect(screen.getByLabelText("Search library").props.value).toBe("blue");
  });

  it("opens artist details with independent album-artist and credited-track pages, then restores its origin", async () => {
    (queries.getTrack as jest.Mock).mockReturnValue({ ...track, durationSeconds: 180, albumArtistName: "Artist" });
    const albums = Array.from({ length: 51 }, (_, index) => ({ ...album, id: `artist-album-${index}`, title: `Artist album ${index}` }));
    const tracks = Array.from({ length: 51 }, (_, index) => ({ ...track, id: `artist-track-${index}`, title: `Artist track ${index}` }));
    (queries.listAlbums as jest.Mock).mockImplementation((offset = 0, limit = 50, filters = {}) =>
      "artistId" in filters ? { items: albums.slice(offset, offset + limit) } : { items: [] });
    (queries.listTracks as jest.Mock).mockImplementation((offset = 0, limit = 50, filters = {}) =>
      "artistId" in filters ? { items: tracks.slice(offset, offset + limit) } : { items: [track] });
    await render(<LibraryExplorer queries={queries} />);

    await fireEvent.press(screen.getByRole("button", { name: "Artists (1)" }));
    await fireEvent.press(screen.getByLabelText("Artist"));
    expect(queries.getArtist).toHaveBeenLastCalledWith("artist-1");
    expect(screen.getByText("Artist")).toBeTruthy();
    expect(screen.getByLabelText("Artist album 0 · Artist")).toBeTruthy();
    const list = screen.getByTestId("artist-detail-list");
    expect(list.props.data).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: "Artist track 0 · Blue" }),
    ]));

    await fireEvent.press(screen.getByRole("button", { name: "Next album page" }));
    expect(screen.getByLabelText("Artist album 50 · Artist")).toBeTruthy();
    expect(screen.getByTestId("artist-detail-list").props.data).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: "Artist track 0 · Blue" }),
    ]));
    await fireEvent.press(screen.getByRole("button", { name: "Next track page" }));
    expect(screen.getByLabelText("Artist track 50 · Blue")).toBeTruthy();
    expect(screen.getByLabelText("Artist album 50 · Artist")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Artist track 50 · Blue"));
    expect(screen.getByText("Blue Song")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Back to artist" }));
    expect(screen.getByLabelText("Artist album 50 · Artist")).toBeTruthy();
    expect(screen.getByLabelText("Artist track 50 · Blue")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Back to library" }));
    expect(screen.getByRole("button", { name: "Artists (1)" })).toBeTruthy();
  });

  it("opens an artist from search and returns to the same search results", async () => {
    await render(<LibraryExplorer queries={queries} />);
    await fireEvent.changeText(screen.getByLabelText("Search library"), "artist");
    await fireEvent.press(screen.getByLabelText("Artist"));
    expect(screen.getByText("Albums")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Back to search results" }));
    expect(screen.getByLabelText("Artist")).toBeTruthy();
    expect(screen.getByLabelText("Search library").props.value).toBe("artist");
  });

  it("reports missing artists and retries artist query failures", async () => {
    (queries.listAlbums as jest.Mock).mockReturnValue({ items: [] });
    (queries.listTracks as jest.Mock).mockReturnValue({ items: [] });
    (queries.getArtist as jest.Mock).mockReturnValueOnce(undefined);
    const missing = await render(<LibraryExplorer queries={queries} />);
    await fireEvent.press(screen.getByRole("button", { name: "Artists (1)" }));
    await fireEvent.press(screen.getByLabelText("Artist"));
    expect(screen.getByText("This artist is no longer available in the local library")).toBeTruthy();
    expect(screen.queryByText("No items in this library")).toBeNull();
    await missing.unmount();

    (queries.getArtist as jest.Mock).mockImplementationOnce(() => { throw new Error("temporary query failure"); });
    await render(<LibraryExplorer queries={queries} />);
    await fireEvent.press(screen.getByRole("button", { name: "Artists (1)" }));
    await fireEvent.press(screen.getByLabelText("Artist"));
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn’t load this artist. Please try again.");
    expect(screen.queryByText("No items in this library")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Retry artist"));
    expect(screen.getByText("No albums by this artist")).toBeTruthy();
    expect(screen.getByText("No credited tracks for this artist")).toBeTruthy();
  });

  it("browses genre albums and tracks with independent pages and restores genre then search", async () => {
    const albums = Array.from({ length: 51 }, (_, index) => ({ ...album, id: `genre-album-${index}`, title: `Genre album ${index}` }));
    const tracks = Array.from({ length: 51 }, (_, index) => ({ ...track, id: `genre-track-${index}`, title: `Genre track ${index}` }));
    (queries.listAlbums as jest.Mock).mockImplementation((offset = 0, limit = 50, filters = {}) =>
      "genreId" in filters ? { items: albums.slice(offset, offset + limit) } : { items: [] });
    (queries.listTracks as jest.Mock).mockImplementation((offset = 0, limit = 50, filters = {}) =>
      "genreId" in filters ? { items: tracks.slice(offset, offset + limit) } : { items: [track] });
    (queries.getGenre as jest.Mock).mockReturnValue({ ...genre, albums: [], tracks: [] });
    await render(<LibraryExplorer queries={queries} />);

    await fireEvent.changeText(screen.getByLabelText("Search library"), "jazz");
    await fireEvent.press(screen.getByLabelText("Jazz"));
    expect(queries.listTracks).toHaveBeenLastCalledWith(0, 50, { genreId: "genre-1" });
    expect((queries.listTracks as jest.Mock).mock.results.at(-1)?.value.items).toHaveLength(50);
    expect(screen.getByText("Jazz")).toBeTruthy();
    expect(screen.getByLabelText("Genre album 0 · Artist")).toBeTruthy();
    const genreList = screen.getByTestId("genre-library-list");
    await fireEvent.scroll(genreList, { nativeEvent: { contentOffset: { x: 0, y: 12000 } } });
    expect(genreList.props.data.some((row: { label: string }) => row.label === "Genre track 0 · Blue")).toBe(true);

    await fireEvent.press(screen.getByRole("button", { name: "Next album page" }));
    expect(screen.getByLabelText("Genre album 50 · Artist")).toBeTruthy();
    expect(screen.getByLabelText("Genre track 0 · Blue")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Next track page" }));
    expect(screen.getByLabelText("Genre track 50 · Blue")).toBeTruthy();
    expect(screen.getByLabelText("Genre album 50 · Artist")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Genre track 50 · Blue"));
    expect(screen.getByText("Blue Song")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Back to genre" }));
    expect(screen.getByLabelText("Genre album 50 · Artist")).toBeTruthy();
    expect(screen.getByLabelText("Genre track 50 · Blue")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Genre album 50 · Artist"));
    await fireEvent.press(screen.getByRole("button", { name: "Back to genre" }));
    expect(screen.getByLabelText("Genre album 50 · Artist")).toBeTruthy();
    expect(screen.getByLabelText("Genre track 50 · Blue")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Back to search results" }));
    expect(screen.getByLabelText("Jazz")).toBeTruthy();
  });

  it("hides loaded genre content and pagination while loading, then restores the loaded pages", async () => {
    const albums = Array.from({ length: 51 }, (_, index) => ({ ...album, id: `genre-album-${index}`, title: `Genre album ${index}` }));
    const tracks = Array.from({ length: 51 }, (_, index) => ({ ...track, id: `genre-track-${index}`, title: `Genre track ${index}` }));
    (queries.listAlbums as jest.Mock).mockImplementation((offset = 0, limit = 50, filters = {}) =>
      "genreId" in filters ? { items: albums.slice(offset, offset + limit) } : { items: [] });
    (queries.listTracks as jest.Mock).mockImplementation((offset = 0, limit = 50, filters = {}) =>
      "genreId" in filters ? { items: tracks.slice(offset, offset + limit) } : { items: [track] });
    (queries.getGenre as jest.Mock).mockReturnValue({ ...genre, albums: [], tracks: [] });
    const view = await render(<LibraryExplorer queries={queries} initialGenreId="genre-1" />);

    await fireEvent.press(screen.getByRole("button", { name: "Next album page" }));
    await fireEvent.press(screen.getByRole("button", { name: "Next track page" }));
    expect(screen.getByLabelText("Genre album 50 · Artist")).toBeTruthy();
    expect(screen.getByLabelText("Genre track 50 · Blue")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Previous album page" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Previous track page" })).toBeTruthy();

    await view.rerender(<LibraryExplorer queries={queries} initialGenreId="genre-1" loading />);
    expect(screen.getByLabelText("Loading library")).toBeTruthy();
    expect(screen.queryByLabelText("Genre album 50 · Artist")).toBeNull();
    expect(screen.queryByRole("button", { name: "Previous album page" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Next album page" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Previous track page" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Next track page" })).toBeNull();

    await view.rerender(<LibraryExplorer queries={queries} initialGenreId="genre-1" />);
    expect(screen.getByLabelText("Genre album 50 · Artist")).toBeTruthy();
    expect(screen.getByLabelText("Genre track 50 · Blue")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Previous album page" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Previous track page" })).toBeTruthy();
  });

  it("reports genre load failures and retries against the cached queries", async () => {
    (queries.getGenreHeader as jest.Mock)
      .mockImplementationOnce(() => { throw new Error("offline"); })
      .mockReturnValue({ ...genre });
    await render(<LibraryExplorer queries={queries} initialGenreId="genre-1" />);

    expect(screen.getByText("Couldn’t load this genre. Please try again.")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Retry genre"));
    expect(screen.getByText("Jazz")).toBeTruthy();
  });

  it("restores ordinary browse scroll after cached album detail and resets detail scroll", async () => {
    jest.useFakeTimers();
    (queries.listAlbums as jest.Mock).mockReturnValue({
      items: Array.from({ length: 50 }, (_, index) => ({ ...album, id: `album-${index}` })),
    });
    await render(<LibraryExplorer queries={queries} />);
    const scrollToOffset = jest.fn();
    jest.spyOn(FlatList.prototype, "scrollToOffset").mockImplementation(scrollToOffset);
    const attachScrollSpy = () => screen.getByTestId(
      screen.queryByTestId("album-detail-list") ? "album-detail-list" : "album-library-list",
    );

    let list = attachScrollSpy();
    await fireEvent.scroll(list, { nativeEvent: { contentOffset: { x: 0, y: 840 } } });
    await fireEvent.press(screen.getAllByLabelText("Blue · Artist")[0]!);
    list = attachScrollSpy();
    await act(async () => list.props.onContentSizeChange?.(320, 900));
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });
    await fireEvent.scroll(list, { nativeEvent: { contentOffset: { x: 0, y: 500 } } });

    await fireEvent.press(screen.getByRole("button", { name: "Back to library" }));
    list = attachScrollSpy();
    await act(async () => list.props.onContentSizeChange?.(320, 3200));
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 840, animated: false });

    await fireEvent.scroll(list, { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
    await fireEvent.press(screen.getAllByLabelText("Blue · Artist")[0]!);
    list = attachScrollSpy();
    await act(async () => list.props.onContentSizeChange?.(320, 900));
    await fireEvent.press(screen.getByRole("button", { name: "Back to library" }));
    list = attachScrollSpy();
    await act(async () => list.props.onContentSizeChange?.(320, 3200));
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });
    jest.useRealTimers();
  });

  it("defaults to square artwork-led album grid and exposes an accessible list toggle", async () => {
    jest.spyOn(ReactNative, "useWindowDimensions").mockReturnValue({ width: 320, height: 640, scale: 1, fontScale: 1 });
    (queries.listAlbums as jest.Mock).mockReturnValue({
      items: [album, { ...album, id: "album-2", title: "Second" }],
    });
    const renderArtwork = ({ title, size }: { title: string; artworkUri: string | null; size?: number }) =>
      <View accessibilityRole="image" accessibilityLabel={`${title} artwork`} testID={`art-${title}`} style={{ width: size, height: size }} />;
    await render(<LibraryExplorer queries={queries} renderArtwork={renderArtwork} />);

    expect(screen.getByRole("button", { name: "Grid view" }).props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByRole("button", { name: "List view" })).toBeTruthy();
    const gridArtwork = screen.getByLabelText("Blue artwork");
    expect(gridArtwork.props.style.width).toBeGreaterThan(56);
    expect(gridArtwork.props.style.width).toBe(gridArtwork.props.style.height);
    await fireEvent.press(screen.getByRole("button", { name: "List view" }));
    expect(screen.getByRole("button", { name: "List view" }).props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByLabelText("Blue artwork")).toHaveStyle({ width: 56, height: 56 });
  });

  it("keeps a two-column album grid with square artwork at compact and wide widths", async () => {
    let width = 390;
    ReactNative.Dimensions.set({ window: { width, height: 800, scale: 1, fontScale: 1 } });
    const albums = Array.from({ length: 6 }, (_, index) => ({ ...album, id: `album-${index}`, title: `Album ${index}` }));
    (queries.listAlbums as jest.Mock).mockReturnValue({ items: albums });
    const renderArtwork = ({ title, size }: { title: string; artworkUri: string | null; size?: number }) =>
      <View accessibilityRole="image" accessibilityLabel={`${title} artwork`} testID={`art-${title}`} style={{ width: size, height: size }} />;
    await render(<LibraryExplorer queries={queries} renderArtwork={renderArtwork} />);
    let list = screen.getByTestId("album-library-list");

    const compactRows = list.props.data.filter((row: { albums?: unknown[] }) => row.albums);
    expect(compactRows.map((row: { albums: unknown[] }) => row.albums.length)).toEqual([2, 2, 2]);
    expect(new Set(compactRows.map((row: { key: string }) => row.key)).size).toBe(3);
    expect(screen.getByLabelText("Album 0 artwork").props.style).toEqual({ width: 168, height: 168 });

    width = 768;
    await act(async () => ReactNative.Dimensions.set({ window: { width, height: 800, scale: 1, fontScale: 1 } }));
    list = screen.getByTestId("album-library-list");
    const wideRows = list.props.data.filter((row: { albums?: unknown[] }) => row.albums);
    expect(wideRows.map((row: { albums: unknown[] }) => row.albums.length)).toEqual([2, 2, 2]);
    expect(new Set(wideRows.map((row: { key: string }) => row.key)).size).toBe(3);
    expect(wideRows[0].key).toBe("album-grid:album-0");
    expect(screen.getByLabelText("Album 0 artwork").props.style).toEqual({ width: 357, height: 357 });
  });

  it("keeps the paged cached albums and restores the current layout's browse offset after detail", async () => {
    jest.useFakeTimers();
    const albums = Array.from({ length: 51 }, (_, index) => ({ ...album, id: `album-${index}`, title: `Album ${index}` }));
    (queries.listAlbums as jest.Mock).mockImplementation((offset = 0, limit = 50) => ({ items: albums.slice(offset, offset + limit) }));
    await render(<LibraryExplorer queries={queries} />);
    const scrollToOffset = jest.fn();
    jest.spyOn(FlatList.prototype, "scrollToOffset").mockImplementation(scrollToOffset);
    const attachScrollSpy = () => {
      return screen.getByTestId("album-library-list");
    };

    let list = attachScrollSpy();
    expect(screen.getByLabelText("Album 0 · Artist")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByLabelText("Album 50 · Artist")).toBeTruthy();
    expect(screen.queryByLabelText("Album 0 · Artist")).toBeNull();
    list = attachScrollSpy();
    await fireEvent.scroll(list, { nativeEvent: { contentOffset: { x: 0, y: 720 } } });
    await fireEvent.press(screen.getByLabelText("Album 50 · Artist"));
    await fireEvent.press(screen.getByRole("button", { name: "Back to library" }));
    list = attachScrollSpy();
    await act(async () => list.props.onContentSizeChange?.(320, 900));
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 720, animated: false });
    expect(screen.getByLabelText("Album 50 · Artist")).toBeTruthy();
    expect(queries.listAlbums).toHaveBeenLastCalledWith(50, 50, { entity: "albums", offset: 50, sort: "title" });
    await act(async () => jest.runOnlyPendingTimers());
    jest.useRealTimers();
  });

  it("resets the saved pixel offset when switching between grid and list layouts", async () => {
    jest.useFakeTimers();
    (queries.listAlbums as jest.Mock).mockReturnValue({ items: [album] });
    await render(<LibraryExplorer queries={queries} />);
    const scrollToOffset = jest.fn();
    jest.spyOn(ReactNative.FlatList.prototype, "scrollToOffset").mockImplementation(scrollToOffset);
    const currentList = screen.getByTestId("album-library-list");
    if (currentList.props.ref && typeof currentList.props.ref === "object") currentList.props.ref.current = { scrollToOffset };
    await fireEvent.scroll(currentList, { nativeEvent: { contentOffset: { x: 0, y: 720 } } });
    await fireEvent.press(screen.getByRole("button", { name: "List view" }));
    await act(async () => screen.getByTestId("album-library-list").props.onContentSizeChange?.(320, 900));
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });
    await fireEvent.press(screen.getByLabelText("Blue · Artist"));
    await fireEvent.press(screen.getByRole("button", { name: "Back to library" }));
    expect(screen.getByLabelText("Blue · Artist")).toBeTruthy();
    await act(async () => screen.getByTestId("album-library-list").props.onContentSizeChange?.(320, 900));
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });
    await act(async () => jest.runOnlyPendingTimers());
    jest.useRealTimers();
  });

  it("shows cached favourites and removes an active favourite from the visible list", async () => {
    const active = new Set(["album-1", "artist-1", "track-1"]);
    (queries.countFavourites as jest.Mock).mockImplementation(() => active.size);
    const favouriteActions = {
      isFavourite: (id: string) => active.has(id),
      setFavourite: (id: string, value: boolean) => value ? active.add(id) : active.delete(id),
    };
    (queries.listFavourites as jest.Mock).mockImplementation(() => ({
      items: [
        ...(active.has("album-1") ? [{ id: "album-1", kind: "album", label: "Blue · Artist", available: true }] : []),
        { id: "artist-1", kind: "artist", label: "Artist", available: true },
        { id: "track-1", kind: "track", label: "Blue Song · Blue", available: true, albumId: "album-1" },
      ], totalCount: active.size,
    }));
    await render(<LibraryExplorer queries={queries} favourites={favouriteActions} />);
    await fireEvent.press(screen.getByRole("button", { name: "Favourites (3)" }));
    expect(screen.getByRole("header", { name: "Favourites (3)" })).toBeTruthy();
    expect(screen.getByLabelText("Blue · Artist")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Remove Blue · Artist favourite" }));
    expect(screen.queryByLabelText("Blue · Artist")).toBeNull();
    expect(screen.getByText("Favourites (2)")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Back to library" }));
    expect(screen.getByRole("button", { name: "Favourites (2)" })).toBeTruthy();
    expect(queries.countFavourites).toHaveBeenCalled();
  });

  it("only exposes cached navigation for available favourites", async () => {
    (queries.listFavourites as jest.Mock).mockReturnValue({
      items: [
        { id: "artist-1", kind: "artist", label: "Artist", available: true },
        { id: "track-1", kind: "track", label: "Blue Song · Blue", available: true, albumId: "album-1" },
        { id: "missing-1", kind: "album", label: "Missing album", available: false },
      ], totalCount: 3,
    });
    const onPlayAlbum = jest.fn();
    const onPlayTrack = jest.fn();
    await render(<LibraryExplorer queries={queries} onPlayAlbum={onPlayAlbum} onPlayTrack={onPlayTrack} />);
    await fireEvent.press(screen.getByRole("button", { name: "Favourites (3)" }));
    expect(screen.getByText("This item is no longer available in the local library.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Missing album" })).toBeNull();
    await fireEvent.press(screen.getByLabelText("Artist"));
    expect(screen.getByText("Albums by artist")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Favourites (3)" }));
    await fireEvent.press(screen.getByLabelText("Blue Song · Blue"));
    expect(screen.getByText("Tracks (1)")).toBeTruthy();
    expect(onPlayAlbum).not.toHaveBeenCalled();
    expect(onPlayTrack).not.toHaveBeenCalled();
  });

  it("paginates favourites independently from the ordinary library and returns to the first page after removal", async () => {
    const favouriteItems = Array.from({ length: 51 }, (_, index) => ({
      id: `album-${index}`,
      kind: "album",
      label: `Album ${index}`,
      available: true,
    }));
    const active = new Set(favouriteItems.map(item => item.id));
    (queries.listFavourites as jest.Mock).mockImplementation((offset: number, limit: number) => ({
      items: favouriteItems.filter(item => active.has(item.id)).slice(offset, offset + limit),
      totalCount: active.size,
    }));
    (queries.listAlbums as jest.Mock).mockReturnValue({ items: Array.from({ length: 50 }, (_, index) => ({ ...album, id: `library-${index}` })) });
    (queries.countAlbums as jest.Mock).mockReturnValue(51);
    await render(<LibraryExplorer queries={queries} favourites={{
      isFavourite: id => active.has(id),
      setFavourite: (id, value) => value ? active.add(id) : active.delete(id),
    }} />);
    await fireEvent.press(screen.getByRole("button", { name: "Favourites (3)" }));
    expect(screen.getByLabelText("Album 0")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next page" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByLabelText("Album 50")).toBeTruthy();
    expect(screen.queryByLabelText("Album 0")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Previous page" }));
    expect(screen.getByLabelText("Album 0")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Next page" }));
    await fireEvent.press(screen.getByLabelText("Remove Album 50 favourite"));
    expect(screen.getByText("Favourites (50)")).toBeTruthy();
    expect(screen.getByLabelText("Album 0")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Back to library" }));
    expect((queries.listAlbums as jest.Mock).mock.calls.at(-1)?.[0]).toBe(0);
  });

  it("shows an explicit empty favourites state", async () => {
    (queries.listFavourites as jest.Mock).mockReturnValue({ items: [], totalCount: 0 });
    await render(<LibraryExplorer queries={queries} />);
    await fireEvent.press(screen.getByRole("button", { name: "Favourites (3)" }));
    expect(screen.getByText("No favourites yet")).toBeTruthy();
  });

  it("recovers from a failed favourites read with an explicit retry", async () => {
    (queries.listFavourites as jest.Mock)
      .mockImplementationOnce(() => { throw new Error("database unavailable"); })
      .mockReturnValueOnce({ items: [{ id: "album-1", kind: "album", label: "Blue · Artist", available: true }], totalCount: 1 });
    await render(<LibraryExplorer queries={queries} />);
    await fireEvent.press(screen.getByRole("button", { name: "Favourites (3)" }));
    expect(screen.getByText("Couldn’t load favourites. Please try again.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Retry favourites" }));
    expect(screen.getByLabelText("Blue · Artist")).toBeTruthy();
  });
});
