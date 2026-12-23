import { z } from "zod";
import { createRequestPacer, parseRetryAfterMs } from "../rate-limit";

export type PartialReleaseDate = { raw: string; year: number; start: string; end: string; precision: "year" | "month" | "day" };
export function parsePartialReleaseDate(raw: string): PartialReleaseDate | null {
  const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(raw);
  if (!match) return null;
  const [, ys, ms, ds] = match;
  const year = Number(ys);
  if (year < 1) return null;
  if (ms && (Number(ms) < 1 || Number(ms) > 12)) return null;
  if (ds) {
    const date = new Date(Date.UTC(year, Number(ms) - 1, Number(ds)));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== Number(ms) - 1 || date.getUTCDate() !== Number(ds)) return null;
  }
  return { raw, year, start: raw, end: raw, precision: ds ? "day" : ms ? "month" : "year" };
}
const responseSchema = z.object({ "release-groups": z.array(z.object({ id: z.string(), title: z.string(), "first-release-date": z.string().optional(), score: z.number().optional(), releases: z.array(z.object({ date: z.string().optional() })).optional() }).passthrough()).default([]) }).passthrough();
export type MusicBrainzMatch = { status: "matched"; originalDate: PartialReleaseDate; editionDate?: PartialReleaseDate; confidence: number; evidence: unknown } | { status: "negative" | "ambiguous"; evidence: unknown };
export type MusicBrainzLabelMatch = { status: "matched"; label: string; confidence: number; evidence: unknown } | { status: "negative" | "ambiguous"; evidence: unknown };
const labelResponseSchema = z.object({ releases: z.array(z.object({
  id: z.string(), title: z.string().optional(), date: z.string().optional(), score: z.number().optional(), status: z.string().optional(),
  "label-info": z.array(z.object({ label: z.object({ id: z.string().optional(), name: z.string().optional() }).nullable().optional() })).optional(),
})).default([]) }).passthrough();
const maxRetryWaitMs = 8000;
function escapeLucene(value: string): string {
  return value.replace(/([+\-&|!(){}\[\]^"~*?:\\/])/g, "\\$1");
}
export function createMusicBrainzClient(options: { userAgent: string; fetchFn: typeof fetch; clock: { now(): number }; sleep(ms: number, signal?: AbortSignal): Promise<void>; minIntervalMs?: number; maxRetries?: number }) {
  const pacer = createRequestPacer({
    minIntervalMs: options.minIntervalMs ?? 1000,
    clock: options.clock,
    sleep: options.sleep,
  });
  return { async lookupAlbum(query: { artist: string; album: string }, signal?: AbortSignal): Promise<MusicBrainzMatch> {
    for (let attempt = 0; ; attempt++) {
      await pacer.waitForSlot(signal);
      const params = new URLSearchParams({ query: `artist:"${escapeLucene(query.artist)}" AND releasegroup:"${escapeLucene(query.album)}"`, fmt: "json" });
      const response = await options.fetchFn(`https://musicbrainz.org/ws/2/release-group/?${params}`, { headers: { "User-Agent": options.userAgent }, ...(signal ? { signal } : {}) });
      if ((response.status === 429 || response.status === 503) && attempt < (options.maxRetries ?? 2)) {
        const requestedWait = parseRetryAfterMs(response.headers.get("Retry-After"), pacer.now());
        const retryWait = requestedWait ?? Math.min(1000 * 2 ** attempt, maxRetryWaitMs);
        if (retryWait > maxRetryWaitMs) throw new Error(`MusicBrainz Retry-After exceeds maximum wait of ${maxRetryWaitMs}ms`);
        await pacer.backoff(retryWait, signal);
        continue;
      }
      if (!response.ok) throw new Error(`MusicBrainz request failed: ${response.status}`);
      const parsed = responseSchema.safeParse(await response.json());
      if (!parsed.success) throw new Error("Invalid MusicBrainz response");
      const candidates = parsed.data["release-groups"].map(item => ({ item, date: item["first-release-date"] ? parsePartialReleaseDate(item["first-release-date"]) : null, score: item.score ?? 0 })).filter((candidate): candidate is typeof candidate & { date: PartialReleaseDate } => candidate.date !== null);
      const max = Math.max(0, ...candidates.map(candidate => candidate.score));
      const best = candidates.filter(candidate => candidate.score === max);
      if (!best.length) return { status: "negative", evidence: parsed.data };
      if (best.length !== 1 || max < 90) return { status: "ambiguous", evidence: best.map(candidate => candidate.item) };
      const chosen = best[0]!;
      const editionDate = chosen.item.releases?.map(release => release.date ? parsePartialReleaseDate(release.date) : null).find((date): date is PartialReleaseDate => date !== null);
      return { status: "matched", originalDate: chosen.date, ...(editionDate ? { editionDate } : {}), confidence: max / 100, evidence: chosen.item };
    }
  }, async lookupAlbumLabel(query: { artist: string; album: string; releaseGroupId?: string }, signal?: AbortSignal): Promise<MusicBrainzLabelMatch> {
    for (let attempt = 0; ; attempt++) {
      await pacer.waitForSlot(signal);
      const expression = query.releaseGroupId
        ? `rgid:${escapeLucene(query.releaseGroupId)} AND status:official`
        : `artist:"${escapeLucene(query.artist)}" AND release:"${escapeLucene(query.album)}" AND status:official`;
      const params = new URLSearchParams({ query: expression, fmt: "json" });
      const response = await options.fetchFn(`https://musicbrainz.org/ws/2/release/?${params}`, { headers: { "User-Agent": options.userAgent }, ...(signal ? { signal } : {}) });
      if ((response.status === 429 || response.status === 503) && attempt < (options.maxRetries ?? 2)) {
        const requestedWait = parseRetryAfterMs(response.headers.get("Retry-After"), pacer.now());
        const retryWait = requestedWait ?? Math.min(1000 * 2 ** attempt, maxRetryWaitMs);
        if (retryWait > maxRetryWaitMs) throw new Error(`MusicBrainz Retry-After exceeds maximum wait of ${maxRetryWaitMs}ms`);
        await pacer.backoff(retryWait, signal);
        continue;
      }
      if (!response.ok) throw new Error(`MusicBrainz request failed: ${response.status}`);
      const parsed = labelResponseSchema.safeParse(await response.json());
      if (!parsed.success) throw new Error("Invalid MusicBrainz response");
      const candidates = parsed.data.releases.map(item => ({
        item, score: item.score ?? 0, labels: [...new Set((item["label-info"] ?? []).map(info => info.label?.name?.trim() ?? "")
          .filter(name => name.length > 0 && name.toLocaleLowerCase() !== "[no label]"))],
      })).filter(candidate => candidate.labels.length > 0);
      if (!candidates.length) return { status: "negative", evidence: parsed.data };
      if (query.releaseGroupId) {
        candidates.sort((a, b) => (a.item.date ?? "\uffff").localeCompare(b.item.date ?? "\uffff"));
        const chosen = candidates[0]!;
        return { status: "matched", label: chosen.labels[0]!, confidence: chosen.score / 100, evidence: chosen.item };
      }
      const max = Math.max(0, ...candidates.map(candidate => candidate.score));
      if (max < 90) return { status: "ambiguous", evidence: candidates.map(candidate => candidate.item) };
      const best = candidates.filter(candidate => candidate.score === max);
      const earliestDate = best.reduce<string | undefined>((date, candidate) => candidate.item.date && (!date || candidate.item.date < date) ? candidate.item.date : date, undefined);
      const earliest = earliestDate ? best.filter(candidate => candidate.item.date === earliestDate) : best;
      const names = new Set(earliest.flatMap(candidate => candidate.labels.map(name => name.toLocaleLowerCase())));
      if (names.size !== 1) return { status: "ambiguous", evidence: best.map(candidate => candidate.item) };
      const chosen = earliest[0]!;
      return { status: "matched", label: chosen.labels[0]!, confidence: max / 100, evidence: chosen.item };
    }
  } };
}
