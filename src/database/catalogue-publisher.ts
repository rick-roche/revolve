import type { Clock } from "../contracts/common";
import type { SqlDatabase } from "./driver";

export interface CatalogueSnapshot {
  artists: readonly { sourceKey: string; name: string; sortName?: string; artworkUri?: string }[];
  genres: readonly { sourceKey: string; name: string }[];
  albums: readonly { sourceKey: string; title: string; albumArtistKey?: string; genreKeys?: readonly string[]; releaseYear?: number; artworkUri?: string; addedAt?: string }[];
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
  const tracksPerAlbum = new Map<string, number>();
  for (const track of snapshot.tracks) tracksPerAlbum.set(track.albumKey, (tracksPerAlbum.get(track.albumKey) ?? 0) + 1);
  const tracksByAlbum = new Map<string, CatalogueSnapshot["tracks"][number][]>();
  for (const track of snapshot.tracks) tracksByAlbum.set(track.albumKey, [...(tracksByAlbum.get(track.albumKey) ?? []), track]);
  db.transaction(() => {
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
    const priorAlbums = db.prepare(`SELECT a.identity_id, a.title, aa.name AS artist_name,
      t.title AS track_title, t.disc_number, t.track_number, t.duration_seconds, t.source_order
      FROM albums a JOIN identities i ON i.identity_id=a.identity_id
      JOIN artists aa ON aa.identity_id=a.album_artist_id
      JOIN tracks t ON t.album_id=a.identity_id
      WHERE EXISTS (SELECT 1 FROM source_references sr WHERE sr.identity_id=a.identity_id AND sr.provider_id=? AND sr.status='active')
      ORDER BY a.identity_id, CASE WHEN t.source_order IS NOT NULL THEN 0 ELSE 1 END, t.source_order, t.disc_number, t.track_number`).all(providerId);
    const oldByIdentity = new Map<string, { identity: string; artist: string; title: string; sourceKey: string; tracks: unknown[][] }>();
    for (const row of priorAlbums) {
      const id = String(row.identity_id);
      const previous = oldByIdentity.get(id);
      const details = [row.track_title, row.disc_number, row.track_number, row.duration_seconds];
      if (!previous) oldByIdentity.set(id, { identity: id, artist: String(row.artist_name), title: String(row.title), sourceKey: "", tracks: [details] });
      else previous.tracks.push(details);
    }
    const oldSignatures = new Map<string, { identity: string; artist: string; title: string; sourceKey: string; tracks: unknown[][] }[]>();
    for (const old of oldByIdentity.values()) {
      const signature = JSON.stringify([old.artist, old.title, old.tracks]);
      const entries = oldSignatures.get(signature) ?? [];
      entries.push(old);
      oldSignatures.set(signature, entries);
    }
    const matchedOld = new Set<string>();
    const incomingKeys = snapshot.albums.map(album => album.sourceKey);
    const claimed = new Set(incomingKeys.length === 0 ? [] : db.prepare(`SELECT DISTINCT identity_id FROM source_references WHERE provider_id=? AND source_key IN (${incomingKeys.map(() => "?").join(",")})`).all(providerId, ...incomingKeys).map(row => String(row.identity_id)));
    for (const [signature, keys] of newSignatures) {
      const candidates = oldSignatures.get(signature) ?? [];
      if (keys.length === 1 && candidates.length === 1) {
        const key = keys[0];
        const candidate = candidates[0];
        const existing = key === undefined ? undefined : db.prepare("SELECT identity_id FROM source_references WHERE provider_id=? AND source_key=?").get(providerId, key);
        if (key !== undefined && candidate && !existing && !claimed.has(candidate.identity) && !matchedOld.has(candidate.identity)) {
          albumIdentityByKey.set(key, candidate.identity);
          matchedOld.add(candidate.identity);
          db.prepare("INSERT INTO source_references (provider_id, source_key, identity_id, last_seen_revision, status) VALUES (?, ?, ?, ?, 'active')").run(providerId, key, candidate.identity, revision);
        }
      }
    }
    const tables = ["staging_artists", "staging_genres", "staging_albums", "staging_tracks", "staging_album_genres"] as const;
    for (const table of tables) db.prepare(`DELETE FROM ${table} WHERE provider_id = ? AND revision = ?`).run(providerId, revision);
    const now = deps.clock.now().toISOString();
    const baselineExists = db.prepare("SELECT 1 FROM catalogue_revisions WHERE provider_id = ? AND status = 'published'").get(providerId) !== undefined;
    db.prepare("INSERT INTO catalogue_revisions VALUES (?, ?, ?, ?, ?, ?, ?)").run(revision, providerId, now, snapshot.tracks.length, snapshot.albums.length, snapshot.artists.length, "staging");
    const identity = (type: string, key: string, name: string, forcedId?: string): string => {
      const prior = db.prepare("SELECT identity_id FROM source_references WHERE provider_id = ? AND source_key = ?").get(providerId, key);
      const id = typeof prior?.identity_id === "string" ? prior.identity_id : forcedId ?? deps.idGenerator();
      const inferred = baselineExists && (type === "album" || type === "track");
      db.prepare(`INSERT INTO identities (identity_id, entity_type, created_at, canonical_name, added_at, added_at_source)
        VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(identity_id) DO NOTHING`
      ).run(id, type, now, name, inferred ? now : null, inferred ? "inferred" : null);
      db.prepare("INSERT INTO source_references (provider_id, source_key, identity_id, last_seen_revision, status) VALUES (?, ?, ?, ?, 'active') ON CONFLICT(provider_id, source_key) DO UPDATE SET last_seen_revision=excluded.last_seen_revision, status='active'").run(providerId, key, id, revision);
      return id;
    };
    const artists = new Map(snapshot.artists.map(x => [x.sourceKey, identity("artist", x.sourceKey, x.name)]));
    const genres = new Map(snapshot.genres.map(x => [x.sourceKey, identity("genre", x.sourceKey, x.name)]));
    const albums = new Map(snapshot.albums.map(x => [x.sourceKey, identity("album", x.sourceKey, x.title, albumIdentityByKey.get(x.sourceKey))]));
    const tracks = new Map(snapshot.tracks.map(x => [x.sourceKey, identity("track", x.sourceKey, x.title)]));
    db.prepare("DELETE FROM catalogue_fts").run();
    db.prepare("DELETE FROM track_artists").run();
    db.prepare("DELETE FROM track_genres").run();
    db.prepare("DELETE FROM album_genres").run();
    db.prepare("DELETE FROM tracks").run();
    db.prepare("DELETE FROM albums").run();
    db.prepare("DELETE FROM artists").run();
    db.prepare("DELETE FROM genres").run();
    for (const a of snapshot.artists) {
      const id = required(artists, a.sourceKey, "artist");
      db.prepare("INSERT INTO artists VALUES (?, ?, ?, ?, ?)").run(id, a.name, a.sortName ?? a.name, a.artworkUri ?? null, revision);
      db.prepare("INSERT INTO catalogue_fts VALUES (?, 'artist', ?, ?)").run(id, a.name, a.name);
    }
    for (const g of snapshot.genres) {
      const id = required(genres, g.sourceKey, "genre");
      db.prepare("INSERT INTO genres VALUES (?, ?, ?)").run(id, g.name, revision);
      db.prepare("INSERT INTO catalogue_fts VALUES (?, 'genre', ?, '')").run(id, g.name);
    }
    const publishedAddedAt = (id: string, imported: string | undefined) => {
      if (imported !== undefined) {
        db.prepare("UPDATE identities SET added_at = ?, added_at_source = 'imported' WHERE identity_id = ?").run(imported, id);
        return imported;
      }
      const value = db.prepare("SELECT added_at FROM identities WHERE identity_id = ?").get(id)?.added_at;
      return typeof value === "string" ? value : null;
    };
    for (const a of snapshot.albums) {
      const id = required(albums, a.sourceKey, "album");
      db.prepare("INSERT INTO albums (identity_id, title, sort_title, album_artist_id, release_year, release_date_start, release_date_end, release_date_precision, added_at, artwork_uri, track_count, catalogue_revision) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(id, a.title, a.title, a.albumArtistKey ? required(artists, a.albumArtistKey, "artist") : null, a.releaseYear ?? null, a.releaseYear ? String(a.releaseYear) : null, a.releaseYear ? `${a.releaseYear}-12-31` : null, a.releaseYear ? "year" : null, publishedAddedAt(id, a.addedAt), a.artworkUri ?? null, tracksPerAlbum.get(a.sourceKey) ?? 0, revision);
      for (const genreKey of a.genreKeys ?? []) db.prepare("INSERT INTO album_genres VALUES (?, ?)").run(id, required(genres, genreKey, "genre"));
      db.prepare("INSERT INTO catalogue_fts VALUES (?, 'album', ?, ?)").run(id, a.title, a.albumArtistKey ? snapshot.artists.find(x => x.sourceKey === a.albumArtistKey)?.name ?? "" : "");
    }
    for (const t of snapshot.tracks) {
      const id = required(tracks, t.sourceKey, "track");
      db.prepare("INSERT INTO tracks (identity_id, album_id, title, disc_number, track_number, duration_seconds, playable_ref, added_at, catalogue_revision, source_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(id, required(albums, t.albumKey, "album"), t.title, t.discNumber ?? null, t.trackNumber ?? null, t.durationSeconds ?? null, t.playableRef, publishedAddedAt(id, t.addedAt), revision, t.sourceOrder ?? null);
      const albumArtist = albumArtistByKey.get(t.albumKey);
      const keys = t.artistKeys ?? (albumArtist ? [albumArtist] : []);
      for (const [position, key] of keys.entries()) db.prepare("INSERT INTO track_artists VALUES (?, ?, ?)").run(id, required(artists, key, "artist"), position);
      for (const key of t.genreKeys ?? []) db.prepare("INSERT INTO track_genres VALUES (?, ?)").run(id, required(genres, key, "genre"));
      db.prepare("INSERT INTO catalogue_fts VALUES (?, 'track', ?, ?)").run(id, t.title, keys.map(key => artistsByKey.get(key) ?? "").join(" "));
    }
    db.prepare("UPDATE source_references SET status='missing' WHERE provider_id = ? AND last_seen_revision <> ?").run(providerId, revision);
    db.prepare("UPDATE identities SET tombstoned_at = ? WHERE identity_id IN (SELECT identity_id FROM source_references WHERE provider_id = ? AND status='missing')").run(deps.clock.now().toISOString(), providerId);
    db.prepare("UPDATE identities SET tombstoned_at = NULL WHERE identity_id IN (SELECT identity_id FROM source_references WHERE provider_id = ? AND status='active')").run(providerId);
    db.prepare("UPDATE catalogue_revisions SET status='published' WHERE revision = ?").run(revision);
    db.prepare("DELETE FROM catalogue_revisions WHERE status='published' AND revision <> ?").run(revision);
  });
}
