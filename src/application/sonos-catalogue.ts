import type { CatalogueSource } from "../database/catalogue-sync";
import { createSonosAlbums } from "../providers/sonos/upnp-albums";
import type { SonosFetch } from "../providers/sonos/upnp-soap";

type CatalogueSourceWithCoverage = CatalogueSource & {
  readonly genreCoverage: "unverified";
};

const artistKey = (name: string) => `sonos:artist:${encodeURIComponent(name.trim().toLocaleLowerCase())}`;
const albumKey = (id: string) => `sonos:album:${encodeURIComponent(id)}`;
const trackKey = (albumId: string, trackId: string) =>
  `sonos:track:${encodeURIComponent(`${albumId}/${trackId}`)}`;

export function createSonosCatalogueSource(
  host: string,
  fetchFn: SonosFetch,
): CatalogueSourceWithCoverage {
  const provider = createSonosAlbums(host, fetchFn);
  return {
    genreCoverage: "unverified",
    async fetchPage(cursor, signal) {
      if (cursor !== null) throw new Error("The Sonos catalogue source has no additional pages.");
      const acquired = await provider.getCompleteCatalogue(signal);
      const artists = new Map<string, { sourceKey: string; name: string }>();
      const registerArtist = (name: string | undefined) => {
        const trimmed = name?.trim();
        if (!trimmed) return undefined;
        const key = artistKey(trimmed);
        if (!artists.has(key)) artists.set(key, { sourceKey: key, name: trimmed });
        return key;
      };
      const albums = acquired.albums.map(album => {
        const key = registerArtist(album.artist);
        return {
          sourceKey: albumKey(album.id),
          title: album.title,
          ...(key ? { albumArtistKey: key } : {}),
          ...(album.releaseYear !== undefined ? { releaseYear: album.releaseYear } : {}),
          ...(album.artwork ? { artworkUri: album.artwork } : {}),
        };
      });
      const tracks = acquired.albums.flatMap(album => album.tracks.map((track, sourceOrder) => {
        const key = registerArtist(track.artist);
        return {
          sourceKey: trackKey(album.id, track.id),
          albumKey: albumKey(album.id),
          title: track.title,
          sourceOrder,
          ...(key ? { artistKeys: [key] } : {}),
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
