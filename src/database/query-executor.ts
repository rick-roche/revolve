import type { Result } from "../contracts/common";
import type { QueryResult } from "../contracts/query";
import { compileMusicQuery } from "../domain/query/sql-compiler";
import type { SqlDatabase, SqlRow, SqlValue } from "./driver";

type QueryContext = { nowIso: string; seed: number; catalogueRevision: string; cursor?: string; pageSize?: number };
type Cursor = { offset: number; seed: number; queryKey: string };

function decodeCursor(value: string): Cursor | null {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object") return null;
    const cursor = parsed as Partial<Cursor>;
    return Number.isSafeInteger(cursor.offset) && (cursor.offset ?? -1) >= 0 &&
      typeof cursor.queryKey === "string" && Number.isSafeInteger(cursor.seed)
      ? cursor as Cursor : null;
  } catch { return null; }
}

export function executeMusicQuery(
  db: SqlDatabase,
  rawQuery: unknown,
  context: QueryContext,
): Result<QueryResult<SqlRow>> {
  const cursor = context.cursor === undefined ? null : decodeCursor(context.cursor);
  if (context.cursor !== undefined && !cursor) {
    return { ok: false, code: "INVALID_QUERY", message: "Invalid query cursor", retryable: false };
  }
  const offset = cursor?.offset ?? 0;
  const compiled = compileMusicQuery(rawQuery, { ...context, offset });
  if (!compiled.ok) return compiled;
  const query = compiled.value;
  // Exclude the page size and offset bindings; all eligibility and rank inputs must match.
  const queryKey = JSON.stringify([query.sql, query.params.slice(0, -2), query.queryLimit]);
  if (cursor && (cursor.seed !== context.seed || cursor.queryKey !== queryKey)) {
    return { ok: false, code: "INVALID_QUERY", message: "Query cursor is stale", retryable: false };
  }
  const toSqlValues = (values: unknown[]): SqlValue[] => values.map(value => {
    if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "bigint" || value instanceof Uint8Array) return value;
    throw new TypeError("Query compiler produced an unsupported SQLite parameter");
  });
  const countParams = toSqlValues(query.countParams);
  const countRow = db.prepare(query.countSql).get(...countParams);
  const totalCount = Number(countRow?.["COUNT(*)"] ?? Object.values(countRow ?? {})[0] ?? 0);
  const items = db.prepare(query.sql).all(...toSqlValues(query.params));
  const nextOffset = offset + items.length;
  const nextCursor = nextOffset < Math.min(totalCount, query.queryLimit)
    ? JSON.stringify({ offset: nextOffset, seed: context.seed, queryKey } satisfies Cursor)
    : null;
  return { ok: true, value: {
    items, totalCount, returnedCount: items.length,
    catalogueRevision: context.catalogueRevision, seed: String(context.seed), nextCursor,
  } };
}
