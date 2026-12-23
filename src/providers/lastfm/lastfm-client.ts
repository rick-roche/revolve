import { z } from "zod";
import { normalizeQueryText } from "../../domain/query/normalize-text";
import { createRequestPacer, parseRetryAfterMs, type RequestPacer } from "../rate-limit";

const recentResponse = z.object({
  recenttracks: z.object({
    track: z.array(z.object({
      artist: z.union([z.string(), z.object({ "#text": z.string() })]),
      album: z.union([z.string(), z.object({ "#text": z.string() })]).optional(),
      name: z.string(),
      mbid: z.string().optional(),
      date: z.object({ uts: z.string() }).optional(),
      "@attr": z.object({ nowplaying: z.string().optional() }).optional(),
    })),
    "@attr": z.object({ page: z.string(), perPage: z.string(), total: z.string(), totalPages: z.string() }),
  }),
});

const lastFmErrorResponse = z.object({ error: z.number(), message: z.string().optional() }).passthrough();

export type HistoryRecord = { sourceEventKey: string; artist: string; album: string | null; track: string; mbid: string | null; startedAt: string };
const text = (value: string | { "#text": string } | undefined): string => typeof value === "string" ? value : value?.["#text"] ?? "";

export type LastFmClientErrorCode = "network" | "http" | "invalid-response" | "rate-limited" | "temporary-unavailable";

export class LastFmClientError extends Error {
  constructor(readonly code: LastFmClientErrorCode, readonly status?: number) {
    super(
      code === "http"
        ? `Last.fm request failed (${status})`
        : code === "rate-limited"
          ? "Last.fm rate limit exceeded"
          : code === "temporary-unavailable"
            ? "Last.fm temporarily unavailable"
            : `Last.fm ${code.replace("-", " ")}`,
    );
    this.name = "LastFmClientError";
  }
}

const defaultMinIntervalMs = 250;
const defaultMaxRetries = 2;
const defaultMaxRetryWaitMs = 8000;

function classifyRetryableError(status: number, body: unknown): "rate-limited" | "temporary-unavailable" | null {
  const parsedError = lastFmErrorResponse.safeParse(body);
  if (parsedError.success) {
    if (parsedError.data.error === 29) return "rate-limited";
    if (parsedError.data.error === 11 || parsedError.data.error === 16) return "temporary-unavailable";
  }
  if (status === 429) return "rate-limited";
  if (status === 502 || status === 503 || status === 504) return "temporary-unavailable";
  return null;
}

