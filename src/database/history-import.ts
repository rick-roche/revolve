import { z } from "zod";
import type { SqlDatabase } from "./driver";
import { normalizeQueryText } from "../domain/query/normalize-text";
import type { HistoryRecord } from "../providers/lastfm/lastfm-client";
import type { LastFmWindowContinuation } from "../providers/lastfm/sync-window";
import { rebuildListeningStats } from "./listening-stats";

const continuationSchema = z.object({
  from: z.number().int().nonnegative(),
  to: z.number().int().nonnegative(),
  nextPage: z.number().int().min(2),
  totalPages: z.number().int().min(2),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative(),
});

function parseStoredContinuation(raw: unknown): LastFmWindowContinuation | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = continuationSchema.safeParse(JSON.parse(raw));
    return parsed.success && parsed.data.totalPages >= parsed.data.nextPage ? parsed.data : null;
  } catch {
    return null;
  }
}

function matchObservationToTrack(db: SqlDatabase, obs: { artist: string; album?: string | null; track: string }): { status: "matched" | "unresolved"; trackId: string | null; evidence: string } {
  const artist = normalizeQueryText(obs.artist), album = obs.album ? normalizeQueryText(obs.album) : null, track = normalizeQueryText(obs.track);
  if (album) {
    const rows = db.prepare(`SELECT t.identity_id AS id FROM tracks t JOIN albums al ON al.identity_id=t.album_id
      JOIN track_artists ta ON ta.track_id=t.identity_id JOIN artists ar ON ar.identity_id=ta.artist_id
      JOIN identities i ON i.identity_id=t.identity_id WHERE i.tombstoned_at IS NULL
      AND t.query_title=? AND al.query_title=? AND ar.query_title=?`).all(track, album, artist);
    if (rows.length === 1) return { status: "matched", trackId: String(rows[0]!.id), evidence: "unique_artist_album_track" };
  }
  const rows = db.prepare(`SELECT DISTINCT t.identity_id AS id FROM tracks t JOIN track_artists ta ON ta.track_id=t.identity_id
    JOIN artists ar ON ar.identity_id=ta.artist_id JOIN identities i ON i.identity_id=t.identity_id
    WHERE i.tombstoned_at IS NULL AND t.query_title=? AND ar.query_title=?`).all(track, artist);
  return rows.length === 1 ? { status: "matched", trackId: String(rows[0]!.id), evidence: "unique_artist_track" } : { status: "unresolved", trackId: null, evidence: "unresolved_or_ambiguous" };
}

export function reconcileUnresolvedListeningHistory(db: SqlDatabase): number {
  const changed = db.transaction(() => {
    const rows = db.prepare(`SELECT e.id, o.artist_name, o.album_name, o.track_name
      FROM listening_events e JOIN event_observations eo ON eo.event_id=e.id
      JOIN listening_observations o ON o.id=eo.observation_id
      WHERE e.status='unresolved' GROUP BY e.id`).all();
    let count = 0;
    for (const row of rows) {
      const match = matchObservationToTrack(db, { artist: String(row.artist_name), album: typeof row.album_name === "string" ? row.album_name : null, track: String(row.track_name) });
      if (match.status !== "matched") continue;
      db.prepare("UPDATE listening_events SET status='matched',matched_track_id=?,match_evidence=? WHERE id=? AND status='unresolved'")
        .run(match.trackId, match.evidence, String(row.id));
      count++;
    }
    if (count > 0) rebuildListeningStats(db, true);
    return count;
  });
  return changed;
}

