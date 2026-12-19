import { z } from "zod";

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
export function createMusicBrainzClient(options: { userAgent: string; fetchFn: typeof fetch; clock: { now(): number }; sleep(ms: number, signal?: AbortSignal): Promise<void>; minIntervalMs?: number; maxRetries?: number }) {
  let lastRequest = Number.NEGATIVE_INFINITY;
  let requestQueue = Promise.resolve();
  const minimum = options.minIntervalMs ?? 1000;
  return { async lookupAlbum(query: { artist: string; album: string }, signal?: AbortSignal): Promise<MusicBrainzMatch> {
    for (let attempt = 0; ; attempt++) {
      if (signal?.aborted) throw signal.reason ?? new Error("Aborted");
      const previousRequest = requestQueue;
      let release!: () => void;
      requestQueue = new Promise<void>(resolve => { release = resolve; });
      await previousRequest;
      try {
        const wait = minimum - (options.clock.now() - lastRequest);
        if (wait > 0) await options.sleep(wait, signal);
        lastRequest = options.clock.now();
      } finally {
        release();
      }
      const params = new URLSearchParams({ query: `artist:"${query.artist}" AND releasegroup:"${query.album}"`, fmt: "json" });
      const response = await options.fetchFn(`https://musicbrainz.org/ws/2/release-group/?${params}`, { headers: { "User-Agent": options.userAgent }, ...(signal ? { signal } : {}) });
      if ((response.status === 429 || response.status === 503) && attempt < (options.maxRetries ?? 2)) {
        const retry = Number(response.headers.get("Retry-After"));
        await options.sleep(Number.isFinite(retry) && retry > 0 ? retry * 1000 : Math.min(1000 * 2 ** attempt, 8000), signal);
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
  } };
}
