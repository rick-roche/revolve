import { generateCatalogue } from "../providers/simulator/fixtures";
import { createSonosAlbums } from "../providers/sonos/upnp-albums";
import type { SonosFetch } from "../providers/sonos/upnp-soap";

export type AlbumSessionAlbum = { id: string; title: string; artist: string };
export type AlbumSessionTrack = { id: string; title: string; disc: number; position: number };
export interface AlbumSession {
  listAlbums(cursor: string | null): Promise<{ albums: AlbumSessionAlbum[]; nextCursor: string | null }>;
  getAlbum(id: string): Promise<{ id: string; title: string; artist: string; tracks: AlbumSessionTrack[] }>;
  resolveAlbum?(id: string): Promise<{ id: string; title: string; artist: string; tracks: AlbumSessionTrack[] }>;
  getState(): Promise<{ status: string; title?: string; queueCount: number; playMode?: string; positionSeconds?: number; durationSeconds?: number }>;
  preparePlayAlbum(albumId: string, trackId?: string): Promise<{ rooms: string[]; play: () => Promise<void> }>;
  appendAlbum(albumId: string): Promise<void>;
  control(action: "play" | "pause" | "stop"): Promise<void>;
}
export function createAlbumSession(ipAddress: string, fetchFn: SonosFetch) {
  return createSonosAlbums(ipAddress, fetchFn);
}

/** Fully in-memory demo session; it does not connect to or control a speaker. */
export function createDemoAlbumSession(): AlbumSession {
  if (typeof __DEV__ !== "boolean" || __DEV__ !== true) throw new Error("Demo playback is only available in development.");
  const catalogue = generateCatalogue({ count: 40, random: { next: () => 0.37 } });
  let queue: AlbumSessionTrack[] = [];
  let current: AlbumSessionTrack | undefined;
  let status = "stopped";
  const albums = catalogue.albums.map(album => ({
    id: album.sourceKey,
    title: album.title,
    artist: catalogue.artists.find(artist => artist.sourceKey === album.albumArtistKey)?.name ?? "Unknown artist",
  }));
  const album = (id: string) => {
    const item = albums.find(candidate => candidate.id === id);
    if (!item) throw new Error("Album not found.");
    const tracks = catalogue.tracks.filter(track => track.albumKey === id)
      .sort((a, b) => a.discNumber - b.discNumber || a.trackNumber - b.trackNumber)
      .map(track => ({ id: track.sourceKey, title: track.title, disc: track.discNumber, position: track.trackNumber }));
    return { ...item, tracks };
  };
  return {
    async listAlbums(cursor) {
      const start = cursor === null ? 0 : Number(cursor);
      if (!Number.isSafeInteger(start) || start < 0 || String(start) !== (cursor ?? "0")) throw new Error("Invalid album cursor.");
      const page = albums.slice(start, start + 20);
      const end = start + page.length;
      return { albums: page, nextCursor: end < albums.length ? String(end) : null };
    },
    async getAlbum(id) { return album(id); },
    async getState() { return { status, ...(current ? { title: current.title } : {}), queueCount: queue.length }; },
    async preparePlayAlbum(albumId, trackId) {
      const selectedAlbum = album(albumId);
      const index = trackId === undefined ? 0 : selectedAlbum.tracks.findIndex(track => track.id === trackId);
      if (index < 0) throw new Error("Selected track is not in this album.");
      return { rooms: [], play: async () => {
        queue = selectedAlbum.tracks;
        current = queue[index];
        status = "playing";
      } };
    },
    async appendAlbum(albumId) { queue = [...queue, ...album(albumId).tracks]; },
    async control(action) {
      if (action === "play" && queue.length === 0) throw new Error("There is nothing in the queue to play.");
      if (action === "play") current ??= queue[0];
      status = action === "play" ? "playing" : action === "pause" ? "paused" : "stopped";
    },
  };
}
