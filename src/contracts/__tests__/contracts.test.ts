import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import example from "../../../contracts/example-query.json";
import { MusicQuerySchema } from "../query";
import { PlaybackCommandSchema, QueueSnapshotSchema, TargetSchema, PlaybackStateSchema } from "../providers";
import { ReleaseDateSchema, ResultSchema } from "../common";

describe("versioned music query", () => {
  it("accepts the reference query", () => {
    const parsed = MusicQuerySchema.safeParse(example);
    expect(parsed.success, parsed.success ? undefined : JSON.stringify(parsed.error.issues)).toBe(true);
  });
  it.each([
    { version: 2, entity: "album" },
    { version: 1, entity: "album", filter: { all: [] } },
    { version: 1, entity: "album", filter: { field: "albumTitle", operator: "contains", value: "x" } },
    { version: 1, entity: "album", filter: { field: "title", operator: "between", value: ["z", "a"] } },
    { version: 1, entity: "album", limit: 65001 },
    { version: 1, entity: "album", filter: { field: "title", operator: "equals", value: "x".repeat(257) } },
    { version: 1, entity: "album", filter: { field: "title", operator: "isUnknown", value: true } },
  ])("rejects invalid query %#", q => expect(MusicQuerySchema.safeParse(q).success).toBe(false));
  it("rejects excessive node count and nesting", () => {
    expect(MusicQuerySchema.safeParse({ version: 1, entity: "album", filter: { all: Array.from({ length: 100 }, () => ({ field: "title", operator: "equals", value: "a" })) } }).success).toBe(false);
    let deep: unknown = { field: "title", operator: "equals", value: "a" };
    for (let i = 0; i < 9; i++) deep = { all: [deep] };
    expect(MusicQuerySchema.safeParse({ version: 1, entity: "album", filter: deep }).success).toBe(false);
  });
  it("preserves valid bounded queries", () => fc.assert(fc.property(fc.integer({ min: 1, max: 65000 }), limit => MusicQuerySchema.safeParse({ version: 1, entity: "track", limit }).success)));
});

describe("runtime contracts", () => {
  it("validates representative playback commands and rejects unsafe values", () => {
    const base = { commandId: "c", targetId: "t", expectedCoordinatorId: "r" };
    expect(PlaybackCommandSchema.safeParse({ ...base, type: "setVolume", volume: 100 }).success).toBe(true);
    expect(PlaybackCommandSchema.safeParse({ ...base, type: "setVolume", volume: 101 }).success).toBe(false);
    expect(PlaybackCommandSchema.safeParse({ ...base, type: "removeQueueItem", occurrenceId: "o", expectedQueueRevision: "r" }).success).toBe(true);
  });
  it("validates release dates and discriminated results", () => {
    expect(ReleaseDateSchema.safeParse({ value: "2024-02-29", precision: "exact", source: "manual" }).success).toBe(true);
    expect(ReleaseDateSchema.safeParse({ value: "2023-02-29", precision: "exact", source: "manual" }).success).toBe(false);
    const schema = ResultSchema(QueueSnapshotSchema);
    expect(schema.safeParse({ ok: false, code: "QUEUE_CONFLICT", message: "stale", retryable: true }).success).toBe(true);
    expect(schema.safeParse({ ok: true, value: { targetId: "t", revision: "1", items: [], observedAt: "2024-01-01T00:00:00Z" } }).success).toBe(true);
    expect(schema.safeParse({ ok: true, value: {} }).success).toBe(false);
  });
  it("validates provider snapshots and rejects malformed values", () => {
    expect(QueueSnapshotSchema.safeParse({ targetId: "t", revision: "r1", items: [{ occurrenceId: "o", title: "Track" }], observedAt: "2024-01-01T00:00:00Z" }).success).toBe(true);
    expect(QueueSnapshotSchema.safeParse({ targetId: "t", revision: "r1", items: [{ title: "Track" }], observedAt: "bad" }).success).toBe(false);
    expect(TargetSchema.safeParse({ id: "t", name: "Living room", coordinatorId: "t", roomIds: ["t"], capabilities: { play: { status: "supported" } } }).success).toBe(true);
    expect(PlaybackStateSchema.safeParse({ targetId: "t", status: "playing", observedAt: "2024-01-01T00:00:00Z", source: "local", positionSeconds: -1 }).success).toBe(false);
  });
});
