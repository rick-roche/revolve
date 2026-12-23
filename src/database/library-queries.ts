import type { SqlDatabase, SqlValue } from "./driver";
import { z } from "zod";
import { normalizeCatalogueSearchText } from "../domain/query/normalize-catalogue-search";

export type LibraryEntity = "albums" | "artists" | "genres" | "tracks";
export interface Page<T> { items: T[]; offset: number; limit: number }
export interface AlbumDto { id: string; title: string; artworkUri: string | null; releaseYear: number | null; trackCount: number; artistId: string | null; artistName: string | null }
export interface ArtistDto { id: string; name: string; sortName: string; artworkUri: string | null; artworkUris: string[] }
export interface LabelDto { id: string; name: string; albumCount: number; artworkUri: string | null; artworkUris: string[] }
export interface GenreDto { id: string; name: string }
export interface TrackDto { id: string; albumId: string; title: string; discNumber: number | null; trackNumber: number | null; sourceOrder: number | null; durationSeconds: number | null; albumTitle: string; albumArtistName: string | null }
export interface AlbumDetailDto extends AlbumDto { genres: GenreDto[]; labels: { id: string; name: string }[] }
export interface GenreDetailDto extends GenreDto { albums: AlbumDto[]; tracks: TrackDto[] }
export interface LibrarySearchResult { albums: AlbumDto[]; artists: ArtistDto[]; genres: GenreDto[]; tracks: TrackDto[] }
export interface FavouriteDto { id: string; kind: "album" | "artist" | "track"; label: string; available: boolean; albumId?: string }
const albumSchema = z.object({ id: z.string(), title: z.string(), artworkUri: z.string().nullable(), releaseYear: z.number().nullable(), trackCount: z.number(), artistId: z.string().nullable(), artistName: z.string().nullable() });
const genreSchema = z.object({ id: z.string(), name: z.string() });
const trackSchema = z.object({ id: z.string(), albumId: z.string(), title: z.string(), discNumber: z.number().nullable(), trackNumber: z.number().nullable(), sourceOrder: z.number().nullable(), durationSeconds: z.number().nullable(), albumTitle: z.string(), albumArtistName: z.string().nullable() });
const favouriteSchema = z.object({
  id: z.string(), kind: z.enum(["album", "artist", "track"]), label: z.string(),
  available: z.number().int(), albumId: z.string().nullable(),
});

const pageArgs = (offset: number, limit: number): SqlValue[] => {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 500) {
    throw new RangeError("Invalid page: offset must be non-negative and limit must be between 1 and 500");
  }
  return [limit, offset];
};

