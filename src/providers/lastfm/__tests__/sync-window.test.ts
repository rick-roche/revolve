import { describe, expect, it } from "vitest";
import { createLastFmClient } from "../lastfm-client";
import { coordinateLastFmFetchWindow } from "../sync-window";

const response = (page: string, totalPages: string, tracks: unknown[] = []) => new Response(JSON.stringify({
  recenttracks: { track: tracks, "@attr": { page, totalPages } },
}));
const track = (uts: string, name = "Song") => ({ artist: "Artist", name, date: { uts } });

describe("Last.fm bounded foreground fetch window", () => {
  it("freezes an inclusive bounded window across pages and completes only after all pages", async () => {
    const calls: URL[] = [];
    const client = createLastFmClient({ username: "user", apiKey: "key", fetchFn: async input => {
      const url = new URL(String(input));
      calls.push(url);
      return response(url.searchParams.get("page")!, "2", [track("100")]);
    } });
    const result = await coordinateLastFmFetchWindow(client, {
      now: () => new Date(300_000_000_000),
      lastSyncedAt: new Date(300_000_000_000 - (48 * 3600 + 1) * 1000).toISOString(),
      maxPages: 3,
      pageSize: 10,
    });
    expect(result.status).toBe("complete");
    expect(result.advancementTimestamp).toBe(300_000_000);
    expect(calls.map(url => [url.searchParams.get("from"), url.searchParams.get("to"), url.searchParams.get("page")]))
      .toEqual([["299654399", "300000000", "1"], ["299654399", "300000000", "2"]]);
    expect(result.records).toHaveLength(2);
  });

  it("does not advance an incomplete bounded run and reports same-second records and now-playing exclusion", async () => {
    const client = createLastFmClient({ username: "u", apiKey: "k", fetchFn: async input => {
      const page = new URL(String(input)).searchParams.get("page")!;
      return response(page, "2", [track("100"), track("100"), { artist: "A", name: "Live", "@attr": { nowplaying: "true" } }]);
    } });
    const result = await coordinateLastFmFetchWindow(client, { now: () => new Date(1_000_000), maxPages: 1, pageSize: 10 });
    expect(result).toMatchObject({
      status: "incomplete",
      advancementTimestamp: null,
      records: [
        { sourceEventKey: "100:0:artist:song" },
        { sourceEventKey: "100:1:artist:song" },
      ],
    });
  });

  it("checks cancellation before and after the inter-page wait", async () => {
    const controller = new AbortController();
    const client = async (options: { page: number }) => ({ page: options.page, records: [], totalPages: 2 });
    const result = await coordinateLastFmFetchWindow(client, {
      now: () => new Date(1_000_000), maxPages: 2, pageSize: 10, signal: controller.signal,
      wait: async () => { controller.abort(); },
    });
    expect(result).toMatchObject({ status: "cancelled", advancementTimestamp: null });
  });

  it("reports provider failure without advancement and observes an already aborted signal", async () => {
    const failed = await coordinateLastFmFetchWindow(async () => { throw new Error("offline"); }, {
      now: () => new Date(1_000_000), maxPages: 2, pageSize: 10,
    });
    expect(failed).toMatchObject({ status: "failed", advancementTimestamp: null, error: { code: "provider" } });
    const controller = new AbortController();
    controller.abort();
    let called = false;
    const cancelled = await coordinateLastFmFetchWindow(async () => { called = true; return { page: 1, records: [], totalPages: 1 }; }, {
      now: () => new Date(1_000_000), maxPages: 2, pageSize: 10, signal: controller.signal,
    });
    expect(called).toBe(false);
    expect(cancelled.status).toBe("cancelled");
  });

  it("passes cancellation to the provider request and keeps provider failures sanitized", async () => {
    const controller = new AbortController();
    let receivedSignal: AbortSignal | undefined;
    const client = createLastFmClient({
      username: "user", apiKey: "secret-key",
      fetchFn: async (_input, init) => {
        receivedSignal = init?.signal as AbortSignal;
        throw new TypeError("fetch failed: https://ws.audioscrobbler.com/?api_key=secret-key");
      },
    });
    const result = await coordinateLastFmFetchWindow(client, {
      now: () => new Date(1_000_000), maxPages: 2, pageSize: 10, signal: controller.signal,
    });
    expect(receivedSignal).toBe(controller.signal);
    expect(result).toMatchObject({ status: "failed", error: { code: "network" } });
    expect(JSON.stringify(result)).not.toContain("secret-key");
  });

  it("rejects mismatched pages and changing page totals without advancement", async () => {
    const mismatched = await coordinateLastFmFetchWindow(async () => ({
      page: 2, records: [], totalPages: 2,
    }), { now: () => new Date(1_000_000), maxPages: 3, pageSize: 10 });
    expect(mismatched).toMatchObject({ status: "failed", advancementTimestamp: null, error: { code: "invalid-pagination" } });

    let page = 0;
    const changing = await coordinateLastFmFetchWindow(async () => ({
      page: ++page, records: [], totalPages: page === 1 ? 3 : 2,
    }), { now: () => new Date(1_000_000), maxPages: 3, pageSize: 10 });
    expect(changing).toMatchObject({ status: "failed", advancementTimestamp: null, error: { code: "invalid-pagination" } });
  });

  it("assigns same-second duplicate keys across pages consistently for overlapping windows", async () => {
    const run = async (from: number) => {
      const observedBounds: string[][] = [];
      const client = createLastFmClient({ username: "u", apiKey: "k", fetchFn: async input => {
        const page = Number(new URL(String(input)).searchParams.get("page"));
        const url = new URL(String(input));
        observedBounds.push([url.searchParams.get("from")!, url.searchParams.get("to")!]);
        const pageTracks = from === 299_999_000
          ? (page === 1 ? [track("299900000"), track("299900000")] : [track("299900000")])
          : (page === 1 ? [track("299900000")] : [track("299900000"), track("299900000")]);
        return response(String(page), "2", pageTracks);
      } });
      const result = await coordinateLastFmFetchWindow(client, {
        now: () => new Date(300_000_000_000), lastSyncedAt: new Date(from * 1000).toISOString(),
        maxPages: 2, pageSize: 10,
      });
      return { result, observedBounds };
    };
    const first = await run(299_999_000);
    const overlap = await run(299_999_001);
    expect(new Set(first.observedBounds.flatMap(bound => bound[0])).size).toBe(1);
    expect(new Set(overlap.observedBounds.flatMap(bound => bound[0])).size).toBe(1);
    expect(first.observedBounds[0]![0]).not.toBe(overlap.observedBounds[0]![0]);
    expect(first.result.status).toBe("complete");
    expect(overlap.result.status).toBe("complete");
    if (first.result.status === "complete" && overlap.result.status === "complete") {
      const firstKeys = first.result.records.map(record => record.sourceEventKey).sort();
      const overlapKeys = overlap.result.records.map(record => record.sourceEventKey).sort();
      expect(firstKeys).toEqual([
        "299900000:0:artist:song", "299900000:1:artist:song", "299900000:2:artist:song",
      ]);
      expect(overlapKeys).toEqual(firstKeys);
    }
  });

  it("exposes the next page and frozen bounds for incomplete in-memory continuation", async () => {
    const fetchPage = async (options: { page: number }) => ({
      page: options.page, records: [], totalPages: 3,
    });
    const result = await coordinateLastFmFetchWindow(fetchPage, {
      now: () => new Date(1_000_000), maxPages: 1, pageSize: 10,
    });
    expect(result).toMatchObject({
      status: "incomplete", advancementTimestamp: null,
      continuation: { from: 0, to: 1000, nextPage: 2, totalPages: 3 },
    });
    if (result.status !== "incomplete") throw new Error("expected an incomplete result");
    const resumed = await coordinateLastFmFetchWindow(fetchPage, {
      now: () => new Date(9_000_000), maxPages: 2, pageSize: 10,
      continuation: result.continuation, priorRecords: result.records,
    });
    expect(resumed).toMatchObject({ status: "complete", advancementTimestamp: 1000 });
  });
});
