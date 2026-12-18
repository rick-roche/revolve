import type { Clock } from "../contracts/common";
import type { SqlDatabase } from "./driver";

export interface CatalogueSnapshot {
  artists: readonly { sourceKey: string; name: string; sortName?: string; artworkUri?: string }[];
  genres: readonly { sourceKey: string; name: string }[];
  albums: readonly { sourceKey: string; title: string; albumArtistKey?: string; genreKeys?: readonly string[]; releaseYear?: number; artworkUri?: string; addedAt?: string }[];
  tracks: readonly { sourceKey: string; albumKey: string; title: string; discNumber?: number; trackNumber?: number; durationSeconds?: number; playableRef: string; addedAt?: string }[];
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
  db.transaction(() => {
    const tables = ["staging_artists", "staging_genres", "staging_albums", "staging_tracks", "staging_album_genres"] as const;
    for (const table of tables) db.prepare(`DELETE FROM ${table} WHERE provider_id = ? AND revision = ?`).run(providerId, revision);
    db.prepare("INSERT INTO catalogue_revisions VALUES (?, ?, ?, ?, ?, ?, ?)").run(revision, providerId, deps.clock.now().toISOString(), snapshot.tracks.length, snapshot.albums.length, snapshot.artists.length, "staging");
    const identity = (type: string, key: string, name: string): string => {
      const prior = db.prepare("SELECT identity_id FROM source_references WHERE provider_id = ? AND source_key = ?").get(providerId, key);
      const id = typeof prior?.identity_id === "string" ? prior.identity_id : deps.idGenerator();
      db.prepare("INSERT OR IGNORE INTO identities (identity_id, entity_type, created_at, canonical_name) VALUES (?, ?, ?, ?)").run(id, type, deps.clock.now().toISOString(), name);
      db.prepare("INSERT INTO source_references (provider_id, source_key, identity_id, last_seen_revision, status) VALUES (?, ?, ?, ?, 'active') ON CONFLICT(provider_id, source_key) DO UPDATE SET last_seen_revision=excluded.last_seen_revision, status='active'").run(providerId, key, id, revision);
      return id;
    };
    const artists = new Map(snapshot.artists.map(x => [x.sourceKey, identity("artist", x.sourceKey, x.name)]));
    const genres = new Map(snapshot.genres.map(x => [x.sourceKey, identity("genre", x.sourceKey, x.name)]));
    const albums = new Map(snapshot.albums.map(x => [x.sourceKey, identity("album", x.sourceKey, x.title)]));
    const tracks = new Map(snapshot.tracks.map(x => [x.sourceKey, identity("track", x.sourceKey, x.title)]));
    db.prepare("DELETE FROM catalogue_fts").run();
    db.prepare("DELETE FROM track_artists").run();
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
    for (const g of snapshot.genres) db.prepare("INSERT INTO genres VALUES (?, ?, ?)").run(required(genres, g.sourceKey, "genre"), g.name, revision);
    for (const a of snapshot.albums) {
      const id = required(albums, a.sourceKey, "album");
      db.prepare("INSERT INTO albums (identity_id, title, sort_title, album_artist_id, release_year, release_date_start, release_date_end, release_date_precision, added_at, artwork_uri, track_count, catalogue_revision) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(id, a.title, a.title, a.albumArtistKey ? required(artists, a.albumArtistKey, "artist") : null, a.releaseYear ?? null, a.releaseYear ? String(a.releaseYear) : null, a.releaseYear ? `${a.releaseYear}-12-31` : null, a.releaseYear ? "year" : null, a.addedAt ?? null, a.artworkUri ?? null, snapshot.tracks.filter(t => t.albumKey === a.sourceKey).length, revision);
      for (const genreKey of a.genreKeys ?? []) db.prepare("INSERT INTO album_genres VALUES (?, ?)").run(id, required(genres, genreKey, "genre"));
      db.prepare("INSERT INTO catalogue_fts VALUES (?, 'album', ?, ?)").run(id, a.title, a.albumArtistKey ? snapshot.artists.find(x => x.sourceKey === a.albumArtistKey)?.name ?? "" : "");
    }
    for (const t of snapshot.tracks) {
      const id = required(tracks, t.sourceKey, "track");
      db.prepare("INSERT INTO tracks VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(id, required(albums, t.albumKey, "album"), t.title, t.discNumber ?? null, t.trackNumber ?? null, t.durationSeconds ?? null, t.playableRef, t.addedAt ?? null, revision);
      const albumArtist = snapshot.albums.find(x => x.sourceKey === t.albumKey)?.albumArtistKey;
      if (albumArtist) db.prepare("INSERT INTO track_artists VALUES (?, ?, 0)").run(id, required(artists, albumArtist, "artist"));
      db.prepare("INSERT INTO catalogue_fts VALUES (?, 'track', ?, ?)").run(id, t.title, albumArtist ? snapshot.artists.find(x => x.sourceKey === albumArtist)?.name ?? "" : "");
    }
    db.prepare("UPDATE source_references SET status='missing' WHERE provider_id = ? AND last_seen_revision <> ?").run(providerId, revision);
    db.prepare("UPDATE identities SET tombstoned_at = ? WHERE identity_id IN (SELECT identity_id FROM source_references WHERE provider_id = ? AND status='missing')").run(deps.clock.now().toISOString(), providerId);
    db.prepare("UPDATE identities SET tombstoned_at = NULL WHERE identity_id IN (SELECT identity_id FROM source_references WHERE provider_id = ? AND status='active')").run(providerId);
    db.prepare("UPDATE catalogue_revisions SET status='published' WHERE revision = ?").run(revision);
    db.prepare("DELETE FROM catalogue_revisions WHERE status='published' AND revision <> ?").run(revision);
  });
}
