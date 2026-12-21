import { fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";
import { MixBuilder } from "../../src/components/mix-builder";

it("shows built-in mixes as ready-to-play editorial rows and opens the builder on demand", () => {
  const library = {
    previewQuery: () => null, listPlaylists: () => [], saveSmartPlaylist: () => undefined,
    saveStaticPlaylist: () => undefined, deletePlaylist: () => undefined, getHomeRails: () => null,
    pinPlaylistToHome: () => undefined, unpinPlaylistFromHome: () => undefined,
    queries: {
      listAlbums: () => ({ items: [] }), listTracks: () => ({ items: [] }),
      listArtists: () => ({ items: [] }), listGenres: () => ({ items: [] }),
    },
  };
  render(<MixBuilder library={library} />);
  expect(screen.getByText("Ready to play")).toBeTruthy();
  expect(screen.getByText("Surprise me")).toBeTruthy();
  expect(screen.queryByLabelText("Mix name")).toBeNull();
  fireEvent.press(screen.getByText("New mix"));
  expect(screen.getByLabelText("Mix name")).toBeTruthy();
});

it("keeps Sonos tracks with missing disc and track numbers playable in every mix mode", () => {
  const albums = [{ id: "album", title: "Album", trackCount: 2, artistId: "artist" }];
  const tracks = [
    { id: "track-numbered", title: "Numbered", albumId: "album", discNumber: null, trackNumber: 2, sourceOrder: 1, albumTitle: "Album" },
    { id: "source-ordered", title: "Source ordered", albumId: "album", discNumber: null, trackNumber: null, sourceOrder: 0, albumTitle: "Album" },
  ];
  const library = {
    previewQuery: () => null, listPlaylists: () => [], saveSmartPlaylist: () => undefined,
    saveStaticPlaylist: () => undefined, deletePlaylist: () => undefined, getHomeRails: () => ({ id: "x", items: [{ id: "album" }] }),
    pinPlaylistToHome: () => undefined, unpinPlaylistFromHome: () => undefined,
    queries: {
      listAlbums: () => ({ items: albums }), listTracks: () => ({ items: tracks }),
      listArtists: () => ({ items: [] }), listGenres: () => ({ items: [] }),
    },
  };
  const playMix = jest.fn();
  render(<MixBuilder library={library} onPlayMix={playMix} />);
  for (const title of ["Surprise me", "Track shuffle", "Album shuffle", "Balanced shuffle", "Rediscovery shuffle"]) {
    fireEvent.press(screen.getByText(title));
    expect(screen.getByText("Queued: 2")).toBeTruthy();
    fireEvent.press(screen.getByText("Play mix"));
  }
  expect(playMix).toHaveBeenCalledTimes(5);
});

it("includes eligible tracks and their albums beyond the first catalogue page", () => {
  const albums = Array.from({ length: 500 }, (_, i) => ({
    id: `album-${i}`, title: `Album ${i}`, trackCount: 0, artistId: "artist",
  }));
  albums.push({ id: "last-album", title: "Last album", trackCount: 1, artistId: "artist" });
  const tracks = Array.from({ length: 500 }, (_, i) => ({
    id: `track-${i}`, title: `Track ${i}`, albumId: `album-${i}`,
    discNumber: null as number | null, trackNumber: null as number | null, sourceOrder: i, albumTitle: `Album ${i}`,
  }));
  tracks.push({ id: "last-track", title: "Last track", albumId: "last-album", discNumber: 1, trackNumber: 1, sourceOrder: 0, albumTitle: "Last album" });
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
  expect(screen.getByText("Queued: 250")).toBeTruthy();
  fireEvent.press(screen.getByText("Play mix"));
  expect(playMix).toHaveBeenCalledWith(expect.objectContaining({
    totalEligibleCount: 501,
    tracks: expect.arrayContaining([expect.objectContaining({ id: "last-track", albumId: "last-album" })]),
  }));
});
