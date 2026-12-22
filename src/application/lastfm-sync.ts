import type { SqlDatabase } from "../database/driver";
import { clearLastFmCheckpoint, commitLastFmWindow, getLastFmSyncStatus, listLastFmObservationsInWindow } from "../database/history-import";
import { createLastFmClient, type HistoryRecord } from "../providers/lastfm/lastfm-client";
import { coordinateLastFmFetchWindow, type LastFmWindowContinuation, type SyncWindowFailure } from "../providers/lastfm/sync-window";
import type { RequestPacer } from "../providers/rate-limit";
import type { LastFmCredentials } from "./lastfm-credentials";

export type LastFmSyncResult =
  | { status: "complete"; imported: number; matched: number; unmatched: number; lastSyncedAt: string }
  | { status: "incomplete"; imported: number; matched: number; unmatched: number; continuation: LastFmWindowContinuation; priorRecords: HistoryRecord[] }
  | { status: "cancelled"; imported: number; matched: number; unmatched: number }
  | { status: "skipped"; reason: "opt_in_required" | "credentials_missing" }
  | { status: "failed"; code: SyncWindowFailure["code"]; message: string };

const messages: Record<SyncWindowFailure["code"], string> = {
  network: "Could not reach Last.fm. Check your network connection and try again.",
  http: "Last.fm rejected the request. Check your username and API key.",
  "rate-limited": "Last.fm rate limit reached. Wait a moment and try again.",
  "temporary-unavailable": "Last.fm is temporarily unavailable. Try again later.",
  "invalid-response": "Last.fm returned an unexpected response.",
  "invalid-pagination": "Last.fm history changed while syncing. Try syncing again.",
  provider: "Last.fm sync failed.",
};

export async function syncLastFmHistory(db: SqlDatabase, deps: { idGenerator: () => string; clock: { now(): Date } }, options: { optIn: boolean; credentials: LastFmCredentials | null; fetchFn?: typeof fetch; maxPages?: number; pageSize?: number; signal?: AbortSignal; wait?: () => Promise<void>; pacer?: RequestPacer; continuation?: LastFmWindowContinuation; priorRecords?: HistoryRecord[] }): Promise<LastFmSyncResult> {
  if (!options.optIn) return { status: "skipped", reason: "opt_in_required" };
  if (!options.credentials) return { status: "skipped", reason: "credentials_missing" };
  const fetchPage = createLastFmClient({
    username: options.credentials.username,
    apiKey: options.credentials.apiKey,
    ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}),
    ...(options.pacer ? { pacer: options.pacer } : {}),
  });
  const priorRecords = options.continuation
    ? (options.priorRecords ?? listLastFmObservationsInWindow(db, options.continuation.from, options.continuation.to))
    : options.priorRecords;
  const result = await coordinateLastFmFetchWindow(fetchPage, {
    now: () => deps.clock.now(), lastSyncedAt: getLastFmSyncStatus(db).lastSyncedAt,
    maxPages: options.maxPages ?? 5, pageSize: options.pageSize ?? 200,
    ...(options.signal ? { signal: options.signal } : {}), ...(options.wait ? { wait: options.wait } : {}),
    ...(options.continuation ? { continuation: options.continuation } : {}), ...(priorRecords ? { priorRecords } : {}),
  });
  if (result.status === "complete") {
    const lastSyncedAt = new Date(result.advancementTimestamp * 1000).toISOString();
    const counts = commitLastFmWindow(db, result.records.slice(priorRecords?.length ?? 0), { advancementTimestampIso: lastSyncedAt, status: "complete", checkpoint: null }, deps);
    return { status: "complete", ...counts, lastSyncedAt };
  }
  if (result.status === "incomplete") {
    const counts = commitLastFmWindow(db, result.records.slice(priorRecords?.length ?? 0), { advancementTimestampIso: null, status: "incomplete", checkpoint: JSON.stringify(result.continuation) }, deps);
    return { status: "incomplete", ...counts, continuation: result.continuation, priorRecords: result.records };
  }
  if (result.status === "cancelled") return { status: "cancelled", imported: 0, matched: 0, unmatched: 0 };
  if (result.error.code === "invalid-pagination") clearLastFmCheckpoint(db);
  return { status: "failed", code: result.error.code, message: messages[result.error.code] };
}
