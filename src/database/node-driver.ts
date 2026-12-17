import { DatabaseSync } from "node:sqlite";
import type { SqlDatabase, SqlStatement, SqlValue } from "./driver";

/** Node-only SQLite adapter for integration tests; never import from Expo runtime. */
export class NodeSqliteDatabase implements SqlDatabase {
  private readonly database: DatabaseSync;
  constructor(path: string) {
    this.database = new DatabaseSync(path);
  }
  exec(sql: string): void { this.database.exec(sql); }
  prepare(sql: string): SqlStatement {
    const statement = this.database.prepare(sql);
    return {
      run: (...values: SqlValue[]) => statement.run(...values),
      get: (...values: SqlValue[]) => statement.get(...values),
      all: (...values: SqlValue[]) => statement.all(...values),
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
  close(): void { this.database.close(); }
}
