import { describe, expect, it } from "vitest";
import { createLastFmClient, LastFmClientError } from "../lastfm-client";
import { coordinateLastFmFetchWindow } from "../sync-window";
import { createRequestPacer } from "../../rate-limit";
import { syncLastFmHistory } from "../../../application/lastfm-sync";
import { NodeSqliteDatabase } from "../../../database/node-driver";
import { migrate } from "../../../database/migrations";

const okPage = (page = 1, totalPages = 1, total = 1) => new Response(JSON.stringify({
  recenttracks: {
    track: total === 0 ? [] : [{ artist: "Artist", name: `Song ${page}`, date: { uts: String(1767225600 + page) } }],
    "@attr": { page: String(page), perPage: "1", total: String(total), totalPages: String(totalPages) },
  },
}));

describe("Last.fm rate limiting and retry handling", () => {
  it("paces consecutive requests by minIntervalMs and shares pacing across clients", async () => {
    let now = 0;
    const sleeps: number[] = [];
    const pacer = createRequestPacer({
      minIntervalMs: 250,
      clock: { now: () => now },
      sleep: async ms => { sleeps.push(ms); now += ms; },
    });
    const fetchFn: typeof fetch = async input => {
      const page = Number(new URL(String(input)).searchParams.get("page"));
      return okPage(page, 2, 2);
    };
    const firstClient = createLastFmClient({ username: "u", apiKey: "k", fetchFn, pacer });
    const secondClient = createLastFmClient({ username: "u", apiKey: "k", fetchFn, pacer });

    await firstClient({ from: 0, page: 1, limit: 1 });
    await secondClient({ from: 0, page: 2, limit: 1 });
    expect(sleeps).toEqual([250]);
  });

  it("retries HTTP 429 honoring Retry-After and succeeds", async () => {
    let now = 0;
    const sleeps: number[] = [];
    let calls = 0;
    const client = createLastFmClient({
      username: "u",
      apiKey: "k",
      clock: { now: () => now },
      sleep: async ms => { sleeps.push(ms); now += ms; },
      fetchFn: async () => {
        calls++;
        return calls === 1
          ? new Response("", { status: 429, headers: { "Retry-After": "3" } })
          : okPage(1, 1, 1);
      },
    });

    const result = await client({ from: 0, page: 1, limit: 1 });
    expect(calls).toBe(2);
    expect(sleeps).toEqual([3000]);
    expect(result.records).toHaveLength(1);
  });

  it("retries Last.fm JSON error code 29 (rate limit exceeded) with exponential backoff", async () => {
    let now = 0;
    const sleeps: number[] = [];
    let calls = 0;
    const client = createLastFmClient({
      username: "u",
      apiKey: "k",
      clock: { now: () => now },
      sleep: async ms => { sleeps.push(ms); now += ms; },
      fetchFn: async () => {
        calls++;
        return calls <= 2
          ? new Response(JSON.stringify({ error: 29, message: "Rate limit exceeded" }), { status: 200 })
          : okPage(1, 1, 1);
      },
    });

    const result = await client({ from: 0, page: 1, limit: 1 });
    expect(calls).toBe(3);
    expect(sleeps).toEqual([1000, 2000]);
    expect(result.records).toHaveLength(1);
  });

  it("retries Last.fm transient error codes (11, 16) and HTTP 503", async () => {
    let now = 0;
    const sleeps: number[] = [];
    let calls = 0;
    const client = createLastFmClient({
      username: "u",
      apiKey: "k",
      clock: { now: () => now },
      sleep: async ms => { sleeps.push(ms); now += ms; },
      fetchFn: async () => {
        calls++;
        if (calls === 1) return new Response(JSON.stringify({ error: 16, message: "Temporary error" }), { status: 200 });
        if (calls === 2) return new Response("", { status: 503 });
        return okPage(1, 1, 1);
      },
    });

    const result = await client({ from: 0, page: 1, limit: 1 });
    expect(calls).toBe(3);
    expect(sleeps).toEqual([1000, 2000]);
    expect(result.records).toHaveLength(1);
  });

  it("fails immediately without retrying when Retry-After exceeds maxRetryWaitMs", async () => {
    let calls = 0;
    const client = createLastFmClient({
      username: "u",
      apiKey: "k",
      clock: { now: () => 0 },
      sleep: async () => {},
      fetchFn: async () => {
        calls++;
        return new Response("", { status: 429, headers: { "Retry-After": "30" } });
      },
    });

    await expect(client({ from: 0, page: 1, limit: 1 })).rejects.toMatchObject({
      name: "LastFmClientError",
      code: "rate-limited",
      status: 429,
    } satisfies Partial<LastFmClientError>);
    expect(calls).toBe(1);
  });

  it("returns a sanitized rate-limited failure from syncLastFmHistory without advancing sync_state", async () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    try {
      let now = 0;
      const pacer = createRequestPacer({
        minIntervalMs: 250,
        clock: { now: () => now },
        sleep: async ms => { now += ms; },
      });
      const result = await syncLastFmHistory(
        db,
        { idGenerator: () => crypto.randomUUID(), clock: { now: () => new Date("2026-01-02T00:00:00.000Z") } },
        {
          optIn: true,
          credentials: { username: "user", apiKey: "secret-key" },
          pageSize: 1,
          pacer,
          fetchFn: async () => new Response(JSON.stringify({ error: 29, message: "Rate limit exceeded" }), { status: 429 }),
        },
      );
      expect(result).toEqual({
        status: "failed",
        code: "rate-limited",
        message: "Last.fm rate limit reached. Wait a moment and try again.",
      });
      expect(db.prepare("SELECT last_synced_at FROM sync_state WHERE provider='lastfm'").get()).toBeUndefined();
    } finally {
      db.close();
    }
  });

  it("cancels cleanly when aborted during a rate-limit backoff sleep", async () => {
    const controller = new AbortController();
    const client = createLastFmClient({
      username: "u",
      apiKey: "k",
      clock: { now: () => 0 },
      sleep: async (_ms, signal) => {
        controller.abort(new Error("cancelled"));
        if (signal?.aborted) throw signal.reason;
      },
      fetchFn: async () => new Response("", { status: 429, headers: { "Retry-After": "2" } }),
    });

    const result = await coordinateLastFmFetchWindow(client, {
      now: () => new Date(1_000_000),
      maxPages: 2,
      pageSize: 1,
      signal: controller.signal,
    });
    expect(result.status).toBe("cancelled");
  });
});
