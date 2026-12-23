import type { Clock } from "../contracts/common";
import { normalizeQueryText } from "../domain/query/normalize-text";
import { normalizeCatalogueSearchText } from "../domain/query/normalize-catalogue-search";
import { hashQueryIdentity } from "../domain/query/ranking";
import { extractReleaseYearFromMediaPath } from "../domain/release-year";
import type { SqlDatabase } from "./driver";
import { reconcileUnresolvedListeningHistory } from "./history-import";

export interface CatalogueSnapshot {
  artists: readonly { sourceKey: string; name: string; sortName?: string; artworkUri?: string }[];
  genres: readonly { sourceKey: string; name: string }[];
  albums: readonly { sourceKey: string; title: string; albumArtistKey?: string; genreKeys?: readonly string[]; releaseYear?: number; artworkUri?: string; addedAt?: string; label?: string }[];
  /** Zero-based within the album; omitted means unknown. */
  tracks: readonly { sourceKey: string; albumKey: string; title: string; sourceOrder?: number; artistKeys?: readonly string[]; genreKeys?: readonly string[]; discNumber?: number; trackNumber?: number; durationSeconds?: number; playableRef: string; addedAt?: string }[];
}
export interface PublishInput { providerId: string; revision: string; snapshot: CatalogueSnapshot }
export interface PublishDependencies { clock: Clock; idGenerator: () => string }

function required<T>(map: Map<string, T>, key: string, kind: string): T {
  const value = map.get(key);
  if (!value) throw new Error(`Unknown ${kind} source key: ${key}`);
  return value;
}

