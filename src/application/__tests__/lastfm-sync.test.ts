import { describe, expect, it } from "vitest";
import { syncLastFmHistory } from "../lastfm-sync";
import { NodeSqliteDatabase } from "../../database/node-driver";
import { migrate } from "../../database/migrations";
import { publishCatalogue } from "../../database/catalogue-publisher";

const deps = { idGenerator: () => crypto.randomUUID(), clock: { now: () => new Date("2026-01-02T00:00:00.000Z") } };
const track = (name: string) => ({ artist: { "#text": "Fixture Artist" }, album: { "#text": "Fixture Album" }, name, date: { uts: "1767225600" } });
const page = (items: ReturnType<typeof track>[], number: number, total: number) => new Response(JSON.stringify({
  recenttracks: { track: items, "@attr": { page: String(number), perPage: "1", total: String(total), totalPages: String(total) } },
}));
const openDb = () => { const db = new NodeSqliteDatabase(":memory:"); migrate(db); return db; };
const sync = (db: NodeSqliteDatabase, options: Partial<Parameters<typeof syncLastFmHistory>[2]> = {}) =>
  syncLastFmHistory(db, deps, { optIn: true, credentials: { username: "user", apiKey: "secret-api-key" }, pageSize: 1, ...options });

describe("Last.fm durable sync", () => {
  it("skips opt-out before making a request", async () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    let calls = 0;
    const result = await syncLastFmHistory(db, { idGenerator: () => crypto.randomUUID(), clock: { now: () => new Date("2026-01-02T00:00:00.000Z") } }, {
      optIn: false, credentials: { username: "user", apiKey: "secret" }, fetchFn: async () => { calls++; return new Response(); },
    });
    expect(result).toEqual({ status: "skipped", reason: "opt_in_required" });
    expect(calls).toBe(0);
    expect(db.prepare("SELECT count(*) AS count FROM sync_state").get()).toEqual({ count: 0 });
    db.close();
  });

  it("commits a complete window and persists its advancement timestamp", async () => {
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    const result = await syncLastFmHistory(db, { idGenerator: () => crypto.randomUUID(), clock: { now: () => new Date("2026-01-02T00:00:00.000Z") } }, {
      optIn: true, credentials: { username: "user", apiKey: "secret" },
      fetchFn: async () => new Response(JSON.stringify({ recenttracks: { track: [], "@attr": { page: "1", perPage: "10", total: "0", totalPages: "0" } } })),
      pageSize: 10,
    });
    expect(result).toEqual({ status: "complete", imported: 0, matched: 0, unmatched: 0, lastSyncedAt: "2026-01-02T00:00:00.000Z" });
    expect(db.prepare("SELECT last_synced_at FROM sync_state WHERE provider='lastfm'").get()).toEqual({ last_synced_at: "2026-01-02T00:00:00.000Z" });
    db.close();
  });

  it("skips when credentials are missing without fetching", async () => {
    const db = openDb();
    let calls = 0;
    expect(await sync(db, { credentials: null, fetchFn: async () => { calls++; return new Response(); } }))
      .toEqual({ status: "skipped", reason: "credentials_missing" });
    expect(calls).toBe(0);
    db.close();
  });

  it("matches complete pages, updates stats, advances, and safely re-syncs overlap", async () => {
    const db = openDb();
    publishCatalogue(db, { providerId: "fixture", revision: "r1", snapshot: {
      artists: [{ sourceKey: "artist", name: "Fixture Artist" }], genres: [],
      albums: [{ sourceKey: "album", title: "Fixture Album", albumArtistKey: "artist" }],
      tracks: [{ sourceKey: "track", albumKey: "album", title: "Known", playableRef: "fixture:known", artistKeys: ["artist"] }],
    } }, deps);
    let calls = 0;
    const result = await sync(db, { fetchFn: async (input) => {
      calls++;
      const url = new URL(String(input));
      return Number(url.searchParams.get("page")) === 1 ? page([track("Known")], 1, 2) : page([track("Unknown")], 2, 2);
    } });
    expect(result).toMatchObject({ status: "complete", imported: 2, matched: 1, unmatched: 1, lastSyncedAt: "2026-01-02T00:00:00.000Z" });
    expect(db.prepare("SELECT status FROM listening_events ORDER BY started_at").all()).toEqual([{ status: "matched" }, { status: "unresolved" }]);
    expect(Number(db.prepare("SELECT COUNT(*) AS count FROM listening_stats").get()?.count)).toBeGreaterThan(0);
    expect(db.prepare("SELECT last_synced_at FROM sync_state WHERE provider='lastfm'").get()).toEqual({ last_synced_at: "2026-01-02T00:00:00.000Z" });
    const repeated = await sync(db, { fetchFn: async (input) => {
      const url = new URL(String(input));
      return Number(url.searchParams.get("page")) === 1 ? page([track("Known")], 1, 2) : page([track("Unknown")], 2, 2);
    } });
    expect(repeated).toMatchObject({ status: "complete", imported: 0, matched: 1, unmatched: 1 });
    expect(db.prepare("SELECT COUNT(*) AS count FROM listening_events").get()).toEqual({ count: 2 });
    expect(calls).toBe(2);
    db.close();
  });

  it("commits incomplete records without advancing, then resumes and advances", async () => {
    const db = openDb();
    const first = await sync(db, { maxPages: 1, fetchFn: async () => page([track("Known")], 1, 2) });
    expect(first).toMatchObject({ status: "incomplete", imported: 1 });
    if (first.status !== "incomplete") throw new Error("Expected incomplete window");
    expect(db.prepare("SELECT last_synced_at FROM sync_state WHERE provider='lastfm'").get()?.last_synced_at).toBeNull();
    expect(db.prepare("SELECT COUNT(*) AS count FROM listening_observations").get()).toEqual({ count: 1 });
    const resumed = await sync(db, { continuation: first.continuation, priorRecords: first.priorRecords, fetchFn: async () => page([track("Unknown")], 2, 2) });
    expect(resumed).toMatchObject({ status: "complete", imported: 1, unmatched: 2 });
    expect(db.prepare("SELECT last_synced_at FROM sync_state WHERE provider='lastfm'").get()).toEqual({ last_synced_at: "2026-01-02T00:00:00.000Z" });
    db.close();
  });

  it("persists continuation checkpoint and resumes without in-memory priorRecords after restart", async () => {
    const db = openDb();
    const { getLastFmSyncStatus } = await import("../../database/history-import");
    const first = await sync(db, { maxPages: 1, fetchFn: async () => page([track("Known")], 1, 2) });
    expect(first.status).toBe("incomplete");
    const status = getLastFmSyncStatus(db);
    expect(status.lastSyncedAt).toBeNull();
    expect(status.continuation).toMatchObject({ nextPage: 2, totalPages: 2, pageSize: 1, total: 2 });

    const requestedPages: number[] = [];
    const resumed = await sync(db, {
      continuation: status.continuation!,
      fetchFn: async input => {
        const requested = Number(new URL(String(input)).searchParams.get("page"));
        requestedPages.push(requested);
        return page([track("Unknown")], requested, 2);
      },
    });
    expect(requestedPages).toEqual([2]);
    expect(resumed).toMatchObject({ status: "complete", imported: 1, unmatched: 2 });
    expect(getLastFmSyncStatus(db).continuation).toBeNull();
    expect(getLastFmSyncStatus(db).lastSyncedAt).toBe("2026-01-02T00:00:00.000Z");
    db.close();
  });

  it("sanitizes HTTP and network failures without advancing", async () => {
    const db = openDb();
    for (const fetchFn of [
      async () => new Response("denied", { status: 403 }),
      async () => { throw new Error("secret-api-key leaked by network"); },
    ]) {
      const result = await sync(db, { fetchFn });
      expect(result.status).toBe("failed");
      if (result.status === "failed") expect(result.message).not.toContain("secret-api-key");
      expect(db.prepare("SELECT last_synced_at FROM sync_state WHERE provider='lastfm'").get()).toBeUndefined();
    }
    db.close();
  });

  it("does not advance a cancelled sync", async () => {
    const db = openDb();
    const controller = new AbortController();
    controller.abort();
    const result = await sync(db, { signal: controller.signal, fetchFn: async () => page([track("Known")], 1, 1) });
    expect(result).toEqual({ status: "cancelled", imported: 0, matched: 0, unmatched: 0 });
    expect(db.prepare("SELECT last_synced_at FROM sync_state WHERE provider='lastfm'").get()).toBeUndefined();
    db.close();
  });
});
