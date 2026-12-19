import type { AlbumSession } from "./album-session";

/** Resolve cached source references against the current provider before permitting a play action. */
export async function prepareLibraryPlayback(
  mode: "sonos" | "demo",
  source: { albumKey: string; trackKey?: string },
  session: AlbumSession,
) {
  let albumId = source.albumKey;
  let trackId = source.trackKey;
  if (mode === "sonos") {
    if (!albumId.startsWith("sonos:album:")) throw new Error("Invalid Sonos album source.");
    albumId = decodeURIComponent(albumId.slice("sonos:album:".length));
    if (!albumId.startsWith("A:ALBUM/")) throw new Error("Invalid Sonos album source.");
    if (trackId !== undefined) {
      if (!trackId.startsWith("sonos:track:")) throw new Error("Invalid Sonos track source.");
      const combined = decodeURIComponent(trackId.slice("sonos:track:".length));
      const prefix = `${albumId}/`;
      if (!combined.startsWith(prefix) || combined.length === prefix.length) throw new Error("Track source does not belong to this album.");
      trackId = combined.slice(prefix.length);
    }
  }
  let cursor: string | null = null;
  const seen = new Set<string>();
  for (;;) {
    const page = await session.listAlbums(cursor);
    if (page.albums.some(album => album.id === albumId)) break;
    if (page.nextCursor === null) throw new Error("The album is no longer available from the playback source. Refresh the library.");
    if (seen.has(page.nextCursor) || seen.size >= 5000) throw new Error("Could not browse the playback source safely.");
    seen.add(page.nextCursor);
    cursor = page.nextCursor;
  }
  const album = await session.getAlbum(albumId);
  if (trackId !== undefined && !album.tracks.some(track => track.id === trackId)) {
    throw new Error("The selected track is no longer available in this album. Refresh the library.");
  }
  return { album, play: () => session.playAlbum(albumId, trackId) };
}
