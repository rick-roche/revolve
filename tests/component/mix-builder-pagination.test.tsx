import { fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";
import { MixBuilder } from "../../src/components/mix-builder";

it("includes eligible tracks and their albums beyond the first catalogue page", () => {
  const albums = Array.from({ length: 500 }, (_, i) => ({
    id: `album-${i}`, title: `Album ${i}`, trackCount: 0, artistId: "artist",
  }));
  albums.push({ id: "last-album", title: "Last album", trackCount: 1, artistId: "artist" });
  const tracks = Array.from({ length: 500 }, (_, i) => ({
    id: `track-${i}`, title: `Track ${i}`, albumId: `album-${i}`,
    discNumber: null as number | null, trackNumber: null as number | null, albumTitle: `Album ${i}`,
  }));
  tracks.push({ id: "last-track", title: "Last track", albumId: "last-album", discNumber: 1, trackNumber: 1, albumTitle: "Last album" });
  const library = {
    previewQuery: () => null,
    listPlaylists: () => [],
    saveSmartPlaylist: () => undefined,
    saveStaticPlaylist: () => undefined,
    deletePlaylist: () => undefined,
    getHomeRails: () => null,
    pinPlaylistToHome: () => undefined,
    unpinPlaylistFromHome: () => undefined,
    queries: {
      listAlbums: (offset = 0, limit = 50) => ({ items: albums.slice(offset, offset + limit) }),
      listTracks: (offset = 0, limit = 50) => ({ items: tracks.slice(offset, offset + limit) }),
      listArtists: () => ({ items: [] }),
      listGenres: () => ({ items: [] }),
    },
  };
  const playMix = jest.fn();
  render(<MixBuilder library={library} onPlayMix={playMix} />);
  fireEvent.press(screen.getByText("Track shuffle"));
  expect(screen.getByText("Queued: 1")).toBeTruthy();
  fireEvent.press(screen.getByText("Play mix"));
  expect(playMix).toHaveBeenCalledWith(expect.objectContaining({
    tracks: [expect.objectContaining({ id: "last-track", albumId: "last-album" })],
  }));
});
