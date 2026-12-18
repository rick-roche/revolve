import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrate } from "../migrations";
import { NodeSqliteDatabase } from "../node-driver";
import { executeMusicQuery } from "../query-executor";

describe("music query validation", () => {
  const context = { nowIso: "2026-12-18T00:00:00.000Z", seed: 1, catalogueRevision: "r1" };
  let db: NodeSqliteDatabase;

  beforeEach(() => {
    db = new NodeSqliteDatabase(":memory:");
    migrate(db);
  });
  afterEach(() => db.close());

  it.each([
    { all: [{ any: [{ field: "title", operator: "equals", value: true }] }] },
    { all: [{ field: "genre", operator: "in", value: "rock" }] },
    { any: [{ field: "favourite", operator: "eq", value: 1 }] },
    { all: [{ field: "releaseYear", operator: "between", value: ["1970", "1980"] }] },
    { all: [{ field: "title", operator: "equals", value: "ok", extra: true }] },
    { all: [{ field: "title", operator: "equals", value: "ok" }, null] },
    { field: "playCount", operator: "between", value: [-1, 0] },
    { field: "releaseYear", operator: "isUnknown", value: 1990 },
    { field: "releaseDate", operator: "before", value: "2026-02-30" },
    { field: "editionReleaseDate", operator: "between", value: ["2020", "2021-01-01"] },
    { field: "addedAt", operator: "olderThanDays", value: Number.MAX_VALUE },
  ])("returns INVALID_QUERY for malformed filters: %j", (filter) => {
    const result = executeMusicQuery(db, { version: 1, entity: "track", filter }, context);
    expect(result).toMatchObject({ ok: false, code: "INVALID_QUERY" });
  });

  it("bounds recursive traversal", () => {
    let filter: unknown = { field: "title", operator: "equals", value: "x" };
    for (let i = 0; i < 10_000; i++) filter = { all: [filter] };
    expect(executeMusicQuery(db, { version: 1, entity: "track", filter }, context))
      .toMatchObject({ ok: false, code: "INVALID_QUERY" });
  });

  it("counts children toward the node budget", () => {
    const child = { field: "title", operator: "equals", value: "x" };
    const all = Array.from({ length: 100 }, () => child);
    expect(executeMusicQuery(db, { version: 1, entity: "track", filter: { all } }, context))
      .toMatchObject({ ok: false, code: "INVALID_QUERY" });
  });

  it.each([
    ["artist", "releaseYear"],
    ["album", "albumTitle"],
    ["track", "genre"],
  ])("rejects unsupported %s sort on %s", (entity, field) => {
    const orderBy = [{ field, direction: "asc" }];
    expect(executeMusicQuery(db, { version: 1, entity, orderBy }, context))
      .toMatchObject({ ok: false, code: "INVALID_QUERY" });
  });
});
