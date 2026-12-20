import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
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
} as unknown as ReturnType<typeof createLibraryQueries>;

describe("LibraryExplorer search type filter", () => {
  beforeEach(() => jest.clearAllMocks());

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
});
