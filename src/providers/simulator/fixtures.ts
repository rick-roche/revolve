import type { SeededRandom } from "../../contracts/common";

export interface SyntheticArtist { sourceKey: string; name: string; sortName: string; artworkUri?: string }
export interface SyntheticAlbum { sourceKey: string; title: string; albumArtistKey: string; releaseDate: { precision: "year" | "month" | "exact" | "unknown"; value?: string }; artworkUri?: string; label: string }
export interface SyntheticTrack { sourceKey: string; albumKey: string; title: string; discNumber: number; trackNumber: number; durationSeconds: number; playableRef: string }
export interface SyntheticCatalogue { artists: SyntheticArtist[]; albums: SyntheticAlbum[]; tracks: SyntheticTrack[] }
const names = ["Amber Signals", "Quiet Geometry", "Northern Lines", "Paper Satellites", "水の庭", "Северный ветер", "Återkomst"];
const titles = ["First Light", "Open Window", "遠い星", "Новый день", "Blå timme", "Small Constellation"];
const labels = ["Northbound Records", "Static & Glass", "Paperpress", "Harbour Tones", "Solstice Audio", "Quiet Press"];
const valueAt = <T,>(xs: readonly T[], n: number): T => xs[n % xs.length]!;

/** Builds a fully synthetic copyright-free catalogue, deterministic for a given PRNG. */
export function generateCatalogue(options: { count?: number; random: SeededRandom }): SyntheticCatalogue {
  const count = options.count ?? 500;
  if (!Number.isSafeInteger(count) || count < 0) throw new RangeError("count must be a non-negative safe integer");
  const artists: SyntheticArtist[] = [];
  const albums: SyntheticAlbum[] = [];
  const tracks: SyntheticTrack[] = [];
  const artistCount = Math.max(1, Math.ceil(count / 10));
  for (let i = 0; i < artistCount; i++) artists.push({
    sourceKey: `sim-artist-${i}`, name: i % 13 === 0 ? "Various Artists" : valueAt(names, Math.floor(options.random.next() * names.length)),
    sortName: valueAt(names, i), ...(i % 7 === 0 ? {} : { artworkUri: `sim-art://artist/${i}` }),
  });
  let remaining = count, albumIndex = 0;
  while (remaining > 0) {
    const artistIndex = albumIndex % artists.length;
    const size = Math.min(remaining, albumIndex % 5 === 0 ? 24 : 10);
    const sourceKey = `sim-album-${albumIndex}`;
    const title = valueAt(titles, albumIndex);
    const edition = albumIndex % 11 === 0 ? " (Remaster Edition)" : "";
    const dateMode = albumIndex % 4;
    albums.push({
      sourceKey, title: `${title}${edition}`, albumArtistKey: artists[artistIndex]!.sourceKey,
      label: valueAt(labels, albumIndex),
      releaseDate: dateMode === 0 ? { precision: "unknown" } : dateMode === 1 ? { precision: "year", value: "2001" } : dateMode === 2 ? { precision: "month", value: "2001-04" } : { precision: "exact", value: "2001-04-12" },
      ...(albumIndex % 6 === 0 ? {} : { artworkUri: `sim-art://album/${albumIndex}` }),
    });
    const discs = albumIndex % 5 === 0 ? 3 : 1;
    for (let i = 0; i < size; i++) tracks.push({
      sourceKey: `sim-track-${tracks.length}`, albumKey: sourceKey, title: valueAt(titles, tracks.length),
      discNumber: Math.floor(i / Math.ceil(size / discs)) + 1, trackNumber: i % Math.ceil(size / discs) + 1,
      durationSeconds: 150 + Math.floor(options.random.next() * 250), playableRef: `sim-track-ref://${tracks.length}`,
    });
    remaining -= size;
    albumIndex++;
  }
  return { artists, albums, tracks };
}
