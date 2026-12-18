import { AvailabilitySchema, type Availability, type PlayableItemSchema } from "../contracts/providers";
type PlayableItem = import("zod").infer<typeof PlayableItemSchema>;

/** Queue bound shared with the documented complete-album mix limit. */
export const MAX_ALBUM_PLAY_TRACKS = 250;

export interface OrderedAlbumForPlay {
  id: string;
  complete: boolean;
  orderVerified: boolean;
  tracks: readonly { trackId: string; disc: number; position: number }[];
}

export type AlbumPlayPreflight =
  | { ok: true; items: PlayableItem[]; startTrackId: string }
  | { ok: false; reason: string };

/** Read-only plan: callers must not mutate playback unless this succeeds. */
export function preflightAlbumPlay(
  album: OrderedAlbumForPlay,
  availability: readonly Availability[],
  startTrackId?: string,
): AlbumPlayPreflight {
  const tracks = album.tracks;
  if (!album.complete || !album.orderVerified) return { ok: false, reason: "Album completeness and order must be verified." };
  if (tracks.length === 0) return { ok: false, reason: "Album has no tracks." };
  if (tracks.length > MAX_ALBUM_PLAY_TRACKS) return { ok: false, reason: "Album exceeds the 250-track queue limit." };
  const albumTracks = new Map<string, OrderedAlbumForPlay["tracks"][number]>();
  for (const [i, track] of tracks.entries()) {
    if (albumTracks.has(track.trackId) || !Number.isInteger(track.disc) || track.disc < 1 ||
      !Number.isInteger(track.position) || track.position < 1) {
      return { ok: false, reason: "Album track order is ambiguous." };
    }
    if (i > 0) {
      const previous = tracks[i - 1]!;
      if (track.disc < previous.disc || (track.disc === previous.disc && track.position <= previous.position)) {
        return { ok: false, reason: "Album track order is ambiguous." };
      }
    }
    albumTracks.set(track.trackId, track);
  }
  const start = startTrackId === undefined ? 0 : tracks.findIndex(track => track.trackId === startTrackId);
  if (start < 0) return { ok: false, reason: "Selected track is not in this album." };
  const suffix = tracks.slice(start);
  if (availability.length !== tracks.length) return { ok: false, reason: "Availability response does not match the album." };
  const resolved = new Map<string, PlayableItem>();
  for (const result of availability) {
    const parsed = AvailabilitySchema.safeParse(result);
    if (!parsed.success) return { ok: false, reason: "Availability response is invalid." };
    if (!parsed.data.available) return { ok: false, reason: "One or more album tracks are unavailable." };
    const item = parsed.data.item;
    const track = albumTracks.get(item.trackId);
    if (!track || resolved.has(item.trackId) ||
      (item.disc !== undefined && item.disc !== track.disc) ||
      (item.position !== undefined && item.position !== track.position)) {
      return { ok: false, reason: "Availability response does not match the album." };
    }
    resolved.set(item.trackId, item);
  }
  return {
    ok: true,
    items: suffix.map(track => resolved.get(track.trackId)!),
    startTrackId: suffix[0]!.trackId,
  };
}
