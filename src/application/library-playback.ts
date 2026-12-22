import type { AlbumSession } from "./album-session";
import type { createSonosAlbums } from "../providers/sonos/upnp-albums";

function resolveSonosSource(source: { albumKey: string; trackKey?: string }) {
  if (!source.albumKey.startsWith("sonos:album:")) throw new Error("Invalid Sonos album source.");
  const albumId = decodeURIComponent(source.albumKey.slice("sonos:album:".length));
  if (!albumId.startsWith("A:ALBUM/")) throw new Error("Invalid Sonos album source.");
  if (source.trackKey === undefined) return { albumId };
  if (!source.trackKey.startsWith("sonos:track:")) throw new Error("Invalid Sonos track source.");
  const combined = decodeURIComponent(source.trackKey.slice("sonos:track:".length));
  const prefix = `${albumId}/`;
  if (!combined.startsWith(prefix) || combined.length === prefix.length) throw new Error("Track source does not belong to this album.");
  return { albumId, trackId: combined.slice(prefix.length) };
}

export async function prepareLibraryMixPlayback(
  tracks: readonly { albumId: string; id: string }[],
  getPlaybackSource: (albumId: string, trackId: string) => { albumKey: string; trackKey?: string },
  session: Pick<ReturnType<typeof createSonosAlbums>, "preparePlayTracks">,
) {
  const selection = tracks.map(track => {
    const source = resolveSonosSource(getPlaybackSource(track.albumId, track.id));
    if (!source.trackId) throw new Error("The mix track has no playback source.");
    return { albumId: source.albumId, trackId: source.trackId };
  });
  return session.preparePlayTracks(selection);
}

/** Resolve cached source references against the current provider before permitting a play action. */
export async function prepareLibraryPlayback(
  mode: "sonos" | "demo",
  source: { albumKey: string; trackKey?: string },
  session: AlbumSession,
) {
  let albumId = source.albumKey;
  let trackId = source.trackKey;
  if (mode === "sonos") {
    const resolved = resolveSonosSource(source);
    albumId = resolved.albumId;
    trackId = resolved.trackId;
  }
  let album: Awaited<ReturnType<AlbumSession["getAlbum"]>>;
  try {
    if (session.resolveAlbum) {
      album = await session.resolveAlbum(albumId);
    } else {
      let cursor: string | null = null;
      const seen = new Set<string>();
      for (;;) {
        const page = await session.listAlbums(cursor);
        if (page.albums.some(candidate => candidate.id === albumId)) break;
        if (page.nextCursor === null) throw new Error("The album is no longer available from the playback source. Refresh the library.");
        if (seen.has(page.nextCursor) || seen.size >= 5000) throw new Error("Could not browse the playback source safely.");
        seen.add(page.nextCursor);
        cursor = page.nextCursor;
      }
      album = await session.getAlbum(albumId);
    }
  } catch (error) {
    if (error instanceof Error && /album/i.test(error.message)) {
      throw new Error("The album is no longer available from the playback source. Refresh the library.");
    }
    throw error;
  }
  if (trackId !== undefined && !album.tracks.some(track => track.id === trackId)) {
    throw new Error("The selected track is no longer available in this album. Refresh the library.");
  }
  return { album, ...await session.preparePlayAlbum(albumId, trackId) };
}
