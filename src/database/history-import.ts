import type { SqlDatabase } from "./driver";
import { normalizeQueryText } from "../domain/query/normalize-text";
import type { HistoryRecord } from "../providers/lastfm/lastfm-client";
import { rebuildListeningStats } from "./listening-stats";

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
      const counts = { imported: 0, matched: 0, unmatched: 0 };
      const insert = db.prepare(`INSERT INTO listening_observations
        (id,source,source_event_key,artist_name,album_name,track_name,mbid,started_at,provenance_json,imported_at)
        VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(source,source_event_key) DO NOTHING`);
      for (const record of batch.records) {
        const inserted = insert.run(deps.idGenerator(), providerName === "lastfm" ? "lastfm" : "file_import", record.sourceEventKey, record.artist, record.album, record.track, record.mbid, record.startedAt, JSON.stringify({ provider: providerName }), now).changes;
        const found = db.prepare("SELECT id FROM listening_observations WHERE source=? AND source_event_key=?").get(providerName === "lastfm" ? "lastfm" : "file_import", record.sourceEventKey);
        if (typeof found?.id !== "string") throw new Error("Inserted listening observation could not be retrieved");
        const observation = found.id;
        if (db.prepare("SELECT 1 FROM event_observations WHERE observation_id=?").get(observation)) continue;
        const match = matchObservationToTrack(db, record);
        const eventId = deps.idGenerator();
        db.prepare("INSERT INTO listening_events(id,matched_track_id,status,started_at,match_evidence,created_at) VALUES(?,?,?,?,?,?)").run(eventId, match.trackId, match.status, record.startedAt, match.evidence, now);
        db.prepare("INSERT INTO event_observations(observation_id,event_id) VALUES(?,?)").run(observation, eventId);
        if (Number(inserted) > 0) {
          counts.imported++;
          if (match.status === "matched") counts.matched++;
          else counts.unmatched++;
        }
      }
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
