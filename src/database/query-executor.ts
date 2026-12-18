import type { Result } from "../contracts/common";
import type { QueryResult } from "../contracts/query";
import { compileMusicQuery } from "../domain/query/sql-compiler";
import type { SqlDatabase, SqlRow, SqlValue } from "./driver";

type QueryContext = { nowIso: string; seed: number; catalogueRevision: string; cursor?: string };
type Cursor = { offset: number; catalogueRevision: string; seed: number };

function decodeCursor(value: string): Cursor | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object") return null;
    const cursor = parsed as Partial<Cursor>;
    return Number.isSafeInteger(cursor.offset) && (cursor.offset ?? -1) >= 0 &&
      typeof cursor.catalogueRevision === "string" && Number.isSafeInteger(cursor.seed)
      ? cursor as Cursor : null;
  } catch { return null; }
}

export function executeMusicQuery(
  db: SqlDatabase,
  rawQuery: unknown,
  context: QueryContext,
): Result<QueryResult<SqlRow>> {
  let offset = 0;
  if (context.cursor !== undefined) {
    const cursor = decodeCursor(context.cursor);
    if (!cursor) return { ok: false, code: "INVALID_QUERY", message: "Invalid query cursor", retryable: false };
    if (cursor.catalogueRevision !== context.catalogueRevision || cursor.seed !== context.seed) {
      return { ok: false, code: "INVALID_QUERY", message: "Query cursor is stale", retryable: false };
    }
    offset = cursor.offset;
  }
  const compiled = compileMusicQuery(rawQuery, { ...context, offset });
  if (!compiled.ok) return compiled;
  const query = compiled.value;
  const randomOrders = Array.isArray((rawQuery as { orderBy?: unknown[] } | null)?.orderBy)
    ? ((rawQuery as { orderBy: { field: string }[] }).orderBy.filter(item => item.field === "random").length * 2)
    : 0;
  const toSqlValues = (values: unknown[]): SqlValue[] => values.map(value => {
    if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "bigint" || value instanceof Uint8Array) return value;
    throw new TypeError("Query compiler produced an unsupported SQLite parameter");
  });
  const countParams = toSqlValues(query.params.slice(0, query.params.length - randomOrders - 2));
  const countRow = db.prepare(query.countSql).get(...countParams);
  const totalCount = Number(countRow?.["COUNT(*)"] ?? Object.values(countRow ?? {})[0] ?? 0);
  const items = db.prepare(query.sql).all(...toSqlValues(query.params));
  const nextOffset = offset + items.length;
  const nextCursor = nextOffset < totalCount
    ? Buffer.from(JSON.stringify({ offset: nextOffset, catalogueRevision: context.catalogueRevision, seed: context.seed })).toString("base64url")
    : null;
  return { ok: true, value: {
    items, totalCount, returnedCount: items.length,
    catalogueRevision: context.catalogueRevision, seed: String(context.seed), nextCursor,
  } };
}
