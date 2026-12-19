import type { PlaybackState, QueueSnapshot } from "../contracts/providers";
import type { SqlDatabase } from "./driver";

export type ListeningSession = {
  id: string;
  targetId: string;
  originQueryJson?: string;
  seed?: string;
  expectedQueueFingerprint: string;
  status: "active" | "external" | "modified" | "ended";
  albumOrderGuaranteed: boolean;
  createdAt: string;
  updatedAt: string;
};

export function computeQueueFingerprint(queue: QueueSnapshot): string {
  return queue.items.map(item => `${item.occurrenceId}:${item.trackId ?? ""}`).join("|");
}

function fromRow(row: Record<string, unknown> | undefined): ListeningSession | null {
  if (!row) return null;
  if (typeof row.id !== "string" || typeof row.target_id !== "string" ||
      typeof row.expected_queue_fingerprint !== "string" || typeof row.status !== "string" ||
      typeof row.album_order_guaranteed !== "number" || typeof row.created_at !== "string" ||
      typeof row.updated_at !== "string") throw new Error("Invalid listening session row");
  return {
    id: row.id, targetId: row.target_id,
    ...(typeof row.origin_query_json === "string" ? { originQueryJson: row.origin_query_json } : {}),
    ...(typeof row.seed === "string" ? { seed: row.seed } : {}),
    expectedQueueFingerprint: row.expected_queue_fingerprint,
    status: row.status as ListeningSession["status"],
    albumOrderGuaranteed: row.album_order_guaranteed === 1,
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

export function createListeningSessionsStore(db: SqlDatabase, deps: { clock: { now(): Date }; idGenerator(): string }) {
  const getActiveSession = (targetId: string) => fromRow(db.prepare(
    "SELECT * FROM listening_sessions WHERE target_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1",
  ).get(targetId));
  return {
    startSession(input: { targetId: string; originQueryJson?: string; seed?: string; queue: QueueSnapshot; albumOrderGuaranteed: boolean }): ListeningSession {
      return db.transaction(() => {
        const now = deps.clock.now().toISOString();
        db.prepare("UPDATE listening_sessions SET status='ended', updated_at=? WHERE target_id=? AND status='active'").run(now, input.targetId);
        const session: ListeningSession = {
          id: deps.idGenerator(), targetId: input.targetId,
          ...(input.originQueryJson === undefined ? {} : { originQueryJson: input.originQueryJson }),
          ...(input.seed === undefined ? {} : { seed: input.seed }),
          expectedQueueFingerprint: computeQueueFingerprint(input.queue), status: "active",
          albumOrderGuaranteed: input.albumOrderGuaranteed, createdAt: now, updatedAt: now,
        };
        db.prepare(`INSERT INTO listening_sessions
          (id,target_id,origin_query_json,seed,expected_queue_fingerprint,status,album_order_guaranteed,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?)`).run(session.id, session.targetId, session.originQueryJson ?? null,
          session.seed ?? null, session.expectedQueueFingerprint, session.status,
          session.albumOrderGuaranteed ? 1 : 0, now, now);
        return session;
      });
    },
    getActiveSession,
    reconcileSession(targetId: string, observedQueue: QueueSnapshot, observedState: PlaybackState): ListeningSession | null {
      const session = getActiveSession(targetId);
      if (!session) return null;
      let status: ListeningSession["status"] | undefined;
      if (observedState.source === "external" || observedState.source === "tv") status = "external";
      else if (computeQueueFingerprint(observedQueue) !== session.expectedQueueFingerprint) status = "modified";
      if (!status) return session;
      const now = deps.clock.now().toISOString();
      db.prepare("UPDATE listening_sessions SET status=?, album_order_guaranteed=0, updated_at=? WHERE id=? AND status='active'").run(status, now, session.id);
      return { ...session, status, albumOrderGuaranteed: false, updatedAt: now };
    },
  };
}
