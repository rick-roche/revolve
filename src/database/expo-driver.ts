import { openDatabaseSync, type SQLiteDatabase } from "expo-sqlite";
import type { SqlDatabase, SqlRow, SqlStatement, SqlValue } from "./driver";
import { migrate } from "./migrations";

/** Expo SQLite adapter. Keep this module out of Node and domain import graphs. */
export class ExpoSqliteDatabase implements SqlDatabase {
  constructor(private readonly database: SQLiteDatabase) {}

  exec(sql: string): void {
    this.database.execSync(sql);
  }

  prepare(sql: string): SqlStatement {
    const statement = this.database.prepareSync(sql);
    const bind = (values: SqlValue[]) => values.map(value => {
      if (typeof value !== "bigint") return value;
      const integer = Number(value);
      if (!Number.isSafeInteger(integer)) throw new RangeError("SQLite integer parameter exceeds the safe numeric range");
      return integer;
    });
    return {
      run: (...values: SqlValue[]) => {
        const result = statement.executeSync(...bind(values));
        return { changes: result.changes, lastInsertRowid: result.lastInsertRowId };
      },
      get: (...values: SqlValue[]) => statement.executeSync<SqlRow>(...bind(values)).getFirstSync() ?? undefined,
      all: (...values: SqlValue[]) => statement.executeSync<SqlRow>(...bind(values)).getAllSync(),
    };
  }

  transaction<T>(operation: () => T): T {
    this.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      this.exec("COMMIT");
      return result;
    } catch (error) {
      this.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void {
    this.database.closeSync();
  }
}

/** Opens the durable app-local catalogue database and applies current migrations. */
export function openAppDatabase(): ExpoSqliteDatabase {
  const db = new ExpoSqliteDatabase(openDatabaseSync("revolve.db"));
  try {
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA foreign_keys = ON");
    db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS _fts5_probe USING fts5(value)");
    db.exec("DROP TABLE _fts5_probe");
    migrate(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
