import { beforeEach, describe, expect, it, vi } from "vitest";
import { ExpoSqliteDatabase, openAppDatabase, openDemoDatabase } from "../expo-driver";

const { openDatabaseSync } = vi.hoisted(() => ({ openDatabaseSync: vi.fn() }));
vi.mock("expo-sqlite", () => ({ openDatabaseSync }));

describe("Expo SQLite adapter lifetimes", () => {
  const finalized = vi.fn();
  const executeSync = vi.fn(() => ({
    changes: 1,
    lastInsertRowId: 2,
    getFirstSync: () => ({ value: "ok" }),
    getAllSync: () => [{ value: "ok" }],
  }));
  const nativeDb = {
    execSync: vi.fn(),
    prepareSync: vi.fn(() => ({ executeSync, finalizeSync: finalized })),
    closeSync: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    openDatabaseSync.mockReturnValue(nativeDb);
  });

  it("finalizes each native statement after every logical statement invocation", () => {
    const db = new ExpoSqliteDatabase(nativeDb as never);
    const query = db.prepare("SELECT ?");
    expect(query.get("one")).toEqual({ value: "ok" });
    expect(query.get("two")).toEqual({ value: "ok" });
    expect(nativeDb.prepareSync).toHaveBeenCalledTimes(2);
    expect(finalized).toHaveBeenCalledTimes(2);
  });

  it("keeps the operation failure if rollback also fails", () => {
    const operationError = new Error("operation failed");
    const rollbackError = new Error("rollback failed");
    nativeDb.execSync.mockImplementation((sql: string) => {
      if (sql === "ROLLBACK") throw rollbackError;
    });
    const db = new ExpoSqliteDatabase(nativeDb as never);
    expect(() => db.transaction(() => { throw operationError; })).toThrow(operationError);
  });

  it("runs the FTS5 initialization probe only once per database name", () => {
    nativeDb.execSync.mockClear();
    openAppDatabase();
    const firstOpenProbeCalls = nativeDb.execSync.mock.calls.filter(([sql]) => sql.includes("_fts5_probe")).length;
    expect(firstOpenProbeCalls).toBe(2);
    nativeDb.execSync.mockClear();
    openAppDatabase();
    expect(nativeDb.execSync.mock.calls.filter(([sql]) => sql.includes("_fts5_probe"))).toHaveLength(0);
  });

  it("opens separate durable demo and app databases", () => {
    openDemoDatabase();
    expect(openDatabaseSync).toHaveBeenLastCalledWith("revolve-demo.db", {
      useNewConnection: true,
      finalizeUnusedStatementsBeforeClosing: false,
    });
    openAppDatabase();
    expect(openDatabaseSync).toHaveBeenLastCalledWith("revolve.db", {
      useNewConnection: true,
      finalizeUnusedStatementsBeforeClosing: false,
    });
  });
});
