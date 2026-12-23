import { getPendingEnrichmentCount, getPendingLabelEnrichmentCount, runAlbumEnrichment, runAlbumLabelEnrichment, type EnrichmentProgress } from "../database/enrichment";
import type { SqlDatabase } from "../database/driver";
import { createMusicBrainzClient } from "../providers/musicbrainz/musicbrainz-client";
import { sleepWithSignal } from "../providers/rate-limit";

export { sleepWithSignal };

export function buildMusicBrainzUserAgent(version?: string): string {
  return `Revolve/${version?.trim() || "0.1.0"} ( https://github.com/rick-roche/revolve )`;
}

type MusicBrainzClient = Parameters<typeof runAlbumEnrichment>[1];
type MusicBrainzLabelClient = Parameters<typeof runAlbumLabelEnrichment>[1];
type SharedMusicBrainzClient = ReturnType<typeof createMusicBrainzClient>;
let sharedClient: SharedMusicBrainzClient | undefined;
export function getSharedMusicBrainzClient(options: { fetchFn: typeof fetch; version?: string; minIntervalMs?: number; maxRetries?: number }): SharedMusicBrainzClient {
  sharedClient ??= createMusicBrainzClient({
    fetchFn: options.fetchFn,
    userAgent: buildMusicBrainzUserAgent(options.version),
    clock: { now: () => Date.now() },
    sleep: sleepWithSignal,
    minIntervalMs: options.minIntervalMs ?? 1200,
    maxRetries: options.maxRetries ?? 4,
  });
  return sharedClient;
}

export type MusicBrainzEnrichmentResult =
  | { status: "completed"; processed: number; matched: number; negative: number; ambiguous: number; remaining: number }
  | { status: "cancelled"; processed: number; matched: number; negative: number; ambiguous: number; remaining: number }
  | { status: "skipped"; reason: "opt_in_required" }
  | { status: "failed"; remaining: number; message: string };

export async function runOptInAlbumEnrichment(db: SqlDatabase, client: MusicBrainzClient, deps: { clock: { now(): Date }; idGenerator: () => string }, options: { optIn: boolean; maxItems?: number; signal?: AbortSignal; onProgress?: (progress: EnrichmentProgress) => void }): Promise<MusicBrainzEnrichmentResult> {
  if (!options.optIn) return { status: "skipped", reason: "opt_in_required" };
  try {
    const result = await runAlbumEnrichment(db, client, deps, {
      optIn: true,
      maxItems: options.maxItems ?? 25,
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.onProgress ? { onProgress: options.onProgress } : {}),
    });
    const remaining = getPendingEnrichmentCount(db, deps.clock.now());
    const counts = { processed: result.processed, matched: result.matched, negative: result.negative, ambiguous: result.ambiguous, remaining };
    if (options.signal?.aborted) return { status: "cancelled", ...counts };
    if (result.failed > 0) {
      const detail = result.lastError instanceof Error ? result.lastError.message : String(result.lastError);
      const message = /429|Retry-After/i.test(detail)
        ? "MusicBrainz rate limit reached. Wait a moment and try again."
        : /503/.test(detail)
          ? "MusicBrainz is temporarily unavailable. Try again later."
          : "Could not enrich release dates from MusicBrainz. Check your connection and try again.";
      return { status: "failed", remaining, message };
    }
    return { status: "completed", ...counts };
  } catch (error) {
    if (options.signal?.aborted) {
      return { status: "cancelled", processed: 0, matched: 0, negative: 0, ambiguous: 0, remaining: getPendingEnrichmentCount(db, deps.clock.now()) };
    }
    const detail = error instanceof Error ? error.message : String(error);
    const message = /429|Retry-After/i.test(detail)
      ? "MusicBrainz rate limit reached. Wait a moment and try again."
      : /503/.test(detail)
        ? "MusicBrainz is temporarily unavailable. Try again later."
        : "Could not enrich release dates from MusicBrainz. Check your connection and try again.";
    return { status: "failed", remaining: getPendingEnrichmentCount(db, deps.clock.now()), message };
  }
}

export async function runOptInAlbumLabelEnrichment(db: SqlDatabase, client: MusicBrainzLabelClient, deps: { clock: { now(): Date }; idGenerator: () => string }, options: { optIn: boolean; maxItems?: number; signal?: AbortSignal; onProgress?: (progress: EnrichmentProgress) => void }): Promise<MusicBrainzEnrichmentResult> {
  if (!options.optIn) return { status: "skipped", reason: "opt_in_required" };
  try {
    const result = await runAlbumLabelEnrichment(db, client, deps, {
      optIn: true, maxItems: options.maxItems ?? 25,
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.onProgress ? { onProgress: options.onProgress } : {}),
    });
    const remaining = getPendingLabelEnrichmentCount(db, deps.clock.now());
    const counts = { processed: result.processed, matched: result.matched, negative: result.negative, ambiguous: result.ambiguous, remaining };
    if (options.signal?.aborted) return { status: "cancelled", ...counts };
    if (result.failed > 0) return { status: "failed", remaining, message: "Could not enrich record labels from MusicBrainz. Check your connection and try again." };
    return { status: "completed", ...counts };
  } catch (error) {
    if (options.signal?.aborted) return { status: "cancelled", processed: 0, matched: 0, negative: 0, ambiguous: 0, remaining: getPendingLabelEnrichmentCount(db, deps.clock.now()) };
    const detail = error instanceof Error ? error.message : String(error);
    const message = /429|Retry-After/i.test(detail)
      ? "MusicBrainz rate limit reached. Wait a moment and try again."
      : /503/.test(detail)
        ? "MusicBrainz is temporarily unavailable. Try again later."
        : "Could not enrich record labels from MusicBrainz. Check your connection and try again.";
    return { status: "failed", remaining: getPendingLabelEnrichmentCount(db, deps.clock.now()), message };
  }
}
