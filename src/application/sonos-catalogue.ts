import { createSonosAlbums, type personalSonosHost } from "../providers/sonos/upnp-albums";
import type { SonosFetch } from "../providers/sonos/upnp-soap";

type CatalogueSourcePage = {
  consistencyToken: string;
  counts: { artists: number; genres: number; albums: number; tracks: number };
  snapshot: {
    artists: { sourceKey: string; name: string }[];
    genres: { sourceKey: string; name: string }[];
    albums: { sourceKey: string; title: string; albumArtistKey?: string }[];
    tracks: { sourceKey: string; albumKey: string; title: string; discNumber?: number; trackNumber?: number; playableRef: string }[];
  };
  nextCursor: string | null;
};

type CatalogueSourceWithCoverage = {
  readonly genreCoverage: "unverified";
  fetchPage(cursor: string | null, signal?: AbortSignal): Promise<CatalogueSourcePage>;
};

const artistKey = (name: string) => `sonos:artist:${encodeURIComponent(name.trim().toLocaleLowerCase())}`;
const albumKey = (id: string) => `sonos:album:${encodeURIComponent(id)}`;
const trackKey = (albumId: string, trackId: string) =>
  `sonos:track:${encodeURIComponent(`${albumId}/${trackId}`)}`;

export function createSonosCatalogueSource(
  host: typeof personalSonosHost,
  fetchFn: SonosFetch,
): CatalogueSourceWithCoverage {
  const provider = createSonosAlbums(host, fetchFn);
  return {
    genreCoverage: "unverified",
    async fetchPage(cursor, signal): Promise<CatalogueSourcePage> {
      if (cursor !== null) throw new Error("The Sonos catalogue source has no additional pages.");
      const acquired = await provider.getCompleteCatalogue(signal);
      const artists = new Map<string, { sourceKey: string; name: string }>();
      const albums = acquired.albums.map(album => {
        const key = album.artist ? artistKey(album.artist) : undefined;
        if (key && album.artist && !artists.has(key)) {
          artists.set(key, { sourceKey: key, name: album.artist.trim() });
        }
        return {
          sourceKey: albumKey(album.id),
          title: album.title,
          ...(key ? { albumArtistKey: key } : {}),
        };
      });
      const tracks = acquired.albums.flatMap(album => album.tracks.map(track => {
        return {
          sourceKey: trackKey(album.id, track.id),
          albumKey: albumKey(album.id),
          title: track.title,
          ...(track.disc !== undefined ? { discNumber: track.disc } : {}),
          ...(track.position !== undefined ? { trackNumber: track.position } : {}),
          playableRef: track.uri,
        };
      }));
      const snapshot = {
        artists: [...artists.values()],
        genres: [],
        albums,
        tracks,
      };
      return {
        consistencyToken: `sonos:${acquired.updateId}`,
        counts: {
          artists: snapshot.artists.length,
          genres: 0,
          albums: snapshot.albums.length,
          tracks: snapshot.tracks.length,
        },
        snapshot,
        nextCursor: null,
      };
    },
  };
}
