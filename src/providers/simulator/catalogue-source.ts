import type { CatalogueSource } from "../../database/catalogue-sync";
import { generateCatalogue } from "./fixtures";

export function createDemoCatalogueSource(): CatalogueSource {
  const { albums, artists, tracks } = generateCatalogue({ count: 40, random: { next: () => 0.37 } });
  const genres = [
    { sourceKey: "sim-genre-ambient", name: "Ambient" },
    { sourceKey: "sim-genre-jazz", name: "Jazz" },
  ];
  const albumRows = albums.map((album, index) => {
    const genre = index % 2 === 0 ? genres[0]! : genres[1]!;
    return {
      ...album,
      genreKeys: [genre.sourceKey],
      ...(album.releaseDate.value ? { releaseYear: Number(album.releaseDate.value.slice(0, 4)) } : {}),
    };
  });
  return {
    async fetchPage(cursor) {
      if (cursor !== null) throw new Error("Invalid demo catalogue cursor.");
      return {
        consistencyToken: "demo-catalogue",
        nextCursor: null,
        counts: { albums: albums.length, artists: artists.length, tracks: tracks.length, genres: genres.length },
        snapshot: { albums: albumRows, artists, tracks, genres },
      };
    },
  };
}
