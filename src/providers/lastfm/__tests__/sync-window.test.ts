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
    const client = async () => ({ records: [], totalPages: 2 });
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
    expect(failed).toMatchObject({ status: "failed", advancementTimestamp: null, error: expect.any(Error) });
    const controller = new AbortController();
    controller.abort();
    let called = false;
    const cancelled = await coordinateLastFmFetchWindow(async () => { called = true; return { records: [], totalPages: 1 }; }, {
      now: () => new Date(1_000_000), maxPages: 2, pageSize: 10, signal: controller.signal,
    });
    expect(called).toBe(false);
    expect(cancelled.status).toBe("cancelled");
  });
});
