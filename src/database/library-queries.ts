import type { SqlDatabase, SqlValue } from "./driver";

export type LibraryEntity = "albums" | "artists" | "genres" | "tracks";
export interface Page<T> { items: T[]; offset: number; limit: number }
export interface LibrarySearchResult {
  albums: Record<string, unknown>[];
  artists: Record<string, unknown>[];
  genres: Record<string, unknown>[];
  tracks: Record<string, unknown>[];
}

const pageArgs = (offset: number, limit: number): SqlValue[] => {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 200) {
    throw new RangeError("Invalid page: offset must be non-negative and limit must be between 1 and 200");
  }
  return [limit, offset];
};

/** Read-only typed queries over the currently published local catalogue. */
export function createLibraryQueries(db: SqlDatabase) {
  return {
    listAlbums(offset = 0, limit = 50, filters: { artistId?: string; genreId?: string } = {}): Page<Record<string, unknown>> {
      const args: SqlValue[] = [];
      const where: string[] = [];
      if (filters.artistId) { where.push("a.album_artist_id = ?"); args.push(filters.artistId); }
      if (filters.genreId) { where.push("EXISTS (SELECT 1 FROM album_genres ag WHERE ag.album_id = a.identity_id AND ag.genre_id = ?)"); args.push(filters.genreId); }
      const paging = pageArgs(offset, limit);
      return { items: db.prepare(`SELECT a.identity_id AS id, a.title, a.artwork_uri AS artworkUri, a.release_year AS releaseYear, a.track_count AS trackCount, a.album_artist_id AS artistId, ar.name AS artistName FROM albums a LEFT JOIN artists ar ON ar.identity_id=a.album_artist_id ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY a.sort_title COLLATE NOCASE, a.identity_id LIMIT ? OFFSET ?`).all(...args, ...paging), offset, limit };
    },
    listArtists(offset = 0, limit = 50): Page<Record<string, unknown>> {
      return { items: db.prepare("SELECT identity_id AS id, name, sort_name AS sortName, artwork_uri AS artworkUri FROM artists ORDER BY sort_name COLLATE NOCASE, identity_id LIMIT ? OFFSET ?").all(...pageArgs(offset, limit)), offset, limit };
    },
    listGenres(offset = 0, limit = 50): Page<Record<string, unknown>> {
      return { items: db.prepare("SELECT identity_id AS id, name FROM genres ORDER BY name COLLATE NOCASE, identity_id LIMIT ? OFFSET ?").all(...pageArgs(offset, limit)), offset, limit };
    },
    listTracks(offset = 0, limit = 50, filters: { albumId?: string; artistId?: string; genreId?: string } = {}): Page<Record<string, unknown>> {
      const args: SqlValue[] = [];
      const where: string[] = [];
      if (filters.albumId) { where.push("t.album_id = ?"); args.push(filters.albumId); }
      if (filters.artistId) { where.push("EXISTS (SELECT 1 FROM track_artists ta WHERE ta.track_id=t.identity_id AND ta.artist_id=?)"); args.push(filters.artistId); }
      if (filters.genreId) { where.push("(EXISTS (SELECT 1 FROM track_genres tg WHERE tg.track_id=t.identity_id AND tg.genre_id=?) OR EXISTS (SELECT 1 FROM album_genres ag WHERE ag.album_id=t.album_id AND ag.genre_id=?))"); args.push(filters.genreId, filters.genreId); }
      const paging = pageArgs(offset, limit);
      const items = db.prepare(`SELECT t.identity_id AS id, t.album_id AS albumId, t.title, t.disc_number AS discNumber, t.track_number AS trackNumber, t.duration_seconds AS durationSeconds, al.title AS albumTitle FROM tracks t JOIN albums al ON al.identity_id=t.album_id ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY al.sort_title COLLATE NOCASE, t.disc_number, t.track_number, t.title COLLATE NOCASE, t.identity_id LIMIT ? OFFSET ?`).all(...args, ...paging);
      return { items, offset, limit };
    },
    getAlbum(id: string): Record<string, unknown> | undefined {
      const album = db.prepare("SELECT a.identity_id AS id, a.title, a.artwork_uri AS artworkUri, a.release_year AS releaseYear, a.track_count AS trackCount, a.album_artist_id AS artistId, ar.name AS artistName FROM albums a LEFT JOIN artists ar ON ar.identity_id=a.album_artist_id WHERE a.identity_id=?").get(id);
      return album ? { ...album, genres: db.prepare("SELECT g.identity_id AS id, g.name FROM album_genres ag JOIN genres g ON g.identity_id=ag.genre_id WHERE ag.album_id=? ORDER BY g.name COLLATE NOCASE, g.identity_id").all(id), tracks: this.listTracks(0, 200, { albumId: id }).items } : undefined;
    },
    getArtist(id: string): Record<string, unknown> | undefined {
      const artist = db.prepare("SELECT identity_id AS id, name, sort_name AS sortName, artwork_uri AS artworkUri FROM artists WHERE identity_id=?").get(id);
      return artist ? { ...artist, albums: this.listAlbums(0, 200, { artistId: id }).items } : undefined;
    },
    getGenre(id: string): Record<string, unknown> | undefined {
      const genre = db.prepare("SELECT identity_id AS id, name FROM genres WHERE identity_id=?").get(id);
      return genre ? { ...genre, albums: this.listAlbums(0, 200, { genreId: id }).items, tracks: this.listTracks(0, 200, { genreId: id }).items } : undefined;
    },
    search(query: string, limit = 50): LibrarySearchResult {
      pageArgs(0, limit);
      const terms = query.normalize("NFD").replace(/\p{M}/gu, "").match(/[\p{L}\p{N}]+/gu) ?? [];
      const empty: LibrarySearchResult = { albums: [], artists: [], genres: [], tracks: [] };
      if (!terms.length) return empty;
      const match = terms.map(term => `"${term.replaceAll('"', '""')}"*`).join(" AND ");
      const result = { ...empty };
      for (const entity of ["album", "artist", "track"] as const) {
        const rows = db.prepare("SELECT identity_id AS id FROM catalogue_fts WHERE entity_type=? AND catalogue_fts MATCH ? LIMIT ?").all(entity, match, limit);
        const ids = rows.map(row => row.id).filter((id): id is string => typeof id === "string");
        if (ids.length) {
          const marks = ids.map(() => "?").join(",");
          const sql = entity === "album"
            ? `SELECT a.identity_id AS id, a.title FROM albums a WHERE a.identity_id IN (${marks}) ORDER BY a.sort_title COLLATE NOCASE, a.identity_id`
            : entity === "artist"
              ? `SELECT identity_id AS id, name FROM artists WHERE identity_id IN (${marks}) ORDER BY sort_name COLLATE NOCASE, identity_id`
              : `SELECT t.identity_id AS id, t.title, t.album_id AS albumId, a.title AS albumTitle FROM tracks t JOIN albums a ON a.identity_id=t.album_id WHERE t.identity_id IN (${marks}) ORDER BY a.sort_title COLLATE NOCASE, t.disc_number, t.track_number, t.identity_id`;
          result[`${entity}s` as "albums" | "artists" | "tracks"] = db.prepare(sql).all(...ids);
        }
      }
      // Genre rows are not currently published to catalogue_fts; query this small dimension directly.
      result.genres = db.prepare("SELECT identity_id AS id, name FROM genres WHERE name LIKE ? ESCAPE '\\' ORDER BY name COLLATE NOCASE, identity_id LIMIT ?")
        .all(`%${query.replace(/[\\%_]/g, "\\$&")}%`, limit);
      return result;
    },
  };
}
