import type { SqlDatabase } from "./driver";

export function recordObservedPlay(db: SqlDatabase, input: { trackId: string; startedAt: string; instanceKey: string; targetId: string }, deps: { clock: { now(): Date }; idGenerator(): string }): { status: "linked_existing" | "created" | "ambiguous_held" | "duplicate_ignored"; eventId: string } {
  const result = db.transaction<{ status: "linked_existing" | "created" | "ambiguous_held" | "duplicate_ignored"; eventId: string }>(() => {
    const track = db.prepare(`SELECT t.title, al.title AS album, GROUP_CONCAT(ar.name, ', ') AS artist
      FROM tracks t JOIN albums al ON al.identity_id=t.album_id
      LEFT JOIN track_artists ta ON ta.track_id=t.identity_id LEFT JOIN artists ar ON ar.identity_id=ta.artist_id
      WHERE t.identity_id=? GROUP BY t.identity_id`).get(input.trackId);
    if (!track) throw new Error("Observed track does not exist.");
    const id = deps.idGenerator(), now = deps.clock.now().toISOString();
    db.prepare(`INSERT INTO listening_observations(id,source,source_event_key,artist_name,album_name,track_name,mbid,started_at,provenance_json,imported_at)
      VALUES(?,'observed',?,?,?,?,NULL,?,?,?) ON CONFLICT(source,source_event_key) DO NOTHING`)
      .run(id, input.instanceKey, String(track.artist ?? ""), String(track.album), String(track.title), input.startedAt, JSON.stringify({ targetId: input.targetId }), now);
    const observation = db.prepare("SELECT id FROM listening_observations WHERE source='observed' AND source_event_key=?").get(input.instanceKey)?.id;
    if (typeof observation !== "string") throw new Error("Observed play could not be retrieved.");
    const linked = db.prepare("SELECT event_id FROM event_observations WHERE observation_id=?").get(observation)?.event_id;
    if (typeof linked === "string") return { status: "duplicate_ignored", eventId: linked };
    const candidates = db.prepare(`SELECT e.id, ABS(strftime('%s',e.started_at)-strftime('%s',?)) AS distance
      FROM listening_events e WHERE e.matched_track_id=? AND e.status='matched'
      AND ABS(strftime('%s',e.started_at)-strftime('%s',?))<=60
      AND EXISTS(SELECT 1 FROM event_observations eo JOIN listening_observations o ON o.id=eo.observation_id WHERE eo.event_id=e.id AND o.source IN ('lastfm','file_import'))
      AND NOT EXISTS(SELECT 1 FROM event_observations eo JOIN listening_observations o ON o.id=eo.observation_id WHERE eo.event_id=e.id AND o.source='observed')
      ORDER BY distance`).all(input.startedAt, input.trackId, input.startedAt);
    if (candidates.length === 1) {
      const eventId = String(candidates[0]!.id);
      db.prepare("INSERT INTO event_observations(observation_id,event_id) VALUES(?,?)").run(observation, eventId);
      return { status: "linked_existing", eventId };
    }
    const eventId = deps.idGenerator(), status = candidates.length > 1 ? "ambiguous_duplicate" : "matched";
    db.prepare("INSERT INTO listening_events(id,matched_track_id,status,started_at,match_evidence,created_at) VALUES(?,?,?,?,?,?)")
      .run(eventId, input.trackId, status, input.startedAt, status === "matched" ? "observed" : "ambiguous_observed_duplicate", now);
    db.prepare("INSERT INTO event_observations(observation_id,event_id) VALUES(?,?)").run(observation, eventId);
    return { status: candidates.length > 1 ? "ambiguous_held" : "created", eventId };
  });
  if (result.status !== "duplicate_ignored") rebuildListeningStats(db);
  return result;
}

export function rebuildListeningStats(db: SqlDatabase, inTransaction = false): void {
  const rebuild = () => {
    db.prepare("DELETE FROM listening_stats").run();
    db.prepare(`INSERT INTO listening_stats(identity_id,play_count,last_played_at)
      SELECT matched_track_id,COUNT(*),MAX(started_at) FROM listening_events WHERE status='matched' AND matched_track_id IS NOT NULL GROUP BY matched_track_id`).run();
    db.prepare(`INSERT INTO listening_stats(identity_id,play_count,last_played_at)
      SELECT t.album_id,COUNT(*),MAX(e.started_at) FROM listening_events e JOIN tracks t ON t.identity_id=e.matched_track_id
      WHERE e.status='matched' AND e.matched_track_id IS NOT NULL GROUP BY t.album_id`).run();
    db.prepare(`INSERT INTO listening_stats(identity_id,play_count,last_played_at)
      SELECT artist_id,COUNT(DISTINCT event_id),MAX(started_at) FROM (
        SELECT e.id AS event_id,ta.artist_id,e.started_at FROM listening_events e JOIN track_artists ta ON ta.track_id=e.matched_track_id WHERE e.status='matched'
        UNION ALL SELECT e.id,a.album_artist_id,e.started_at FROM listening_events e JOIN tracks t ON t.identity_id=e.matched_track_id JOIN albums a ON a.identity_id=t.album_id WHERE e.status='matched' AND a.album_artist_id IS NOT NULL
      ) GROUP BY artist_id`).run();
  };
  if (inTransaction) rebuild();
  else db.transaction(rebuild);
}

export function getListeningWindowStats(db: SqlDatabase, identityId: string, now: Date): { totalPlays: number; last30Days: number; last90Days: number; last365Days: number; lastPlayedAt: string | null } {
  const rows = db.prepare(`SELECT e.started_at FROM listening_events e JOIN tracks t ON t.identity_id=e.matched_track_id
    WHERE e.status='matched' AND (e.matched_track_id=? OR t.album_id=? OR EXISTS(SELECT 1 FROM track_artists ta WHERE ta.track_id=t.identity_id AND ta.artist_id=?) OR EXISTS(SELECT 1 FROM albums a WHERE a.identity_id=t.album_id AND a.album_artist_id=?))`).all(identityId, identityId, identityId, identityId);
  const times = rows.map(r => Date.parse(String(r.started_at))).filter(Number.isFinite), nowMs = now.getTime();
  return { totalPlays: times.length, last30Days: times.filter(t => t > nowMs - 30 * 864e5 && t <= nowMs).length, last90Days: times.filter(t => t > nowMs - 90 * 864e5 && t <= nowMs).length, last365Days: times.filter(t => t > nowMs - 365 * 864e5 && t <= nowMs).length, lastPlayedAt: times.length ? new Date(Math.max(...times)).toISOString() : null };
}