/** Read-only typed queries over the currently published local catalogue. */
export function createLibraryQueries(db: SqlDatabase) {
  function withArtistArtwork(rows: unknown[]): ArtistDto[] {
    const artists = z.array(z.object({ id: z.string(), name: z.string(), sortName: z.string(), artworkUri: z.string().nullable() })).parse(rows);
    if (!artists.length) return [];
    const ids = artists.map(artist => artist.id);
    const artwork = db.prepare(`SELECT artist_id, artwork_uri FROM (
      SELECT artist_id, artwork_uri,
        ROW_NUMBER() OVER (PARTITION BY artist_id ORDER BY own_first,
          album_title COLLATE NOCASE, album_id) AS rank
      FROM (
      SELECT ar.identity_id AS artist_id, al.artwork_uri,
        MIN(CASE WHEN al.album_artist_id=ar.identity_id THEN 0 ELSE 1 END) AS own_first,
        MIN(al.title) AS album_title, MIN(al.identity_id) AS album_id
      FROM artists ar
      JOIN albums al ON al.artwork_uri IS NOT NULL AND (
        al.album_artist_id=ar.identity_id OR EXISTS (
          SELECT 1 FROM tracks t JOIN track_artists ta ON ta.track_id=t.identity_id
          WHERE t.album_id=al.identity_id AND ta.artist_id=ar.identity_id
        )
      )
      WHERE ar.identity_id IN (${ids.map(() => "?").join(",")})
      GROUP BY ar.identity_id, al.artwork_uri
      )
    ) WHERE rank <= 4 ORDER BY artist_id, rank`).all(...ids);
    const paths = new Map<string, string[]>();
    for (const row of artwork) {
      if (typeof row.artist_id !== "string" || typeof row.artwork_uri !== "string") continue;
      const list = paths.get(row.artist_id) ?? [];
      if (!list.includes(row.artwork_uri)) list.push(row.artwork_uri);
      paths.set(row.artist_id, list);
    }
    return artists.map(artist => {
      const artworkUris = paths.get(artist.id) ?? [];
      return { ...artist, artworkUri: artist.artworkUri ?? artworkUris[0] ?? null, artworkUris };
    });
  }
  function listAlbums(offset = 0, limit = 50, filters: { artistId?: string; genreId?: string; labelId?: string; sort?: "title" | "artist" | "year" } = {}): Page<AlbumDto> {
    const args: SqlValue[] = [];
    const where: string[] = [];
    if (filters.artistId) { where.push("a.album_artist_id = ?"); args.push(filters.artistId); }
    if (filters.labelId) { where.push("EXISTS (SELECT 1 FROM album_labels al WHERE al.album_id=a.identity_id AND al.label_id=?)"); args.push(filters.labelId); }
    if (filters.genreId) { where.push("(EXISTS (SELECT 1 FROM album_genres ag WHERE ag.album_id = a.identity_id AND ag.genre_id = ?) OR EXISTS (SELECT 1 FROM track_genres tg JOIN tracks t ON t.identity_id=tg.track_id WHERE t.album_id=a.identity_id AND tg.genre_id=?))"); args.push(filters.genreId, filters.genreId); }
    const paging = pageArgs(offset, limit);
    const order = filters.sort === "artist"
      ? "COALESCE(ar.name, '') COLLATE NOCASE, a.sort_title COLLATE NOCASE, a.identity_id"
      : filters.sort === "year"
        ? "CASE WHEN a.release_year IS NULL THEN 1 ELSE 0 END, a.release_year DESC, a.sort_title COLLATE NOCASE, a.identity_id"
        : "a.sort_title COLLATE NOCASE, a.identity_id";
    return { items: z.array(albumSchema).parse(db.prepare(`SELECT a.identity_id AS id, a.title, a.artwork_uri AS artworkUri, a.release_year AS releaseYear, a.track_count AS trackCount, a.album_artist_id AS artistId, ar.name AS artistName FROM albums a LEFT JOIN artists ar ON ar.identity_id=a.album_artist_id ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...args, ...paging)), offset, limit };
  }
  function listArtists(offset = 0, limit = 50): Page<ArtistDto> {
    return { items: withArtistArtwork(db.prepare("SELECT identity_id AS id, name, sort_name AS sortName, artwork_uri AS artworkUri FROM artists ORDER BY sort_name COLLATE NOCASE, identity_id LIMIT ? OFFSET ?").all(...pageArgs(offset, limit))), offset, limit };
  }
  function listAlbumArtists(offset = 0, limit = 50): Page<ArtistDto> {
    return { items: withArtistArtwork(db.prepare("SELECT ar.identity_id AS id, ar.name, ar.sort_name AS sortName, ar.artwork_uri AS artworkUri FROM artists ar WHERE EXISTS (SELECT 1 FROM albums a WHERE a.album_artist_id=ar.identity_id) ORDER BY ar.sort_name COLLATE NOCASE, ar.identity_id LIMIT ? OFFSET ?").all(...pageArgs(offset, limit))), offset, limit };
  }
  function withLabelArtwork(rows: unknown[]): LabelDto[] {
    const labels = z.array(z.object({ id: z.string(), name: z.string(), albumCount: z.number(), artworkUri: z.string().nullable() })).parse(rows);
    if (!labels.length) return [];
    const ids = labels.map(label => label.id);
    const artwork = db.prepare(`SELECT al.label_id, al.artwork_uri FROM (
      SELECT l.label_id, a.artwork_uri, ROW_NUMBER() OVER (PARTITION BY l.label_id ORDER BY a.sort_title COLLATE NOCASE, a.identity_id) AS rank
      FROM album_labels l JOIN albums a ON a.identity_id=l.album_id
      WHERE l.label_id IN (${ids.map(() => "?").join(",")}) AND a.artwork_uri IS NOT NULL
    ) al WHERE al.rank <= 4 ORDER BY al.label_id, al.rank`).all(...ids);
    const paths = new Map<string, string[]>();
    for (const row of artwork) {
      if (typeof row.label_id !== "string" || typeof row.artwork_uri !== "string") continue;
      const list = paths.get(row.label_id) ?? [];
      if (!list.includes(row.artwork_uri)) list.push(row.artwork_uri);
      paths.set(row.label_id, list);
    }
    return labels.map(label => {
      const artworkUris = paths.get(label.id) ?? [];
      return { ...label, artworkUri: label.artworkUri ?? artworkUris[0] ?? null, artworkUris };
    });
  }
  function listLabels(offset = 0, limit = 50): Page<LabelDto> {
    return { items: withLabelArtwork(db.prepare("SELECT l.id, l.name, COUNT(DISTINCT a.identity_id) AS albumCount, NULL AS artworkUri FROM labels l JOIN album_labels al ON al.label_id=l.id JOIN albums a ON a.identity_id=al.album_id GROUP BY l.id ORDER BY l.name COLLATE NOCASE, l.id LIMIT ? OFFSET ?").all(...pageArgs(offset, limit))), offset, limit };
  }
  function getLabel(id: string): LabelDto | undefined {
    const row = db.prepare("SELECT l.id, l.name, COUNT(DISTINCT a.identity_id) AS albumCount, NULL AS artworkUri FROM labels l JOIN album_labels al ON al.label_id=l.id JOIN albums a ON a.identity_id=al.album_id WHERE l.id=? GROUP BY l.id").get(id);
    return row ? withLabelArtwork([row])[0] : undefined;
  }
  function listAlbumGenres(offset = 0, limit = 50): Page<GenreDto> {
    return { items: z.array(genreSchema).parse(db.prepare("SELECT g.identity_id AS id, g.name FROM (SELECT genre_id FROM album_genres UNION SELECT tg.genre_id FROM track_genres tg JOIN tracks t ON t.identity_id=tg.track_id JOIN albums a ON a.identity_id=t.album_id) eligible JOIN genres g ON g.identity_id=eligible.genre_id ORDER BY g.name COLLATE NOCASE, g.identity_id LIMIT ? OFFSET ?").all(...pageArgs(offset, limit))), offset, limit };
  }
  function listGenres(offset = 0, limit = 50): Page<GenreDto> {
    return { items: z.array(genreSchema).parse(db.prepare("SELECT identity_id AS id, name FROM genres ORDER BY name COLLATE NOCASE, identity_id LIMIT ? OFFSET ?").all(...pageArgs(offset, limit))), offset, limit };
  }
  function listTracks(offset = 0, limit = 50, filters: { albumId?: string; artistId?: string; genreId?: string; labelId?: string } = {}): Page<TrackDto> {
    const args: SqlValue[] = [];
    const where: string[] = [];
    if (filters.albumId) { where.push("t.album_id = ?"); args.push(filters.albumId); }
    if (filters.labelId) { where.push("EXISTS (SELECT 1 FROM album_labels al WHERE al.album_id=t.album_id AND al.label_id=?)"); args.push(filters.labelId); }
    if (filters.artistId) { where.push("EXISTS (SELECT 1 FROM track_artists ta WHERE ta.track_id=t.identity_id AND ta.artist_id=?)"); args.push(filters.artistId); }
    if (filters.genreId) { where.push("(EXISTS (SELECT 1 FROM track_genres tg WHERE tg.track_id=t.identity_id AND tg.genre_id=?) OR EXISTS (SELECT 1 FROM album_genres ag WHERE ag.album_id=t.album_id AND ag.genre_id=?))"); args.push(filters.genreId, filters.genreId); }
    const paging = pageArgs(offset, limit);
     const items = db.prepare(`SELECT t.identity_id AS id, t.album_id AS albumId, t.title, t.disc_number AS discNumber, t.track_number AS trackNumber, t.source_order AS sourceOrder, t.duration_seconds AS durationSeconds, al.title AS albumTitle, ar.name AS albumArtistName FROM tracks t JOIN albums al ON al.identity_id=t.album_id LEFT JOIN artists ar ON ar.identity_id=al.album_artist_id ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY al.sort_title COLLATE NOCASE, CASE WHEN t.source_order IS NOT NULL THEN 0 ELSE 1 END, t.source_order, t.disc_number, t.track_number, t.title COLLATE NOCASE, t.identity_id LIMIT ? OFFSET ?`).all(...args, ...paging);
    return { items: z.array(trackSchema).parse(items), offset, limit };
  }
  function getAlbum(id: string): AlbumDetailDto | undefined {
    const row = db.prepare("SELECT a.identity_id AS id, a.title, a.artwork_uri AS artworkUri, a.release_year AS releaseYear, a.track_count AS trackCount, a.album_artist_id AS artistId, ar.name AS artistName FROM albums a LEFT JOIN artists ar ON ar.identity_id=a.album_artist_id WHERE a.identity_id=?").get(id);
    return row ? { ...albumSchema.parse(row), genres: z.array(genreSchema).parse(db.prepare("SELECT g.identity_id AS id, g.name FROM album_genres ag JOIN genres g ON g.identity_id=ag.genre_id WHERE ag.album_id=? ORDER BY g.name COLLATE NOCASE, g.identity_id").all(id)), labels: z.array(genreSchema).parse(db.prepare("SELECT l.id, l.name FROM album_labels al JOIN labels l ON l.id=al.label_id WHERE al.album_id=? ORDER BY l.name COLLATE NOCASE, l.id").all(id)) } : undefined;
  }
  function getTrack(id: string): TrackDto | undefined {
    const row = db.prepare("SELECT t.identity_id AS id, t.album_id AS albumId, t.title, t.disc_number AS discNumber, t.track_number AS trackNumber, t.source_order AS sourceOrder, t.duration_seconds AS durationSeconds, a.title AS albumTitle, ar.name AS albumArtistName FROM tracks t JOIN albums a ON a.identity_id=t.album_id LEFT JOIN artists ar ON ar.identity_id=a.album_artist_id WHERE t.identity_id=?").get(id);
    return row ? trackSchema.parse(row) : undefined;
  }
  function getArtist(id: string): ArtistDto | undefined {
    const artist = db.prepare("SELECT identity_id AS id, name, sort_name AS sortName, artwork_uri AS artworkUri FROM artists WHERE identity_id=?").get(id);
    return artist ? withArtistArtwork([artist])[0] : undefined;
  }
  function getGenre(id: string): GenreDetailDto | undefined {
    const genre = db.prepare("SELECT identity_id AS id, name FROM genres WHERE identity_id=?").get(id);
    return genre ? { ...genreSchema.parse(genre), albums: listAlbums(0, 500, { genreId: id }).items, tracks: listTracks(0, 500, { genreId: id }).items } : undefined;
  }
  function getGenreHeader(id: string): GenreDto | undefined {
    const genre = db.prepare("SELECT identity_id AS id, name FROM genres WHERE identity_id=?").get(id);
    return genre ? genreSchema.parse(genre) : undefined;
  }
  function search(query: string, limit = 50): LibrarySearchResult {
    pageArgs(0, limit);
    const normalized = normalizeCatalogueSearchText(query);
    const terms = normalized ? [normalized] : [];
    const empty: LibrarySearchResult = { albums: [], artists: [], genres: [], tracks: [] };
    if (!terms.length) return empty;
    const match = terms.map(term => `"${term.replaceAll('"', '""')}"*`).join(" AND ");
    const ids = (entity: string): string[] => {
      const order = entity === "album" ? "a.sort_title COLLATE NOCASE, f.identity_id"
        : entity === "artist" ? "a.sort_name COLLATE NOCASE, f.identity_id"
          : entity === "track" ? "al.sort_title COLLATE NOCASE, t.disc_number, t.track_number, t.title COLLATE NOCASE, f.identity_id"
            : "g.name COLLATE NOCASE, f.identity_id";
      const joins = entity === "album" ? "JOIN albums a ON a.identity_id=f.identity_id"
        : entity === "artist" ? "JOIN artists a ON a.identity_id=f.identity_id"
          : entity === "track" ? "JOIN tracks t ON t.identity_id=f.identity_id JOIN albums al ON al.identity_id=t.album_id"
            : "JOIN genres g ON g.identity_id=f.identity_id";
      return db.prepare(`SELECT f.identity_id AS id FROM catalogue_fts f ${joins} WHERE f.entity_type=? AND catalogue_fts MATCH ? ORDER BY ${order} LIMIT ?`).all(entity, match, limit)
        .map(row => row.id).filter((id): id is string => typeof id === "string");
    };
    const albumIds = ids("album");
    const artistIds = ids("artist");
    const trackIds = ids("track");
    const genreIds = ids("genre");
    const withIds = (found: string[]): string => found.map(() => "?").join(",");
    const albums = albumIds.length ? z.array(albumSchema).parse(db.prepare(`SELECT a.identity_id AS id, a.title, a.artwork_uri AS artworkUri, a.release_year AS releaseYear, a.track_count AS trackCount, a.album_artist_id AS artistId, ar.name AS artistName FROM albums a LEFT JOIN artists ar ON ar.identity_id=a.album_artist_id WHERE a.identity_id IN (${withIds(albumIds)}) ORDER BY a.sort_title COLLATE NOCASE, a.identity_id`).all(...albumIds)) : [];
    const artists = artistIds.length ? withArtistArtwork(db.prepare(`SELECT identity_id AS id, name, sort_name AS sortName, artwork_uri AS artworkUri FROM artists WHERE identity_id IN (${withIds(artistIds)}) ORDER BY sort_name COLLATE NOCASE, identity_id`).all(...artistIds)) : [];
    const tracks = trackIds.length ? z.array(trackSchema).parse(db.prepare(`SELECT t.identity_id AS id, t.album_id AS albumId, t.title, t.disc_number AS discNumber, t.track_number AS trackNumber, t.source_order AS sourceOrder, t.duration_seconds AS durationSeconds, al.title AS albumTitle, ar.name AS albumArtistName FROM tracks t JOIN albums al ON al.identity_id=t.album_id LEFT JOIN artists ar ON ar.identity_id=al.album_artist_id WHERE t.identity_id IN (${withIds(trackIds)}) ORDER BY al.sort_title COLLATE NOCASE, CASE WHEN t.source_order IS NOT NULL THEN 0 ELSE 1 END, t.source_order, t.disc_number, t.track_number, t.title COLLATE NOCASE, t.identity_id`).all(...trackIds)) : [];
    const genres = genreIds.length ? z.array(genreSchema).parse(db.prepare(`SELECT identity_id AS id, name FROM genres WHERE identity_id IN (${withIds(genreIds)}) ORDER BY name COLLATE NOCASE, identity_id`).all(...genreIds)) : [];
    return { albums, artists, genres, tracks };
  }
  function listFavourites(offset = 0, limit = 50): Page<FavouriteDto> & { totalCount: number } {
    const paging = pageArgs(offset, limit);
    const totalCount = z.number().int().nonnegative().parse(db.prepare(
      "SELECT count(*) AS count FROM favourites f JOIN identities i ON i.identity_id=f.identity_id WHERE i.entity_type IN ('album','artist','track')",
    ).get()?.count);
    const raw = db.prepare(`SELECT f.identity_id AS id, i.entity_type AS kind,
      CASE
        WHEN i.tombstoned_at IS NOT NULL OR (i.entity_type='album' AND a.identity_id IS NULL)
          OR (i.entity_type='artist' AND artist.identity_id IS NULL)
          OR (i.entity_type='track' AND (t.identity_id IS NULL OR album.identity_id IS NULL)) THEN i.canonical_name
        WHEN i.entity_type='album' THEN a.title || ' · ' || COALESCE(album_artist.name, 'Unknown artist')
        WHEN i.entity_type='artist' THEN artist.name
        ELSE t.title || ' · ' || album.title
      END AS label,
      CASE WHEN i.tombstoned_at IS NULL AND (
        (i.entity_type='album' AND a.identity_id IS NOT NULL)
        OR (i.entity_type='artist' AND artist.identity_id IS NOT NULL)
        OR (i.entity_type='track' AND t.identity_id IS NOT NULL AND album.identity_id IS NOT NULL
          AND album_identity.tombstoned_at IS NULL)
      ) THEN 1 ELSE 0 END AS available,
      CASE WHEN i.entity_type='track' AND i.tombstoned_at IS NULL AND t.identity_id IS NOT NULL
        AND album.identity_id IS NOT NULL AND album_identity.tombstoned_at IS NULL THEN t.album_id END AS albumId
      FROM favourites f JOIN identities i ON i.identity_id=f.identity_id
      LEFT JOIN albums a ON a.identity_id=i.identity_id
      LEFT JOIN artists artist ON artist.identity_id=i.identity_id
      LEFT JOIN artists album_artist ON album_artist.identity_id=a.album_artist_id
      LEFT JOIN tracks t ON t.identity_id=i.identity_id
      LEFT JOIN albums album ON album.identity_id=t.album_id
      LEFT JOIN identities album_identity ON album_identity.identity_id=album.identity_id
      WHERE i.entity_type IN ('album','artist','track')
      ORDER BY CASE i.entity_type WHEN 'album' THEN 0 WHEN 'artist' THEN 1 ELSE 2 END,
        label COLLATE NOCASE, f.identity_id LIMIT ? OFFSET ?`).all(...paging);
    const items = z.array(favouriteSchema).parse(raw).map(({ albumId, available, ...item }) => ({
      ...item, available: available === 1,
      ...(albumId === null ? {} : { albumId }),
    }));
    return { items, offset, limit, totalCount };
  }
  function countAlbums(): number { return z.number().int().nonnegative().parse(db.prepare("SELECT count(*) AS count FROM albums").get()?.count); }
  function countArtists(): number { return z.number().int().nonnegative().parse(db.prepare("SELECT count(*) AS count FROM artists").get()?.count); }
  function countGenres(): number { return z.number().int().nonnegative().parse(db.prepare("SELECT count(*) AS count FROM genres").get()?.count); }
  function countTracks(): number { return z.number().int().nonnegative().parse(db.prepare("SELECT count(*) AS count FROM tracks").get()?.count); }
  function countFavourites(): number {
    return z.number().int().nonnegative().parse(db.prepare(
      "SELECT count(*) AS count FROM favourites f JOIN identities i ON i.identity_id=f.identity_id WHERE i.entity_type IN ('album','artist','track')",
    ).get()?.count);
  }
  return { listAlbums, listArtists, listAlbumArtists, listLabels, getLabel, listAlbumGenres, listGenres, listTracks, getAlbum, getTrack, getArtist, getGenre, getGenreHeader, search, listFavourites, countAlbums, countArtists, countGenres, countTracks, countFavourites };
}
