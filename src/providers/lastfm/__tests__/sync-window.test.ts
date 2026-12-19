import { describe, expect, it } from "vitest";
import { createLastFmClient } from "../lastfm-client";
import { coordinateLastFmFetchWindow } from "../sync-window";

const response = (page: string, totalPages: string, tracks: unknown[] = [], perPage = "10", total = String(Number(totalPages) * Number(perPage)) ) => new Response(JSON.stringify({
  recenttracks: { track: tracks, "@attr": { page, totalPages, perPage, total } },
}));
const track = (uts: string, name = "Song") => ({ artist: "Artist", name, date: { uts } });

describe("Last.fm bounded foreground fetch window", () => {
  it("freezes an inclusive bounded window across pages and completes only after all pages", async () => {
    const calls: URL[] = [];
    const client = createLastFmClient({ username: "user", apiKey: "key", fetchFn: async input => {
      const url = new URL(String(input));
      calls.push(url);
      const page = Number(url.searchParams.get("page"));
      return response(String(page), "2", Array.from({ length: page === 1 ? 10 : 1 }, (_, index) => track(String(100 + index))), "10", "11");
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
    expect(result.records).toHaveLength(11);
  });

  it("does not advance an incomplete bounded run and reports same-second records and now-playing exclusion", async () => {
    const client = createLastFmClient({ username: "u", apiKey: "k", fetchFn: async input => {
      const page = new URL(String(input)).searchParams.get("page")!;
      return response(page, "2", [track("100"), track("100"), { artist: "A", name: "Live", "@attr": { nowplaying: "true" } },
        ...Array.from({ length: 7 }, (_, index) => track(String(101 + index)))], "10", "20");
    } });
    const result = await coordinateLastFmFetchWindow(client, { now: () => new Date(1_000_000), maxPages: 1, pageSize: 10 });
    expect(result.status).toBe("incomplete");
    expect(result.advancementTimestamp).toBeNull();
    expect(result.records.map(record => record.sourceEventKey)).toContain("100:1:artist:song");
  });

  it("checks cancellation before and after the inter-page wait", async () => {
    const controller = new AbortController();
    const client = async (options: { page: number }) => ({ page: options.page, records: [], totalPages: 2, pageSize: 10, total: 20, rawTrackCount: 10, nowPlayingCount: 0 });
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
    const cancelled = await coordinateLastFmFetchWindow(async () => { called = true; return { page: 1, records: [], totalPages: 1, pageSize: 10, total: 10, rawTrackCount: 10, nowPlayingCount: 0 }; }, {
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
      page: 2, records: [], totalPages: 2, pageSize: 10, total: 20, rawTrackCount: 10, nowPlayingCount: 0,
    }), { now: () => new Date(1_000_000), maxPages: 3, pageSize: 10 });
    expect(mismatched).toMatchObject({ status: "failed", advancementTimestamp: null, error: { code: "invalid-pagination" } });

    let page = 0;
    const changing = await coordinateLastFmFetchWindow(async () => ({
      page: ++page, records: [], totalPages: page === 1 ? 3 : 2, pageSize: 10, total: 30, rawTrackCount: 10, nowPlayingCount: 0,
    }), { now: () => new Date(1_000_000), maxPages: 3, pageSize: 10 });
    expect(changing).toMatchObject({ status: "failed", advancementTimestamp: null, error: { code: "invalid-pagination" } });
  });

  it("rejects a changed total within a run even when page totals and counts fit", async () => {
    let page = 0;
    const changing = await coordinateLastFmFetchWindow(async () => {
      page++;
      const total = page === 1 ? 20 : 19;
      const rawTrackCount = page === 1 ? 10 : 9;
      return {
        page, records: [], totalPages: 2, pageSize: 10, total, rawTrackCount, nowPlayingCount: 0,
      };
    }, { now: () => new Date(1_000_000), maxPages: 2, pageSize: 10 });
    expect(changing).toMatchObject({
      status: "failed", advancementTimestamp: null, error: { code: "invalid-pagination" },
    });
  });

  it("assigns same-second duplicate keys across pages consistently for overlapping windows", async () => {
    const run = async (from: number) => {
      const observedBounds: string[][] = [];
      const client = createLastFmClient({ username: "u", apiKey: "k", fetchFn: async input => {
        const page = Number(new URL(String(input)).searchParams.get("page"));
        const url = new URL(String(input));
        observedBounds.push([url.searchParams.get("from")!, url.searchParams.get("to")!]);
        const pageTracks = from === 299_999_000
          ? (page === 1 ? [track("299900000"), track("299900000")] : [track("299900000"), track("299900000", "Other")])
          : (page === 1 ? [track("299900000"), track("299900000", "Other")] : [track("299900000"), track("299900000")]);
        return response(String(page), "2", pageTracks, "2", "4");
      } });
      const result = await coordinateLastFmFetchWindow(client, {
        now: () => new Date(300_000_000_000), lastSyncedAt: new Date(from * 1000).toISOString(),
        maxPages: 2, pageSize: 2,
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
    expect([...firstKeys].sort()).toEqual([...overlapKeys].sort());
    }
  });

  it("exposes the next page and frozen bounds for incomplete in-memory continuation", async () => {
    const fetchPage = async (options: { page: number }) => ({
      page: options.page, records: [], totalPages: 3, pageSize: 10, total: 30, rawTrackCount: 10, nowPlayingCount: 0,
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

  it("rejects continuation when page size or retained records are missing", async () => {
    let calls = 0;
    const fetchPage = async (options: { page: number }) => {
      calls++;
      return { page: options.page, records: [], totalPages: 2, pageSize: 10, total: 20, rawTrackCount: 10, nowPlayingCount: 0 };
    };
    const first = await coordinateLastFmFetchWindow(fetchPage, {
      now: () => new Date(1_000_000), maxPages: 1, pageSize: 10,
    });
    if (first.status !== "incomplete") throw new Error("expected an incomplete result");
    const beforeInvalidResume = calls;
    const wrongSize = await coordinateLastFmFetchWindow(fetchPage, {
      now: () => new Date(9_000_000), maxPages: 2, pageSize: 20,
      continuation: first.continuation, priorRecords: first.records,
    });
    expect(wrongSize).toMatchObject({ status: "failed", error: { code: "invalid-pagination" } });
    const missingRecords = await coordinateLastFmFetchWindow(fetchPage, {
      now: () => new Date(9_000_000), maxPages: 2, pageSize: 10,
      continuation: first.continuation,
    });
    expect(missingRecords).toMatchObject({ status: "failed", error: { code: "invalid-pagination" } });
    expect(calls).toBe(beforeInvalidResume);
  });

  it("rejects short non-final API pages but accepts the documented empty result", async () => {
    const short = createLastFmClient({
      username: "u", apiKey: "k",
      fetchFn: async () => response("1", "2", [track("100")], "10", "20"),
    });
    const shortResult = await coordinateLastFmFetchWindow(short, {
      now: () => new Date(1_000_000), maxPages: 2, pageSize: 10,
    });
    expect(shortResult).toMatchObject({ status: "failed", error: { code: "invalid-pagination" } });

    const empty = createLastFmClient({
      username: "u", apiKey: "k",
       fetchFn: async () => response("1", "0", [], "10", "0"),
    });
    expect(await coordinateLastFmFetchWindow(empty, {
      now: () => new Date(1_000_000), maxPages: 2, pageSize: 10,
    })).toMatchObject({ status: "complete", records: [], advancementTimestamp: 1000 });
  });
});
