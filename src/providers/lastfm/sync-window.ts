import { computeIncrementalFromTimestamp, type HistoryRecord } from "./lastfm-client";

type LastFmPageFetcher = (options: {
  from: number;
  to: number;
  page: number;
  limit: number;
}) => Promise<{ records: HistoryRecord[]; totalPages: number }>;

type SyncWindowOptions = {
  now: () => Date;
  lastSyncedAt?: string | null;
  maxPages: number;
  pageSize: number;
  signal?: AbortSignal;
  wait?: () => Promise<void>;
};

type SyncWindowResult =
  | { status: "complete"; records: HistoryRecord[]; advancementTimestamp: number }
  | { status: "incomplete" | "cancelled"; records: HistoryRecord[]; advancementTimestamp: null }
  | { status: "failed"; records: HistoryRecord[]; advancementTimestamp: null; error: unknown };

function assertPositiveCap(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) throw new RangeError(`${name} must be a positive safe integer`);
}

export async function coordinateLastFmFetchWindow(
  fetchPage: LastFmPageFetcher,
  options: SyncWindowOptions,
): Promise<SyncWindowResult> {
  assertPositiveCap(options.maxPages, "maxPages");
  assertPositiveCap(options.pageSize, "pageSize");
  const to = Math.floor(options.now().getTime() / 1000);
  if (!Number.isSafeInteger(to) || to < 0) throw new RangeError("now must be a valid non-negative timestamp");
  const from = computeIncrementalFromTimestamp(options.lastSyncedAt ?? null);
  const records: HistoryRecord[] = [];
  let totalPages: number | undefined;
  for (let page = 1; page <= options.maxPages; page++) {
    if (options.signal?.aborted) return { status: "cancelled", records, advancementTimestamp: null };
    try {
      const result = await fetchPage({ from, to, page, limit: options.pageSize });
      if (options.signal?.aborted) return { status: "cancelled", records, advancementTimestamp: null };
      if (!Number.isSafeInteger(result.totalPages) || result.totalPages < 0) {
        throw new Error("Last.fm returned an invalid total page count");
      }
      totalPages = result.totalPages;
      records.push(...result.records);
      if (totalPages <= page) return { status: "complete", records, advancementTimestamp: to };
      if (page === options.maxPages) return { status: "incomplete", records, advancementTimestamp: null };
      await options.wait?.();
      if (options.signal?.aborted) return { status: "cancelled", records, advancementTimestamp: null };
    } catch (error) {
      return options.signal?.aborted
        ? { status: "cancelled", records, advancementTimestamp: null }
        : { status: "failed", records, advancementTimestamp: null, error };
    }
  }
  return { status: "incomplete", records, advancementTimestamp: null };
}
