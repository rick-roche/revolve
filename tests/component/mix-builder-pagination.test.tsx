import { fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";
import { MixBuilder } from "../../src/components/mix-builder";
import { theme } from "../../src/components/theme";

it("shows built-in mixes as ready-to-play editorial rows and opens the builder on demand", async () => {
  const library = {
    previewQuery: () => null, listPlaylists: () => [], saveSmartPlaylist: () => undefined,
    saveStaticPlaylist: () => undefined, deletePlaylist: () => undefined, getHomeRails: () => null,
    pinPlaylistToHome: () => undefined, unpinPlaylistFromHome: () => undefined,
    queries: {
      listAlbums: () => ({ items: [] }), listTracks: () => ({ items: [] }),
      listArtists: () => ({ items: [] }), listGenres: () => ({ items: [] }),
    },
  };
  await render(<MixBuilder library={library} />);
  expect(StyleSheet.flatten(screen.getByRole("button", { name: "New mix" }).props.style)).toEqual(
    expect.objectContaining({ backgroundColor: theme.light.accent, borderRadius: 999 }),
  );
  expect(screen.getByText("Ready to play")).toBeTruthy();
  expect(screen.getByText("Surprise me")).toBeTruthy();
  expect(screen.queryByLabelText("Mix name")).toBeNull();
  await fireEvent.press(screen.getByRole("button", { name: "New mix" }));
  expect(screen.queryByLabelText("Mix name")).toBeNull();
  await fireEvent.press(screen.getByText("Smart mix"));
  expect(screen.getByLabelText("Mix name")).toBeTruthy();
});

it("keeps Sonos tracks with missing disc and track numbers playable in every mix mode", async () => {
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
  await render(<MixBuilder library={library} onPlayMix={playMix} />);
  for (const title of ["Surprise me", "Track shuffle", "Album shuffle", "Balanced shuffle", "Rediscovery"]) {
    await fireEvent.press(screen.getByText(title));
    expect(screen.getByText("Queued: 2")).toBeTruthy();
    await fireEvent.press(screen.getByText("Play mix"));
  }
  expect(playMix).toHaveBeenCalledTimes(5);
});

it("shows saved mixes as editorial rows with separate play and actions controls", async () => {
  const playlist = { id: "smart-1", kind: "smart" as const, name: "Late-night jazz", query: { version: 1 as const, entity: "album" as const, filter: { all: [] }, orderBy: [{ field: "title" as const, direction: "asc" as const }] }, pinned: true };
  const library = {
    previewQuery: () => ({ ok: true as const, totalMatches: 0, items: [] }), listPlaylists: () => [playlist],
    saveSmartPlaylist: () => undefined, saveStaticPlaylist: () => undefined, deletePlaylist: jest.fn(),
    getHomeRails: () => null, pinPlaylistToHome: jest.fn(), unpinPlaylistFromHome: jest.fn(),
    queries: { listAlbums: () => ({ items: [] }), listTracks: () => ({ items: [] }), listArtists: () => ({ items: [] }), listGenres: () => ({ items: [] }) },
  };
  await render(<MixBuilder library={library} />);
  expect(screen.getByText("Albums · All albums · Pinned")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Actions for Late-night jazz" }));
  expect(screen.getByText("Edit mix")).toBeTruthy();
  expect(screen.getByText("Unpin from Home")).toBeTruthy();
  expect(screen.getByText("Delete mix")).toBeTruthy();
});

it("includes eligible tracks and their albums beyond the first catalogue page", async () => {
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
  await render(<MixBuilder library={library} onPlayMix={playMix} />);
  await fireEvent.press(screen.getByText("Track shuffle"));
  expect(screen.getByText("Queued: 250")).toBeTruthy();
  await fireEvent.press(screen.getByText("Play mix"));
  expect(playMix).toHaveBeenCalledWith(expect.objectContaining({
    totalEligibleCount: 501,
    tracks: expect.arrayContaining([expect.objectContaining({ id: "last-track", albumId: "last-album" })]),
  }));
});