export function publishCatalogue(db: SqlDatabase, input: PublishInput, deps: PublishDependencies): void {
  const { providerId, revision, snapshot } = input;
  if (!providerId || !revision || new Set(snapshot.tracks.map(x => x.sourceKey)).size !== snapshot.tracks.length) throw new Error("Invalid or duplicate catalogue source key");
  const orders = new Map<string, Set<number>>();
  for (const track of snapshot.tracks) if (track.sourceOrder !== undefined) {
    if (!Number.isInteger(track.sourceOrder) || track.sourceOrder < 0) throw new Error("Invalid source order");
    const set = orders.get(track.albumKey) ?? new Set<number>();
    if (set.has(track.sourceOrder)) throw new Error(`Duplicate source order for album ${track.albumKey}`);
    set.add(track.sourceOrder);
    orders.set(track.albumKey, set);
  }
  const artistsByKey = new Map(snapshot.artists.map(x => [x.sourceKey, x.name]));
  const albumArtistByKey = new Map(snapshot.albums.map(x => [x.sourceKey, x.albumArtistKey]));
  const tracksByAlbum = new Map<string, CatalogueSnapshot["tracks"][number][]>();
  for (const track of snapshot.tracks) {
    const group = tracksByAlbum.get(track.albumKey);
    if (group) group.push(track);
    else tracksByAlbum.set(track.albumKey, [track]);
  }
  db.transaction(() => {
    const statements = new Map<string, ReturnType<SqlDatabase["prepare"]>>();
    const prepare = (sql: string): ReturnType<SqlDatabase["prepare"]> => {
      let statement = statements.get(sql);
      if (!statement) {
        statement = db.prepare(sql);
        statements.set(sql, statement);
      }
      return statement;
    };
    const albumIdentityByKey = new Map<string, string>();
    const newSignatures = new Map<string, string[]>();
    const signatureForNew = (album: CatalogueSnapshot["albums"][number]): string | undefined => {
      const artistName = album.albumArtistKey ? artistsByKey.get(album.albumArtistKey) : undefined;
      const tracks = tracksByAlbum.get(album.sourceKey) ?? [];
      const hasSourceOrder = tracks.every(track => track.sourceOrder !== undefined) &&
        new Set(tracks.map(track => track.sourceOrder)).size === tracks.length;
      const hasCanonicalOrder = tracks.every(track => track.discNumber != null && track.trackNumber != null) &&
        new Set(tracks.map(track => `${track.discNumber}:${track.trackNumber}`)).size === tracks.length;
      if (!hasSourceOrder && !hasCanonicalOrder) return undefined;
      tracks.sort((a, b) => hasSourceOrder
        ? (a.sourceOrder ?? 0) - (b.sourceOrder ?? 0)
        : (a.discNumber ?? 0) - (b.discNumber ?? 0) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0));
      if (!artistName || tracks.length === 0 || tracks.some(track => track.discNumber == null || track.trackNumber == null || track.durationSeconds == null)) return undefined;
      return JSON.stringify([artistName, album.title, tracks.map(track => [track.title, track.discNumber, track.trackNumber, track.durationSeconds])]);
    };
    for (const album of snapshot.albums) {
      const signature = signatureForNew(album);
      if (signature) newSignatures.set(signature, [...(newSignatures.get(signature) ?? []), album.sourceKey]);
    }
    const priorAlbums = prepare(`SELECT a.identity_id, a.title, aa.name AS artist_name,
      t.title AS track_title, t.disc_number, t.track_number, t.duration_seconds, t.source_order
      FROM albums a
      JOIN artists aa ON aa.identity_id=a.album_artist_id
      JOIN tracks t ON t.album_id=a.identity_id
      WHERE EXISTS (SELECT 1 FROM source_references sr WHERE sr.identity_id=a.identity_id AND sr.provider_id=? AND sr.status='active')
      ORDER BY a.identity_id, CASE WHEN t.source_order IS NOT NULL THEN 0 ELSE 1 END, t.source_order, t.disc_number, t.track_number`).all(providerId);
    const oldByIdentity = new Map<string, { artist: string; title: string; tracks: unknown[][] }>();
    for (const row of priorAlbums) {
      const id = String(row.identity_id);
      const previous = oldByIdentity.get(id);
      const details = [row.track_title, row.disc_number, row.track_number, row.duration_seconds];
      if (!previous) oldByIdentity.set(id, { artist: String(row.artist_name), title: String(row.title), tracks: [details] });
      else previous.tracks.push(details);
    }
    const oldSignatures = new Map<string, string[]>();
    for (const [id, old] of oldByIdentity) {
      const signature = JSON.stringify([old.artist, old.title, old.tracks]);
      const entries = oldSignatures.get(signature) ?? [];
      entries.push(id);
      oldSignatures.set(signature, entries);
    }
    const incomingKeys = new Set(snapshot.albums.map(album => album.sourceKey));
    const claimed = new Set<string>();
    const existingKeys = new Set<string>();
    const priorAliases = prepare(`SELECT sr.source_key, sr.identity_id
      FROM source_references sr JOIN identities i ON i.identity_id = sr.identity_id
      WHERE sr.provider_id = ? AND i.entity_type = 'album'
      ORDER BY sr.status = 'active' DESC, sr.source_key`).all(providerId);
    for (const row of priorAliases) {
      const { source_key: key, identity_id: id } = row;
      if (typeof key !== "string" || typeof id !== "string" || !incomingKeys.has(key)) continue;
      existingKeys.add(key);
      // When both aliases return, the active one keeps the original personal state.
      albumIdentityByKey.set(key, claimed.has(id) ? deps.idGenerator() : id);
      claimed.add(id);
    }
    for (const [signature, keys] of newSignatures) {
      const candidates = oldSignatures.get(signature) ?? [];
      if (keys.length === 1 && candidates.length === 1) {
        const key = keys[0];
        const candidate = candidates[0];
        if (key !== undefined && candidate && !existingKeys.has(key) && !claimed.has(candidate)) {
          albumIdentityByKey.set(key, candidate);
          claimed.add(candidate);
        }
      }
    }
    const tables = ["staging_artists", "staging_genres", "staging_albums", "staging_tracks", "staging_album_genres"] as const;
    for (const table of tables) prepare(`DELETE FROM ${table} WHERE provider_id = ? AND revision = ?`).run(providerId, revision);
    const now = deps.clock.now().toISOString();
    prepare("INSERT INTO catalogue_revisions VALUES (?, ?, ?, ?, ?, ?, ?)").run(revision, providerId, now, snapshot.tracks.length, snapshot.albums.length, snapshot.artists.length, "staging");
    const identity = (type: string, key: string, name: string, forcedId?: string): string => {
      const prior = prepare("SELECT identity_id FROM source_references WHERE provider_id = ? AND source_key = ?").get(providerId, key);
      const id = forcedId ?? (typeof prior?.identity_id === "string" ? prior.identity_id : deps.idGenerator());
      const inferred = type === "album" || type === "track";
      prepare(`INSERT INTO identities (identity_id, entity_type, created_at, canonical_name, added_at, added_at_source, query_rank)
        VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(identity_id) DO NOTHING`
      ).run(id, type, now, name, inferred ? now : null, inferred ? "inferred" : null, hashQueryIdentity(id));
      prepare("INSERT INTO source_references (provider_id, source_key, identity_id, last_seen_revision, status) VALUES (?, ?, ?, ?, 'active') ON CONFLICT(provider_id, source_key) DO UPDATE SET identity_id=excluded.identity_id, last_seen_revision=excluded.last_seen_revision, status='active'").run(providerId, key, id, revision);
      return id;
    };
    const artists = new Map(snapshot.artists.map(x => [x.sourceKey, identity("artist", x.sourceKey, x.name)]));
    const genres = new Map(snapshot.genres.map(x => [x.sourceKey, identity("genre", x.sourceKey, x.name)]));
    const albums = new Map(snapshot.albums.map(x => [x.sourceKey, identity("album", x.sourceKey, x.title, albumIdentityByKey.get(x.sourceKey))]));
    const tracks = new Map(snapshot.tracks.map(x => [x.sourceKey, identity("track", x.sourceKey, x.title)]));
    prepare("DELETE FROM catalogue_fts").run();
    prepare("DELETE FROM track_artists").run();
    prepare("DELETE FROM track_genres").run();
    prepare("DELETE FROM album_genres").run();
    prepare("DELETE FROM tracks").run();
    prepare("DELETE FROM albums").run();
    prepare("DELETE FROM artists").run();
    prepare("DELETE FROM genres").run();
    for (const a of snapshot.artists) {
      const id = required(artists, a.sourceKey, "artist");
      prepare("INSERT INTO artists (identity_id, name, sort_name, artwork_uri, catalogue_revision, query_title) VALUES (?, ?, ?, ?, ?, ?)")
        .run(id, a.name, a.sortName ?? a.name, a.artworkUri ?? null, revision, normalizeQueryText(a.name));
      prepare("INSERT INTO catalogue_fts VALUES (?, 'artist', ?, ?)").run(id, `${a.name} ${normalizeCatalogueSearchText(a.name)}`, `${a.name} ${normalizeCatalogueSearchText(a.name)}`);
    }
    for (const g of snapshot.genres) {
      const id = required(genres, g.sourceKey, "genre");
      prepare("INSERT INTO genres VALUES (?, ?, ?)").run(id, g.name, revision);
      prepare("INSERT INTO catalogue_fts VALUES (?, 'genre', ?, '')").run(id, `${g.name} ${normalizeCatalogueSearchText(g.name)}`);
    }
    const publishedAddedAt = (id: string, imported: string | undefined) => {
      if (imported !== undefined) {
        prepare("UPDATE identities SET added_at = ?, added_at_source = 'imported' WHERE identity_id = ?").run(imported, id);
        return imported;
      }
      const value = prepare("SELECT added_at FROM identities WHERE identity_id = ?").get(id)?.added_at;
      return typeof value === "string" ? value : null;
    };
    for (const a of snapshot.albums) {
      const id = required(albums, a.sourceKey, "album");
      prepare("INSERT INTO albums (identity_id, title, sort_title, album_artist_id, release_year, release_date_start, release_date_end, release_date_precision, added_at, artwork_uri, track_count, catalogue_revision, query_title) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(id, a.title, a.title, a.albumArtistKey ? required(artists, a.albumArtistKey, "artist") : null, a.releaseYear ?? null, a.releaseYear ? String(a.releaseYear) : null, a.releaseYear ? `${a.releaseYear}-12-31` : null, a.releaseYear ? "year" : null, publishedAddedAt(id, a.addedAt), a.artworkUri ?? null, tracksByAlbum.get(a.sourceKey)?.length ?? 0, revision, normalizeQueryText(a.title));
      for (const genreKey of a.genreKeys ?? []) prepare("INSERT INTO album_genres VALUES (?, ?)").run(id, required(genres, genreKey, "genre"));
      const artistName = a.albumArtistKey ? artistsByKey.get(a.albumArtistKey) ?? "" : "";
      prepare("INSERT INTO catalogue_fts VALUES (?, 'album', ?, ?)").run(id, `${a.title} ${normalizeCatalogueSearchText(a.title)}`, `${artistName} ${normalizeCatalogueSearchText(artistName)}`);
      const label = a.label?.trim();
      if (label && !prepare("SELECT 1 FROM album_labels WHERE album_id=? AND source IN ('musicbrainz','manual')").get(id)
        && !prepare("SELECT 1 FROM metadata_overrides WHERE entity_id=? AND field='record_label'").get(id)) {
        const normalized = normalizeQueryText(label), labelId = `label:${normalized}`;
        if (normalized) {
          prepare("INSERT INTO labels(id,name,normalized_name,query_rank) VALUES(?,?,?,?) ON CONFLICT(normalized_name) DO NOTHING").run(labelId, label, normalized, hashQueryIdentity(labelId));
          const storedId = prepare("SELECT id FROM labels WHERE normalized_name=?").get(normalized)?.id;
          if (typeof storedId === "string") prepare("INSERT INTO album_labels(album_id,label_id,source) VALUES(?,?,'catalogue') ON CONFLICT(album_id,label_id) DO NOTHING").run(id, storedId);
        }
      }
    }
    for (const t of snapshot.tracks) {
      const id = required(tracks, t.sourceKey, "track");
      prepare("INSERT INTO tracks (identity_id, album_id, title, disc_number, track_number, duration_seconds, playable_ref, added_at, catalogue_revision, source_order, query_title) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(id, required(albums, t.albumKey, "album"), t.title, t.discNumber ?? null, t.trackNumber ?? null, t.durationSeconds ?? null, t.playableRef, publishedAddedAt(id, t.addedAt), revision, t.sourceOrder ?? null, normalizeQueryText(t.title));
      const albumArtist = albumArtistByKey.get(t.albumKey);
      const keys = t.artistKeys ?? (albumArtist ? [albumArtist] : []);
      for (const [position, key] of keys.entries()) prepare("INSERT INTO track_artists VALUES (?, ?, ?)").run(id, required(artists, key, "artist"), position);
      for (const key of t.genreKeys ?? []) prepare("INSERT INTO track_genres VALUES (?, ?)").run(id, required(genres, key, "genre"));
      const trackArtists = keys.map(key => artistsByKey.get(key) ?? "").join(" ");
      prepare("INSERT INTO catalogue_fts VALUES (?, 'track', ?, ?)").run(id, `${t.title} ${normalizeCatalogueSearchText(t.title)}`, `${trackArtists} ${normalizeCatalogueSearchText(trackArtists)}`);
    }
    prepare("UPDATE source_references SET status='missing' WHERE provider_id = ? AND last_seen_revision <> ?").run(providerId, revision);
    prepare("UPDATE identities SET tombstoned_at = ? WHERE identity_id IN (SELECT identity_id FROM source_references WHERE provider_id = ? AND status='missing')").run(deps.clock.now().toISOString(), providerId);
    prepare("UPDATE identities SET tombstoned_at = NULL WHERE identity_id IN (SELECT identity_id FROM source_references WHERE provider_id = ? AND status='active')").run(providerId);
    prepare("UPDATE catalogue_revisions SET status='published' WHERE revision = ?").run(revision);
    prepare("DELETE FROM catalogue_revisions WHERE status='published' AND revision <> ?").run(revision);
  });
  reconcileUnresolvedListeningHistory(db);
}

export function backfillCatalogueAddedAt(db: SqlDatabase): void {
  if (!db.prepare(`SELECT 1 FROM identities WHERE entity_type IN ('album','track') AND added_at IS NULL AND created_at IS NOT NULL LIMIT 1`).get()
    && !db.prepare("SELECT 1 FROM albums WHERE added_at IS NULL LIMIT 1").get()
    && !db.prepare("SELECT 1 FROM tracks WHERE added_at IS NULL LIMIT 1").get()) return;
  db.prepare(`UPDATE identities SET added_at = created_at, added_at_source = 'inferred'
    WHERE entity_type IN ('album', 'track') AND added_at IS NULL AND created_at IS NOT NULL`).run();
  db.prepare(`UPDATE albums SET added_at = (
    SELECT i.added_at FROM identities i WHERE i.identity_id = albums.identity_id
  ) WHERE added_at IS NULL`).run();
  db.prepare(`UPDATE tracks SET added_at = (
    SELECT i.added_at FROM identities i WHERE i.identity_id = tracks.identity_id
  ) WHERE added_at IS NULL`).run();
}

export function backfillMissingReleaseYears(db: SqlDatabase, maxYear?: number): void {
  if (!db.prepare(`SELECT 1 FROM albums WHERE release_year IS NULL AND release_date_start IS NULL
    AND NOT EXISTS (SELECT 1 FROM metadata_overrides o
      WHERE o.entity_id=albums.identity_id AND o.field='original_release_date') LIMIT 1`).get()) return;
  const rows = db.prepare(`SELECT a.identity_id, a.artwork_uri,
      (SELECT t.playable_ref FROM tracks t WHERE t.album_id=a.identity_id ORDER BY t.source_order, t.identity_id LIMIT 1) AS playable_ref
    FROM albums a
    WHERE a.release_year IS NULL AND a.release_date_start IS NULL
      AND NOT EXISTS (SELECT 1 FROM metadata_overrides o
        WHERE o.entity_id=a.identity_id AND o.field='original_release_date')`).all();
  const updates = rows.flatMap(row => {
    const year = extractReleaseYearFromMediaPath(typeof row.artwork_uri === "string" ? row.artwork_uri : undefined, maxYear) ??
      extractReleaseYearFromMediaPath(typeof row.playable_ref === "string" ? row.playable_ref : undefined, maxYear);
    return typeof row.identity_id === "string" && year !== undefined ? [{ id: row.identity_id, year }] : [];
  });
  if (updates.length === 0) return;
  db.transaction(() => {
    const update = db.prepare(`UPDATE albums SET release_year=?, release_date_start=?,
      release_date_end=?, release_date_precision='year' WHERE identity_id=?
      AND release_year IS NULL AND release_date_start IS NULL`);
    for (const { id, year } of updates) update.run(year, String(year), `${year}-12-31`, id);
  });
}
