import { describe, expect, it } from "vitest";
import { syncLastFmHistory } from "../lastfm-sync";
import { NodeSqliteDatabase } from "../../database/node-driver";
import { migrate } from "../../database/migrations";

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
});
