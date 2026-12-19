import { computeIncrementalFromTimestamp, LastFmClientError, type HistoryRecord } from "./lastfm-client";
import { normalizeQueryText } from "../../domain/query/normalize-text";

type LastFmPageFetcher = (options: {
  from: number;
  to: number;
  page: number;
  limit: number;
  signal?: AbortSignal;
}) => Promise<{
  records: HistoryRecord[]; page: number; totalPages: number; pageSize: number;
  total: number; rawTrackCount: number; nowPlayingCount: number;
}>;

export type LastFmWindowContinuation = {
  from: number; to: number; nextPage: number; totalPages: number; pageSize: number; total: number;
};
export type SyncWindowFailure = { code: "provider" | "invalid-pagination" | LastFmClientError["code"] };
type SyncWindowOptions = {
  now: () => Date;
  lastSyncedAt?: string | null;
  maxPages: number;
  pageSize: number;
  signal?: AbortSignal;
  wait?: () => Promise<void>;
  continuation?: LastFmWindowContinuation;
  priorRecords?: HistoryRecord[];
};

type SyncWindowResult =
  | { status: "complete"; records: HistoryRecord[]; advancementTimestamp: number }
  | { status: "incomplete"; records: HistoryRecord[]; advancementTimestamp: null; continuation: LastFmWindowContinuation }
  | { status: "cancelled"; records: HistoryRecord[]; advancementTimestamp: null }
  | { status: "failed"; records: HistoryRecord[]; advancementTimestamp: null; error: SyncWindowFailure };

function assertPositiveCap(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) throw new RangeError(`${name} must be a positive safe integer`);
}

/**
 * An incomplete result can be resumed in memory with its continuation and records.
 * The caller must retain both until completion; this coordinator provides no durable
 * checkpoint. Last.fm does not guarantee a snapshot across pages, even when metadata
 * is coherent; this result alone is not proof for a durable checkpoint. A persisted
 * checkpoint must not advance before complete records commit.
 */
export async function coordinateLastFmFetchWindow(
  fetchPage: LastFmPageFetcher,
  options: SyncWindowOptions,
): Promise<SyncWindowResult> {
  assertPositiveCap(options.maxPages, "maxPages");
  assertPositiveCap(options.pageSize, "pageSize");
  const to = options.continuation?.to ?? Math.floor(options.now().getTime() / 1000);
  if (!Number.isSafeInteger(to) || to < 0) throw new RangeError("now must be a valid non-negative timestamp");
  const from = options.continuation?.from ?? computeIncrementalFromTimestamp(options.lastSyncedAt ?? null);
  let totalPages = options.continuation?.totalPages;
  const firstPage = options.continuation?.nextPage ?? 1;
  let total = options.continuation?.total;
  if (options.continuation && (!Number.isSafeInteger(firstPage) || firstPage <= 1 ||
    !Number.isSafeInteger(totalPages) || totalPages! < firstPage || !Number.isSafeInteger(from) || from < 0 ||
    options.continuation.pageSize !== options.pageSize || !Number.isSafeInteger(options.continuation.total) ||
    options.continuation.total < 0 || !options.priorRecords)) {
    return { status: "failed", records: [], advancementTimestamp: null, error: { code: "invalid-pagination" } };
  }
  const records: HistoryRecord[] = [...(options.priorRecords ?? [])];
  const occurrences = new Map<string, number>();
  for (const record of records) {
    const key = recordOccurrenceKey(record);
    occurrences.set(key, (occurrences.get(key) ?? 0) + 1);
  }
  for (let page = firstPage; page < firstPage + options.maxPages; page++) {
    if (options.signal?.aborted) return { status: "cancelled", records, advancementTimestamp: null };
    try {
      const result = await fetchPage({
        from, to, page, limit: options.pageSize,
        ...(options.signal ? { signal: options.signal } : {}),
      });
      if (options.signal?.aborted) return { status: "cancelled", records, advancementTimestamp: null };
      const expectedPages = result.total === 0 ? 0 : Math.ceil(result.total / options.pageSize);
      const expectedCount = Math.max(0, Math.min(options.pageSize, result.total - (page - 1) * options.pageSize));
      const validRawCount = result.rawTrackCount === expectedCount ||
        (result.nowPlayingCount === 1 && result.rawTrackCount === expectedCount + 1);
      const emptyPage = result.total === 0 && result.totalPages === 0 && result.page === 1 &&
        result.rawTrackCount === 0 && result.nowPlayingCount === 0;
      if ((!emptyPage && result.page !== page) || result.pageSize !== options.pageSize ||
        !Number.isSafeInteger(result.total) || result.total < 0 ||
        !Number.isSafeInteger(result.totalPages) || result.totalPages !== expectedPages ||
        result.nowPlayingCount < 0 || result.nowPlayingCount > 1 || (!emptyPage && !validRawCount) ||
        (totalPages !== undefined && result.totalPages !== totalPages) ||
        (total !== undefined && result.total !== total)) {
        return { status: "failed", records, advancementTimestamp: null, error: { code: "invalid-pagination" } };
      }
      totalPages = result.totalPages;
      total = result.total;
      if (emptyPage) return { status: "complete", records, advancementTimestamp: to };
      records.push(...result.records.map(record => {
        const key = recordOccurrenceKey(record);
        const occurrence = occurrences.get(key) ?? 0;
        occurrences.set(key, occurrence + 1);
        const timestamp = Math.floor(Date.parse(record.startedAt) / 1000);
        return {
          ...record,
          sourceEventKey: `${timestamp}:${occurrence}:${normalizeQueryText(record.artist)}:${normalizeQueryText(record.track)}`,
        };
      }));
      if (totalPages === page) return { status: "complete", records, advancementTimestamp: to };
      if (page - firstPage + 1 === options.maxPages) {
        return {
          status: "incomplete", records, advancementTimestamp: null,
          continuation: { from, to, nextPage: page + 1, totalPages, pageSize: options.pageSize, total: result.total },
        };
      }
      await options.wait?.();
      if (options.signal?.aborted) return { status: "cancelled", records, advancementTimestamp: null };
    } catch (error) {
      if (options.signal?.aborted) return { status: "cancelled", records, advancementTimestamp: null };
      return {
        status: "failed",
        records,
        advancementTimestamp: null,
        error: { code: error instanceof LastFmClientError ? error.code : "provider" },
      };
    }
  }
  return {
    status: "incomplete", records, advancementTimestamp: null,
    continuation: { from, to, nextPage: firstPage + options.maxPages, totalPages: totalPages!, pageSize: options.pageSize, total: options.continuation!.total },
  };
}

function recordOccurrenceKey(record: HistoryRecord): string {
  const timestamp = Math.floor(Date.parse(record.startedAt) / 1000);
  return JSON.stringify([timestamp, normalizeQueryText(record.artist), normalizeQueryText(record.track)]);
}