export async function importHistoryBatches(db: SqlDatabase, providerName: string, fetchBatch: (page: number, checkpoint: string | null) => Promise<{ records: HistoryRecord[]; nextCheckpoint: string | null; hasMore: boolean }>, deps: { idGenerator: () => string; clock: { now(): Date } }): Promise<{ imported: number; matched: number; unmatched: number }> {
  const totals = { imported:  0, matched: 0, unmatched: 0 };
  const checkpoint = (): string | null => {
    const value = db.prepare("SELECT checkpoint FROM sync_state WHERE provider=?").get(providerName)?.checkpoint;
    return typeof value === "string" ? value : null;
  };
  let page = Number(checkpoint() ?? 0) + 1;
  try {
  for (;;) {
    const batch = await fetchBatch(page, checkpoint());
    const counts = db.transaction(() => {
      const now = deps.clock.now().toISOString();
      const counts = insertObservationRecords(db, providerName === "lastfm" ? "lastfm" : "file_import", providerName, batch.records, now, deps.idGenerator);
      db.prepare(`INSERT INTO sync_state(provider,checkpoint,last_synced_at,status,updated_at) VALUES(?,?,?,'complete',?)
        ON CONFLICT(provider) DO UPDATE SET checkpoint=excluded.checkpoint,last_synced_at=excluded.last_synced_at,status=excluded.status,updated_at=excluded.updated_at`).run(providerName, batch.nextCheckpoint, now, now);
      return counts;
    });
    totals.imported += counts.imported;
    totals.matched += counts.matched;
    totals.unmatched += counts.unmatched;
    if (!batch.hasMore) return totals;
    page++;
  }
  } finally {
    if (totals.imported > 0) rebuildListeningStats(db);
  }
}

function insertObservationRecords(db: SqlDatabase, source: string, providerName: string, records: readonly HistoryRecord[], now: string, idGenerator: () => string): { imported: number; matched: number; unmatched: number } {
  const counts = { imported: 0, matched: 0, unmatched: 0 };
  const insert = db.prepare(`INSERT INTO listening_observations
    (id,source,source_event_key,artist_name,album_name,track_name,mbid,started_at,provenance_json,imported_at)
    VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(source,source_event_key) DO NOTHING`);
  for (const record of records) {
    const inserted = insert.run(idGenerator(), source, record.sourceEventKey, record.artist, record.album, record.track, record.mbid, record.startedAt, JSON.stringify({ provider: providerName }), now).changes;
    const found = db.prepare("SELECT id FROM listening_observations WHERE source=? AND source_event_key=?").get(source, record.sourceEventKey);
    if (typeof found?.id !== "string") throw new Error("Inserted listening observation could not be retrieved");
    if (db.prepare("SELECT 1 FROM event_observations WHERE observation_id=?").get(found.id)) continue;
    const match = matchObservationToTrack(db, record);
    const eventId = idGenerator();
    db.prepare("INSERT INTO listening_events(id,matched_track_id,status,started_at,match_evidence,created_at) VALUES(?,?,?,?,?,?)").run(eventId, match.trackId, match.status, record.startedAt, match.evidence, now);
    db.prepare("INSERT INTO event_observations(observation_id,event_id) VALUES(?,?)").run(found.id, eventId);
    if (Number(inserted) > 0) { counts.imported++; if (match.status === "matched") counts.matched++; else counts.unmatched++; }
  }
  return counts;
}

export type LastFmSyncStatus = {
  lastSyncedAt: string | null;
  status: string | null;
  matchedCount: number;
  unmatchedCount: number;
  totalObservations: number;
  portableObservations: number;
  updatedAt: string | null;
  continuation?: LastFmWindowContinuation | null;
};

export type UnmatchedLastFmTrack = { artist: string; album: string | null; track: string; plays: number };

export function listUnmatchedLastFmTracks(db: SqlDatabase, limit = 15): UnmatchedLastFmTrack[] {
  return db.prepare(`SELECT o.artist_name AS artist, o.album_name AS album, o.track_name AS track, COUNT(*) AS plays
    FROM listening_observations o JOIN event_observations eo ON eo.observation_id = o.id
    JOIN listening_events e ON e.id = eo.event_id
    WHERE o.source = 'lastfm' AND e.status = 'unresolved'
    GROUP BY o.artist_name, o.album_name, o.track_name
    ORDER BY plays DESC, o.artist_name ASC, o.track_name ASC LIMIT ?`).all(limit).map(row => ({
      artist: String(row.artist), album: typeof row.album === "string" ? row.album : null,
      track: String(row.track), plays: Number(row.plays),
    }));
}

