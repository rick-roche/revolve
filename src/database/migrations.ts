import type { SqlDatabase } from "./driver";
import { normalizeQueryText } from "../domain/query/normalize-text";
import { hashQueryIdentity } from "../domain/query/ranking";
import { normalizeCatalogueSearchText } from "../domain/query/normalize-catalogue-search";

const migrations: { version: number; name: string; sql: string; backfill?(db: SqlDatabase): void }[] = [{
  version: 1,
  name: "001_initial_schema",
  sql: `
    CREATE TABLE identities (identity_id TEXT PRIMARY KEY, entity_type TEXT NOT NULL CHECK(entity_type IN ('album','artist','track','genre')), created_at TEXT NOT NULL, tombstoned_at TEXT, canonical_name TEXT NOT NULL);
    CREATE TABLE source_references (provider_id TEXT NOT NULL, source_key TEXT NOT NULL, identity_id TEXT NOT NULL REFERENCES identities(identity_id), last_seen_revision TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('active','missing','ambiguous')), PRIMARY KEY(provider_id, source_key));
    CREATE TABLE favourites (identity_id TEXT PRIMARY KEY REFERENCES identities(identity_id), created_at TEXT NOT NULL);
    CREATE TABLE listening_history (id TEXT PRIMARY KEY, identity_id TEXT NOT NULL REFERENCES identities(identity_id), source TEXT NOT NULL CHECK(source IN ('observed','lastfm')), played_at TEXT NOT NULL, dedupe_key TEXT NOT NULL UNIQUE);
    CREATE TABLE playlists (id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('static','smart')), name TEXT NOT NULL, query_json TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE playlist_items (playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE, item_id TEXT NOT NULL, position INTEGER NOT NULL, PRIMARY KEY(playlist_id, position));
    CREATE TABLE home_sections (id TEXT PRIMARY KEY, position INTEGER NOT NULL, title TEXT NOT NULL, query_json TEXT NOT NULL, seed TEXT NOT NULL, limit_count INTEGER NOT NULL, enabled INTEGER NOT NULL CHECK(enabled IN (0,1)));
    CREATE TABLE app_settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE catalogue_revisions (revision TEXT PRIMARY KEY, provider_id TEXT NOT NULL, published_at TEXT NOT NULL, track_count INTEGER NOT NULL, album_count INTEGER NOT NULL, artist_count INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('staging','published')));
    CREATE TABLE artists (identity_id TEXT PRIMARY KEY REFERENCES identities(identity_id), name TEXT NOT NULL, sort_name TEXT NOT NULL, artwork_uri TEXT, catalogue_revision TEXT NOT NULL);
    CREATE TABLE genres (identity_id TEXT PRIMARY KEY REFERENCES identities(identity_id), name TEXT NOT NULL, catalogue_revision TEXT NOT NULL);
    CREATE TABLE albums (identity_id TEXT PRIMARY KEY REFERENCES identities(identity_id), title TEXT NOT NULL, sort_title TEXT NOT NULL, album_artist_id TEXT REFERENCES identities(identity_id), release_year INTEGER, release_date_start TEXT, release_date_end TEXT, release_date_precision TEXT, added_at TEXT, artwork_uri TEXT, track_count INTEGER NOT NULL, catalogue_revision TEXT NOT NULL);
    CREATE TABLE tracks (identity_id TEXT PRIMARY KEY REFERENCES identities(identity_id), album_id TEXT NOT NULL REFERENCES identities(identity_id), title TEXT NOT NULL, disc_number INTEGER, track_number INTEGER, duration_seconds REAL, playable_ref TEXT NOT NULL, added_at TEXT, catalogue_revision TEXT NOT NULL);
    CREATE TABLE track_artists (track_id TEXT NOT NULL REFERENCES identities(identity_id), artist_id TEXT NOT NULL REFERENCES identities(identity_id), position INTEGER NOT NULL, PRIMARY KEY(track_id, artist_id));
    CREATE TABLE album_genres (album_id TEXT NOT NULL REFERENCES identities(identity_id), genre_id TEXT NOT NULL REFERENCES identities(identity_id), PRIMARY KEY(album_id, genre_id));
    CREATE TABLE staging_artists (provider_id TEXT NOT NULL, revision TEXT NOT NULL, source_key TEXT NOT NULL, name TEXT NOT NULL, sort_name TEXT, artwork_uri TEXT, PRIMARY KEY(provider_id, revision, source_key));
    CREATE TABLE staging_genres (provider_id TEXT NOT NULL, revision TEXT NOT NULL, source_key TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY(provider_id, revision, source_key));
    CREATE TABLE staging_albums (provider_id TEXT NOT NULL, revision TEXT NOT NULL, source_key TEXT NOT NULL, title TEXT NOT NULL, album_artist_key TEXT, release_year INTEGER, artwork_uri TEXT, added_at TEXT, PRIMARY KEY(provider_id, revision, source_key));
    CREATE TABLE staging_tracks (provider_id TEXT NOT NULL, revision TEXT NOT NULL, source_key TEXT NOT NULL, album_key TEXT NOT NULL, title TEXT NOT NULL, disc_number INTEGER, track_number INTEGER, duration_seconds REAL, playable_ref TEXT NOT NULL, added_at TEXT, PRIMARY KEY(provider_id, revision, source_key));
    CREATE TABLE staging_album_genres (provider_id TEXT NOT NULL, revision TEXT NOT NULL, album_key TEXT NOT NULL, genre_key TEXT NOT NULL, PRIMARY KEY(provider_id, revision, album_key, genre_key));
    CREATE VIRTUAL TABLE catalogue_fts USING fts5(identity_id UNINDEXED, entity_type UNINDEXED, title, artist, tokenize='unicode61 remove_diacritics 2');
    CREATE INDEX source_references_identity_idx ON source_references(identity_id);
  `,
}, {
  version: 2,
  name: "002_query_stats_and_edition_dates",
  sql: `
    ALTER TABLE albums ADD COLUMN edition_release_date_start TEXT;
    ALTER TABLE albums ADD COLUMN edition_release_date_end TEXT;
    ALTER TABLE albums ADD COLUMN edition_release_date_precision TEXT;
    ALTER TABLE staging_albums ADD COLUMN edition_release_date_start TEXT;
    ALTER TABLE staging_albums ADD COLUMN edition_release_date_end TEXT;
    ALTER TABLE staging_albums ADD COLUMN edition_release_date_precision TEXT;
    CREATE TABLE listening_stats (identity_id TEXT PRIMARY KEY REFERENCES identities(identity_id) ON DELETE CASCADE, play_count INTEGER NOT NULL DEFAULT 0, last_played_at TEXT);
    CREATE INDEX listening_stats_play_count_idx ON listening_stats(play_count);
    CREATE INDEX listening_stats_last_played_at_idx ON listening_stats(last_played_at);
    CREATE TABLE track_genres (track_id TEXT NOT NULL REFERENCES tracks(identity_id) ON DELETE CASCADE, genre_id TEXT NOT NULL REFERENCES genres(identity_id) ON DELETE CASCADE, PRIMARY KEY (track_id, genre_id));
    CREATE INDEX albums_added_at_idx ON albums(added_at);
    CREATE INDEX albums_release_year_idx ON albums(release_year);
    CREATE INDEX albums_release_date_idx ON albums(release_date_start, release_date_end);
    CREATE INDEX tracks_album_disc_track_idx ON tracks(album_id, disc_number, track_number);
    CREATE INDEX tracks_duration_seconds_idx ON tracks(duration_seconds);
  `,
}, {
  version: 3,
  name: "003_track_order_and_search_genres",
  sql: `
    ALTER TABLE tracks ADD COLUMN source_order INTEGER;
    CREATE INDEX tracks_album_source_order_idx ON tracks(album_id, source_order);
    INSERT INTO catalogue_fts (identity_id, entity_type, title, artist)
      SELECT identity_id, 'genre', name, '' FROM genres;
  `,
}, {
  version: 4,
  name: "004_catalogue_addition_dates",
  sql: `
    ALTER TABLE identities ADD COLUMN added_at TEXT;
    ALTER TABLE identities ADD COLUMN added_at_source TEXT CHECK(added_at_source IN ('inferred','imported'));
    WITH existing_dates AS (
      SELECT identity_id, added_at FROM albums WHERE added_at IS NOT NULL
      UNION ALL SELECT identity_id, added_at FROM tracks WHERE added_at IS NOT NULL
    )
    UPDATE identities
      SET added_at = existing_dates.added_at, added_at_source = 'imported'
      FROM existing_dates WHERE identities.identity_id = existing_dates.identity_id;
  `,
}, {
  version: 5,
  name: "005_query_text_and_relationship_index",
  sql: `
    ALTER TABLE artists ADD COLUMN query_title TEXT;
    ALTER TABLE albums ADD COLUMN query_title TEXT;
    ALTER TABLE tracks ADD COLUMN query_title TEXT;
    ALTER TABLE identities ADD COLUMN query_rank INTEGER;
    CREATE INDEX track_artists_artist_idx ON track_artists(artist_id, track_id);
  `,
  backfill(db) {
    const updateRank = db.prepare("UPDATE identities SET query_rank = ? WHERE identity_id = ?");
    for (const { identity_id: id } of db.prepare("SELECT identity_id FROM identities").all()) {
      if (typeof id !== "string") throw new Error("Invalid catalogue identity during query rank backfill");
      updateRank.run(hashQueryIdentity(id), id);
    }
    for (const [table, titleColumn] of [["artists", "name"], ["albums", "title"], ["tracks", "title"]]) {
      const update = db.prepare(`UPDATE ${table} SET query_title = ? WHERE identity_id = ?`);
      for (const row of db.prepare(`SELECT identity_id, ${titleColumn} AS title FROM ${table}`).all()) {
        if (typeof row.identity_id !== "string" || typeof row.title !== "string") {
          throw new Error(`Invalid catalogue row while normalizing ${table} titles`);
        }
        update.run(normalizeQueryText(row.title), row.identity_id);
      }
    }
  },
}, {
  version: 6,
  name: "006_home_section_refresh",
  sql: "ALTER TABLE home_sections ADD COLUMN refresh_counter INTEGER NOT NULL DEFAULT 0;",
}, {
  version: 7,
  name: "007_listening_history_import",
  sql: `
    CREATE TABLE listening_observations (
      id TEXT PRIMARY KEY, source TEXT NOT NULL CHECK(source IN ('lastfm','file_import','observed')),
      source_event_key TEXT NOT NULL, artist_name TEXT NOT NULL, album_name TEXT,
      track_name TEXT NOT NULL, mbid TEXT, started_at TEXT NOT NULL, provenance_json TEXT NOT NULL,
      imported_at TEXT NOT NULL, UNIQUE(source, source_event_key)
    );
    CREATE TABLE listening_events (
      id TEXT PRIMARY KEY, matched_track_id TEXT REFERENCES identities(identity_id),
      status TEXT NOT NULL CHECK(status IN ('matched','unresolved','ambiguous_duplicate')),
      started_at TEXT NOT NULL, match_evidence TEXT, created_at TEXT NOT NULL
    );
    CREATE TABLE event_observations (
      observation_id TEXT PRIMARY KEY REFERENCES listening_observations(id) ON DELETE CASCADE,
      event_id TEXT NOT NULL REFERENCES listening_events(id) ON DELETE CASCADE
    );
    CREATE TABLE sync_state (
      provider TEXT PRIMARY KEY, checkpoint TEXT, last_synced_at TEXT,
      status TEXT NOT NULL, matched_count INTEGER NOT NULL DEFAULT 0,
      unmatched_count INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL
    );
    CREATE INDEX listening_events_track_started_idx ON listening_events(matched_track_id, started_at);
    CREATE INDEX listening_observations_started_idx ON listening_observations(started_at);
  `,
}, {
  version: 8,
  name: "008_metadata_enrichment",
  sql: `
    CREATE TABLE enrichment_cache (
      entity_id TEXT NOT NULL REFERENCES identities(identity_id) ON DELETE CASCADE,
      field TEXT NOT NULL, provider TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('matched','negative','ambiguous')),
      value TEXT, precision TEXT CHECK(precision IN ('year','month','day')),
      confidence REAL, evidence_json TEXT, fetched_at TEXT NOT NULL, expires_at TEXT NOT NULL,
      PRIMARY KEY(entity_id, field, provider)
    );
    CREATE TABLE metadata_overrides (
      entity_id TEXT NOT NULL REFERENCES identities(identity_id) ON DELETE CASCADE,
      field TEXT NOT NULL, value TEXT NOT NULL,
      precision TEXT CHECK(precision IN ('year','month','day')), updated_at TEXT NOT NULL,
      PRIMARY KEY(entity_id, field)
    );
    CREATE TABLE enrichment_jobs (
      entity_id TEXT NOT NULL REFERENCES identities(identity_id) ON DELETE CASCADE,
      provider TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','completed','failed','cancelled')),
      attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT, last_error TEXT, updated_at TEXT NOT NULL,
      PRIMARY KEY(entity_id, provider)
    );
  `,
}, {
  version: 9,
  name: "009_listening_sessions",
  sql: `
    CREATE TABLE listening_sessions (
      id TEXT PRIMARY KEY, target_id TEXT NOT NULL, origin_query_json TEXT, seed TEXT,
      expected_queue_fingerprint TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('active','external','modified','ended')),
      album_order_guaranteed INTEGER NOT NULL CHECK(album_order_guaranteed IN (0,1)),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE INDEX listening_sessions_target_status_idx ON listening_sessions(target_id, status);
  `,
}, {
  version: 10,
  name: "010_normalized_catalogue_search",
  sql: "",
  backfill(db) {
    const update = db.prepare("UPDATE catalogue_fts SET title=?, artist=? WHERE rowid=?");
    for (const row of db.prepare("SELECT rowid, title, artist FROM catalogue_fts").all()) {
      if (typeof row.rowid !== "number" || typeof row.title !== "string" || typeof row.artist !== "string") {
        throw new Error("Invalid FTS row during catalogue search normalization");
      }
      update.run(`${row.title} ${normalizeCatalogueSearchText(row.title)}`, `${row.artist} ${normalizeCatalogueSearchText(row.artist)}`, row.rowid);
    }
  },
}, {
  version: 11,
  name: "011_record_labels",
  sql: `
    CREATE TABLE labels (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      normalized_name TEXT NOT NULL UNIQUE,
      query_rank INTEGER NOT NULL
    );
    CREATE TABLE album_labels (
      album_id TEXT NOT NULL REFERENCES identities(identity_id) ON DELETE CASCADE,
      label_id TEXT NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
      source TEXT NOT NULL CHECK(source IN ('musicbrainz','manual','catalogue')),
      PRIMARY KEY(album_id, label_id)
    );
    CREATE INDEX album_labels_label_idx ON album_labels(label_id, album_id);
  `,
}, {
  version: 12,
  name: "012_random_labels_home_section",
  sql: "",
  backfill(db) {
    if (!db.prepare("SELECT id FROM home_sections LIMIT 1").get() || db.prepare("SELECT id FROM home_sections WHERE id='random-labels'").get()) return;
    const randomArtists = db.prepare("SELECT position FROM home_sections WHERE id='random-artists'").get();
    const max = db.prepare("SELECT MAX(position) AS position FROM home_sections").get()?.position;
    if (typeof max !== "number") throw new Error("Invalid home section position");
    const position = typeof randomArtists?.position === "number" ? randomArtists.position + 1 : max + 1;
    db.prepare("UPDATE home_sections SET position=position+1 WHERE position>=?").run(position);
    const query = JSON.stringify({ version: 1, entity: "label", filter: null, orderBy: [{ field: "random", direction: "asc" }] });
    db.prepare("INSERT INTO home_sections (id,position,title,query_json,seed,limit_count,enabled,refresh_counter) VALUES (?,?,?,?,?,12,1,0)").run("random-labels", position, "Random labels", query, "");
  },
}];

export function migrate(db: SqlDatabase): void {
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)");
  for (const migration of migrations) {
    if (db.prepare("SELECT version FROM schema_migrations WHERE version = ?").get(migration.version)) continue;
    db.transaction(() => {
      db.exec(migration.sql);
      migration.backfill?.(db);
      db.prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)").run(migration.version, migration.name, new Date().toISOString());
    });
  }
}
