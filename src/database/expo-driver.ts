import { openDatabaseSync, type SQLiteDatabase } from "expo-sqlite";
import type { SqlDatabase, SqlRow, SqlStatement, SqlValue } from "./driver";
import { migrate } from "./migrations";

const initializedDatabases = new Set<string>();
/** Expo SQLite adapter. Keep this module out of Node and domain import graphs. */
export class ExpoSqliteDatabase implements SqlDatabase {
  constructor(private readonly database: SQLiteDatabase) {}

  exec(sql: string): void {
    this.database.execSync(sql);
  }

  prepare(sql: string): SqlStatement {
    const bind = (values: SqlValue[]) => values.map(value => {
      if (typeof value !== "bigint") return value;
      const integer = Number(value);
      if (!Number.isSafeInteger(integer)) throw new RangeError("SQLite integer parameter exceeds the safe numeric range");
      return integer;
    });
    const invoke = <T>(operation: (statement: ReturnType<SQLiteDatabase["prepareSync"]>) => T): T => {
      const statement = this.database.prepareSync(sql);
      let failed = false;
      try {
        return operation(statement);
      } catch (error) {
        failed = true;
        throw error;
      } finally {
        if (failed) {
          try { statement.finalizeSync(); } catch { /* Preserve the operation error. */ }
        } else {
          statement.finalizeSync();
        }
      }
    };
    return {
      run: (...values: SqlValue[]) => invoke(statement => {
        const result = statement.executeSync(...bind(values));
        return { changes: result.changes, lastInsertRowid: result.lastInsertRowId };
      }),
      get: (...values: SqlValue[]) => invoke(statement => statement.executeSync<SqlRow>(...bind(values)).getFirstSync() ?? undefined),
      all: (...values: SqlValue[]) => invoke(statement => statement.executeSync<SqlRow>(...bind(values)).getAllSync()),
    };
  }

  transaction<T>(operation: () => T): T {
    this.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      this.exec("COMMIT");
      return result;
    } catch (error) {
      try { this.exec("ROLLBACK"); } catch { /* Preserve the operation or commit error. */ }
      throw error;
    }
  }

  close(): void {
    this.database.closeSync();
  }
}

/** Opens the durable app-local catalogue database and applies current migrations. */
export function openAppDatabase(): ExpoSqliteDatabase {
  return openDatabase("revolve.db");
}

/** Opens the durable demo catalogue without mixing it with the user's library. */
export function openDemoDatabase(): ExpoSqliteDatabase {
  return openDatabase("revolve-demo.db");
}

function openDatabase(name: string): ExpoSqliteDatabase {
  // Disable expo-sqlite's close-time sqlite3_next_stmt sweep: it finalizes
  // FTS5's internal cached statements before sqlite3_close(), causing a native
  // double-free SIGSEGV in sqlite3Fts5IndexClose. ExpoSqliteDatabase finalizes
  // every statement it prepares in its own finally block.
  const db = new ExpoSqliteDatabase(openDatabaseSync(name, {
    useNewConnection: true,
    finalizeUnusedStatementsBeforeClosing: false,
  }));
  try {
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA foreign_keys = ON");
    if (!initializedDatabases.has(name)) {
      db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS _fts5_probe USING fts5(value)");
      db.exec("DROP TABLE _fts5_probe");
      migrate(db);
      initializedDatabases.add(name);
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
