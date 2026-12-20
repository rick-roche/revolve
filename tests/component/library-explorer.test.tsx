import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { FlatList } from "react-native";
import { LibraryExplorer } from "../../src/components/library-explorer";
import type { createLibraryQueries } from "../../src/application/library-queries";

const album = { id: "album-1", title: "Blue", artistName: "Artist", artworkUri: null };
const track = { id: "track-1", title: "Blue Song", albumTitle: "Blue", albumId: "album-1", trackNumber: 1, discNumber: 1 };
const queries = {
  search: jest.fn(() => ({ albums: [album], artists: [{ id: "artist-1", name: "Artist" }], genres: [{ id: "genre-1", name: "Jazz" }], tracks: [track] })),
  getAlbum: jest.fn(() => ({ ...album, artistId: "artist-1", trackCount: 1 })),
  listTracks: jest.fn(() => ({ items: [track] })),
  listAlbums: jest.fn(() => ({ items: [] })),
  listArtists: jest.fn(() => ({ items: [] })),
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
} as unknown as ReturnType<typeof createLibraryQueries>;

describe("LibraryExplorer search type filter", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (queries.countFavourites as jest.Mock).mockReturnValue(3);
  });

  it("filters cached search groups, switches back to All, and routes a track to album detail", () => {
    render(<LibraryExplorer queries={queries} />);
    fireEvent.changeText(screen.getByLabelText("Search library"), "blue");
    const searchCalls = (queries.search as jest.Mock).mock.calls.length;
    expect(screen.getByLabelText("Artist")).toBeTruthy();

    fireEvent.press(screen.getByRole("button", { name: "Tracks" }));
    expect(screen.getByLabelText("Blue Song · Blue")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tracks" }).props.accessibilityState).toEqual({ selected: true });
    expect((queries.search as jest.Mock).mock.calls).toHaveLength(searchCalls);
    fireEvent.press(screen.getByRole("button", { name: "All" }));
    expect(screen.getByLabelText("Artist")).toBeTruthy();

    fireEvent.press(screen.getByLabelText("Blue Song · Blue"));
    expect(screen.getByText("Tracks (1)")).toBeTruthy();
    expect((queries.search as jest.Mock).mock.calls).toHaveLength(searchCalls);
  });

  it("keeps the query and reports an empty selected group", () => {
    (queries.search as jest.Mock).mockReturnValueOnce({ albums: [], artists: [{ id: "artist-1", name: "Artist" }], genres: [], tracks: [] });
    render(<LibraryExplorer queries={queries} />);
    const input = screen.getByLabelText("Search library");
    fireEvent.changeText(input, "blue");
    fireEvent.press(screen.getByRole("button", { name: "Tracks" }));
    expect(screen.getByText("No tracks found")).toBeTruthy();
    expect(screen.getByLabelText("Search library").props.value).toBe("blue");
  });

  it("restores ordinary browse scroll after cached album detail and resets detail scroll", () => {
    jest.useFakeTimers();
    (queries.listAlbums as jest.Mock).mockReturnValue({
      items: Array.from({ length: 50 }, (_, index) => ({ ...album, id: `album-${index}` })),
    });
    const view = render(<LibraryExplorer queries={queries} />);
    const scrollToOffset = jest.fn();
    const attachScrollSpy = () => {
      const currentList = view.UNSAFE_getByType(FlatList);
      if (currentList.props.ref && typeof currentList.props.ref === "object") currentList.props.ref.current = { scrollToOffset };
      return currentList;
    };

    let list = attachScrollSpy();
    fireEvent.scroll(list, { nativeEvent: { contentOffset: { x: 0, y: 840 } } });
    fireEvent.press(screen.getAllByLabelText("Blue · Artist")[0]!);
    list = attachScrollSpy();
    list.props.onContentSizeChange?.(320, 900);
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });
    fireEvent.scroll(list, { nativeEvent: { contentOffset: { x: 0, y: 500 } } });

    fireEvent.press(screen.getByRole("button", { name: "Back to library" }));
    list = attachScrollSpy();
    list.props.onContentSizeChange?.(320, 3200);
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 840, animated: false });

    fireEvent.scroll(list, { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
    fireEvent.press(screen.getAllByLabelText("Blue · Artist")[0]!);
    list = attachScrollSpy();
    list.props.onContentSizeChange?.(320, 900);
    fireEvent.press(screen.getByRole("button", { name: "Back to library" }));
    list = attachScrollSpy();
    list.props.onContentSizeChange?.(320, 3200);
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });
    act(() => jest.runOnlyPendingTimers());
    jest.useRealTimers();
  });

  it("shows cached favourites and removes an active favourite from the visible list", () => {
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
    render(<LibraryExplorer queries={queries} favourites={favouriteActions} />);
    fireEvent.press(screen.getByRole("button", { name: "Favourites (3)" }));
    expect(screen.getByText("Favourites (3)")).toBeTruthy();
    expect(screen.getByLabelText("Blue · Artist")).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Remove Blue · Artist favourite" }));
    expect(screen.queryByLabelText("Blue · Artist")).toBeNull();
    expect(screen.getByText("Favourites (2)")).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Back to library" }));
    expect(screen.getByRole("button", { name: "Favourites (2)" })).toBeTruthy();
    expect(queries.countFavourites).toHaveBeenCalled();
  });

  it("only exposes cached navigation for available favourites", () => {
    (queries.listFavourites as jest.Mock).mockReturnValue({
      items: [
        { id: "artist-1", kind: "artist", label: "Artist", available: true },
        { id: "track-1", kind: "track", label: "Blue Song · Blue", available: true, albumId: "album-1" },
        { id: "missing-1", kind: "album", label: "Missing album", available: false },
      ], totalCount: 3,
    });
    const onPlayAlbum = jest.fn();
    const onPlayTrack = jest.fn();
    render(<LibraryExplorer queries={queries} onPlayAlbum={onPlayAlbum} onPlayTrack={onPlayTrack} />);
    fireEvent.press(screen.getByRole("button", { name: "Favourites (3)" }));
    expect(screen.getByText("This item is no longer available in the local library.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Missing album" })).toBeNull();
    fireEvent.press(screen.getByLabelText("Artist"));
    expect(screen.getByText("Albums by artist")).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Favourites (3)" }));
    fireEvent.press(screen.getByLabelText("Blue Song · Blue"));
    expect(screen.getByText("Tracks (1)")).toBeTruthy();
    expect(onPlayAlbum).not.toHaveBeenCalled();
    expect(onPlayTrack).not.toHaveBeenCalled();
  });

  it("paginates favourites independently from the ordinary library and returns to the first page after removal", () => {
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
    render(<LibraryExplorer queries={queries} favourites={{
      isFavourite: id => active.has(id),
      setFavourite: (id, value) => value ? active.add(id) : active.delete(id),
    }} />);
    fireEvent.press(screen.getByRole("button", { name: "Next page" }));
    fireEvent.press(screen.getByRole("button", { name: "Favourites (3)" }));
    expect(screen.getByLabelText("Album 0")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next page" })).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByLabelText("Album 50")).toBeTruthy();
    expect(screen.queryByLabelText("Album 0")).toBeNull();
    fireEvent.press(screen.getByRole("button", { name: "Previous page" }));
    expect(screen.getByLabelText("Album 0")).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Next page" }));
    fireEvent.press(screen.getByLabelText("Remove Album 50 favourite"));
    expect(screen.getByText("Favourites (50)")).toBeTruthy();
    expect(screen.getByLabelText("Album 0")).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Back to library" }));
    expect((queries.listAlbums as jest.Mock).mock.calls.at(-1)?.[0]).toBe(50);
  });

  it("shows an explicit empty favourites state", () => {
    (queries.listFavourites as jest.Mock).mockReturnValue({ items: [], totalCount: 0 });
    render(<LibraryExplorer queries={queries} />);
    fireEvent.press(screen.getByRole("button", { name: "Favourites (3)" }));
    expect(screen.getByText("No favourites yet")).toBeTruthy();
  });

  it("recovers from a failed favourites read with an explicit retry", () => {
    (queries.listFavourites as jest.Mock)
      .mockImplementationOnce(() => { throw new Error("database unavailable"); })
      .mockReturnValueOnce({ items: [{ id: "album-1", kind: "album", label: "Blue · Artist", available: true }], totalCount: 1 });
    render(<LibraryExplorer queries={queries} />);
    fireEvent.press(screen.getByRole("button", { name: "Favourites (3)" }));
    expect(screen.getByText("Couldn’t load favourites. Please try again.")).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Retry favourites" }));
    expect(screen.getByLabelText("Blue · Artist")).toBeTruthy();
  });
});