export function listLastFmObservationsInWindow(db: SqlDatabase, fromSec: number, toSec: number): HistoryRecord[] {
  const fromIso = new Date(fromSec * 1000).toISOString();
  const toIso = new Date(toSec * 1000).toISOString();
  return db.prepare(`SELECT source_event_key, artist_name, album_name, track_name, mbid, started_at
    FROM listening_observations
    WHERE source = 'lastfm' AND started_at >= ? AND started_at <= ?
    ORDER BY started_at DESC, source_event_key ASC`).all(fromIso, toIso).map(row => ({
      sourceEventKey: String(row.source_event_key),
      artist: String(row.artist_name),
      album: typeof row.album_name === "string" ? row.album_name : null,
      track: String(row.track_name),
      mbid: typeof row.mbid === "string" ? row.mbid : null,
      startedAt: String(row.started_at),
    }));
}

export function clearLastFmCheckpoint(db: SqlDatabase): void {
  db.prepare("UPDATE sync_state SET checkpoint = NULL WHERE provider = 'lastfm'").run();
}

export function getLastFmSyncStatus(db: SqlDatabase): LastFmSyncStatus {
  const row = db.prepare("SELECT checkpoint,last_synced_at,status,matched_count,unmatched_count,updated_at FROM sync_state WHERE provider='lastfm'").get();
  const total = db.prepare("SELECT COUNT(*) AS total FROM listening_observations WHERE source='lastfm'").get();
  const portable = db.prepare("SELECT COUNT(*) AS total FROM listening_observations WHERE source='file_import'").get();
  return {
    lastSyncedAt: typeof row?.last_synced_at === "string" ? row.last_synced_at : null,
    status: typeof row?.status === "string" ? row.status : null,
    matchedCount: Number(row?.matched_count ?? 0),
    unmatchedCount: Number(row?.unmatched_count ?? 0),
    totalObservations: Number(total?.total ?? 0),
    portableObservations: Number(portable?.total ?? 0),
    updatedAt: typeof row?.updated_at === "string" ? row.updated_at : null,
    continuation: parseStoredContinuation(row?.checkpoint),
  };
}

export function commitLastFmWindow(db: SqlDatabase, records: readonly HistoryRecord[], options: { advancementTimestampIso: string | null; status: "complete" | "incomplete"; checkpoint?: string | null }, deps: { idGenerator: () => string; clock: { now(): Date } }): { imported: number; matched: number; unmatched: number } {
  const now = deps.clock.now().toISOString();
  const checkpoint = options.status === "incomplete" ? (options.checkpoint ?? null) : null;
  const counts = db.transaction(() => {
    const imported = insertObservationRecords(db, "lastfm", "lastfm", records, now, deps.idGenerator);
    const totals = db.prepare(`SELECT COUNT(DISTINCT CASE WHEN e.status='matched' THEN o.id END) AS matched,
      COUNT(DISTINCT CASE WHEN e.status!='matched' THEN o.id END) AS unmatched
      FROM listening_observations o JOIN event_observations eo ON eo.observation_id=o.id
      JOIN listening_events e ON e.id=eo.event_id WHERE o.source='lastfm'`).get();
    db.prepare(`INSERT INTO sync_state(provider,checkpoint,last_synced_at,status,matched_count,unmatched_count,updated_at)
      VALUES('lastfm',?,?,?,?,?,?) ON CONFLICT(provider) DO UPDATE SET checkpoint=excluded.checkpoint,
      last_synced_at=CASE WHEN excluded.last_synced_at IS NULL THEN sync_state.last_synced_at ELSE excluded.last_synced_at END,
      status=excluded.status,matched_count=excluded.matched_count,unmatched_count=excluded.unmatched_count,updated_at=excluded.updated_at`)
      .run(checkpoint, options.advancementTimestampIso, options.status, Number(totals?.matched ?? 0), Number(totals?.unmatched ?? 0), now);
    return { ...imported, matched: Number(totals?.matched ?? 0), unmatched: Number(totals?.unmatched ?? 0) };
  });
  if (counts.imported > 0) rebuildListeningStats(db);
  return counts;
}