export function createLastFmClient({
  username,
  apiKey,
  fetchFn = fetch,
  clock,
  sleep,
  minIntervalMs = defaultMinIntervalMs,
  maxRetries = defaultMaxRetries,
  maxRetryWaitMs = defaultMaxRetryWaitMs,
  pacer: suppliedPacer,
}: {
  username: string;
  apiKey: string;
  fetchFn?: typeof fetch;
  clock?: { now(): number };
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  minIntervalMs?: number;
  maxRetries?: number;
  maxRetryWaitMs?: number;
  pacer?: RequestPacer;
}) {
  const pacer = suppliedPacer ?? createRequestPacer({
    minIntervalMs,
    ...(clock ? { clock } : {}),
    ...(sleep ? { sleep } : {}),
  });
  return async (options: { from: number; to?: number; page: number; limit: number; signal?: AbortSignal }): Promise<{
    records: HistoryRecord[]; page: number; totalPages: number; pageSize: number; total: number;
    rawTrackCount: number; nowPlayingCount: number;
  }> => {
    const url = new URL("https://ws.audioscrobbler.com/2.0/");
    for (const [key, value] of Object.entries({ method: "user.getRecentTracks", user: username, api_key: apiKey, format: "json", from: String(options.from), page: String(options.page), limit: String(options.limit), ...(options.to === undefined ? {} : { to: String(options.to) }) })) url.searchParams.set(key, value);

    for (let attempt = 0; ; attempt++) {
      await pacer.waitForSlot(options.signal);
      let response: Response;
      try {
        response = await fetchFn(url, options.signal ? { signal: options.signal } : {});
      } catch (error) {
        if (options.signal?.aborted) throw error;
        throw new LastFmClientError("network");
      }

      let body: unknown = undefined;
      let jsonParsed = false;
      try {
        body = await response.json();
        jsonParsed = true;
      } catch {
        jsonParsed = false;
      }

      const retryable = classifyRetryableError(response.status, jsonParsed ? body : undefined);
      if (retryable) {
        if (attempt < maxRetries) {
          const requestedWait = parseRetryAfterMs(response.headers?.get?.("Retry-After") ?? null, pacer.now());
          const retryWait = requestedWait ?? Math.min(1000 * 2 ** attempt, maxRetryWaitMs);
          if (retryWait > maxRetryWaitMs) throw new LastFmClientError(retryable, response.status);
          await pacer.backoff(retryWait, options.signal);
          continue;
        }
        throw new LastFmClientError(retryable, response.status);
      }

      if (!response.ok) throw new LastFmClientError("http", response.status);
      if (!jsonParsed) throw new LastFmClientError("invalid-response");

      let parsed: z.infer<typeof recentResponse>;
      try {
        parsed = recentResponse.parse(body);
      } catch {
        throw new LastFmClientError("invalid-response");
      }
      const counts = new Map<string, number>();
      const records = parsed.recenttracks.track.flatMap(item => {
        if (item["@attr"]?.nowplaying === "true" || !item.date) return [];
        const artist = text(item.artist), track = item.name, uts = item.date.uts;
        const key = `${uts}:${normalizeQueryText(artist)}:${normalizeQueryText(track)}`;
        const occurrence = counts.get(key) ?? 0;
        counts.set(key, occurrence + 1);
        return [{ sourceEventKey: `${uts}:${occurrence}:${normalizeQueryText(artist)}:${normalizeQueryText(track)}`, artist, album: text(item.album) || null, track, mbid: item.mbid || null, startedAt: new Date(Number(uts) * 1000).toISOString() }];
      });
      const metadata = parsed.recenttracks["@attr"];
      return {
        records,
        page: Number(metadata.page),
        totalPages: Number(metadata.totalPages),
        pageSize: Number(metadata.perPage),
        total: Number(metadata.total),
        rawTrackCount: parsed.recenttracks.track.length,
        nowPlayingCount: parsed.recenttracks.track.filter(item => item["@attr"]?.nowplaying === "true").length,
      };
    }
  };
}

export function computeIncrementalFromTimestamp(lastSyncedAtIso: string | null): number {
  return Math.max(0, Math.floor(Date.parse(lastSyncedAtIso ?? "") / 1000) - 48 * 3600) || 0;
}

const portableRecord = z.object({ artist: z.string().min(1), album: z.string().optional(), track: z.string().min(1), playedAt: z.string().datetime({ offset: true }) });
export function parsePortableHistoryJson(input: string): z.infer<typeof portableRecord>[] {
  const parsed: unknown = JSON.parse(input);
  return z.array(portableRecord).parse(parsed);
}

export function parsePortableHistoryCsv(input: string): z.infer<typeof portableRecord>[] {
  const lines = input.replace(/^\uFEFF/, "").split(/\r?\n/);
  while (lines.length > 1 && lines[lines.length - 1]!.trim() === "") lines.pop();
  const rows = lines.map(line => {
    const values: string[] = [];
    let value = "", quoted = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i]!;
      if (char === '"' && quoted && line[i + 1] === '"') { value += '"'; i++; }
      else if (char === '"') quoted = !quoted;
      else if (char === "," && !quoted) { values.push(value); value = ""; }
      else value += char;
    }
    if (quoted) throw new Error("Malformed CSV: unterminated quoted field");
    values.push(value); return values;
  });
  const [header, ...data] = rows;
  if (!header || new Set(header).size !== header.length || !["artist", "track", "playedAt"].every(key => header.includes(key)) || header.some(key => !["artist", "album", "track", "playedAt"].includes(key))) throw new Error("CSV header must contain artist, optional album, track, playedAt");
  return z.array(portableRecord).parse(data.map(row => Object.fromEntries(header.map((key, index) => [key, row[index] ?? ""]))));
}
