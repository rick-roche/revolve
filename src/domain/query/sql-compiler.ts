import { MusicQuerySchema, type MusicQuery } from "../../contracts/query";
import type { Result } from "../../contracts/common";
import { normalizeQueryText } from "./normalize-text";

export type CompiledMusicQuery = { sql: string; countSql: string; countParams: unknown[]; params: unknown[]; entity: MusicQuery["entity"]; limit: number; offset: number; queryLimit: number };
type Context = { nowIso: string; seed: number; catalogueRevision: string; offset?: number; pageSize?: number };
const tables = { album: "albums", artist: "artists", track: "tracks", label: "labels" } as const;
const dateColumns = { releaseDate: "release_date", editionReleaseDate: "edition_release_date" } as const;
const minimumIsoInstant = "0000-01-01T00:00:00.000Z";

export function compileMusicQuery(rawQuery: unknown, context: Context): Result<CompiledMusicQuery> {
  const parsed = MusicQuerySchema.safeParse(rawQuery);
  if (!parsed.success) return { ok: false, code: "INVALID_QUERY", message: parsed.error.message, retryable: false };
  if (context.pageSize !== undefined && (!Number.isSafeInteger(context.pageSize) || context.pageSize < 1)) {
    return { ok: false, code: "INVALID_QUERY", message: "Invalid page size", retryable: false };
  }
  const nowMs = Date.parse(context.nowIso);
  if (!Number.isFinite(nowMs)) return { ok: false, code: "INVALID_QUERY", message: "Invalid query clock", retryable: false };
  const query = parsed.data, params: unknown[] = [];
  const entity = query.entity;
  const albumColumn = (column: string) => entity === "album" ? `e.${column}`
    : `(SELECT a.${column} FROM albums a WHERE a.identity_id=e.album_id)`;
  const fieldSql: Record<string, string> = {
    title: entity === "label" ? "e.normalized_name" : "e.query_title",
    albumTitle: albumColumn("query_title"),
    releaseYear: albumColumn("release_year"),
    releaseDate: albumColumn("release_date_start"),
    editionReleaseDate: albumColumn("edition_release_date_start"),
    addedAt: "e.added_at",
    durationSeconds: entity === "album"
      ? `(SELECT CASE WHEN COUNT(t.duration_seconds) = COUNT(*) THEN SUM(t.duration_seconds) END
          FROM tracks t WHERE t.album_id=e.identity_id AND t.catalogue_revision=e.catalogue_revision)`
      : "e.duration_seconds",
    lastPlayedAt: "(SELECT ls.last_played_at FROM listening_stats ls WHERE ls.identity_id=e.identity_id)",
    playCount: "COALESCE((SELECT ls.play_count FROM listening_stats ls WHERE ls.identity_id=e.identity_id),0)",
    favourite: "EXISTS (SELECT 1 FROM favourites f WHERE f.identity_id=e.identity_id)",
  };
  const bind = (v: unknown) => { params.push(v); return "?"; };
  const compare = (field: string, op: string, value: unknown): string => {
    const col = fieldSql[field];
    if (field === "genre") {
      const genres = {
        album: `SELECT ag.genre_id FROM album_genres ag WHERE ag.album_id=e.identity_id
          UNION ALL
          SELECT tg.genre_id FROM tracks t JOIN track_genres tg ON tg.track_id=t.identity_id WHERE t.album_id=e.identity_id`,
        track: `SELECT tg.genre_id FROM track_genres tg WHERE tg.track_id=e.identity_id
          UNION ALL
          SELECT ag.genre_id FROM album_genres ag WHERE ag.album_id=e.album_id`,
        artist: `SELECT tg.genre_id FROM track_artists ta JOIN track_genres tg ON tg.track_id=ta.track_id WHERE ta.artist_id=e.identity_id
          UNION ALL
          SELECT ag.genre_id FROM track_artists ta JOIN tracks t ON t.identity_id=ta.track_id
          JOIN album_genres ag ON ag.album_id=t.album_id WHERE ta.artist_id=e.identity_id`,
      }[entity as "album" | "artist" | "track"];
      const placeholders = (value as string[]).map(bind).join(",");
      const matching = `EXISTS (SELECT 1 FROM (${genres}) g WHERE g.genre_id IN (${placeholders}))`;
      return op === "notIn" ? `(EXISTS (${genres}) AND NOT ${matching})` : matching;
    }
    if (op === "isUnknown") return `${col} IS NULL`;
    if (op === "isKnown") return `${col} IS NOT NULL`;
    if (field === "artist" || field === "albumArtist") {
      // The query schema validates these operands as lists of stable IDs.
      const placeholders = (value as string[]).map(bind).join(",");
      if (entity === "track" && field === "artist") {
        const credits = "SELECT 1 FROM track_artists ta WHERE ta.track_id=e.identity_id";
        const matching = `EXISTS (${credits} AND ta.artist_id IN (${placeholders}))`;
        return op === "notIn" ? `(EXISTS (${credits}) AND NOT ${matching})` : matching;
      }

      const creditId = entity === "artist" ? "e.identity_id" : entity === "album" ? "e.album_artist_id"
        : "(SELECT a.album_artist_id FROM albums a WHERE a.identity_id=e.album_id)";
      return `${creditId} ${op === "notIn" ? "NOT IN" : "IN"} (${placeholders})`;
    }
    if (field === "title" || field === "albumTitle") {
      const text = normalizeQueryText(String(value));
      if (op === "contains") {
        return `INSTR(${col}, ${bind(text)}) > 0`;
      }
      return `${col} ${op === "notEquals" ? "<>" : "="} ${bind(text)}`;
    }
    if (op === "eq") {
      const bound = typeof value === "boolean" ? (value ? 1 : 0) : value;
      return `${col} = ${bind(bound)} AND ${col} IS NOT NULL`;
    }
    if (field === "releaseDate" || field === "editionReleaseDate") {
      const start = `CASE LENGTH(${col}) WHEN 4 THEN ${col} || '-01-01' WHEN 7 THEN ${col} || '-01' ELSE ${col} END`;
      const end = albumColumn(`${dateColumns[field]}_end`);
      if (op === "before") return `${end} < ${bind(value)}`;
      if (op === "after") return `(${start}) > ${bind(value)}`;
      if (op === "startedBy") return `(${start}) <= ${bind(value)}`;
      const range = value as string[];
      return `(${start}) >= ${bind(range[0])} AND ${end} <= ${bind(range[1])}`;
    }
    if (op === "between") {
      const range = value as [unknown, unknown];
      return `${col} BETWEEN ${bind(range[0])} AND ${bind(range[1])} AND ${col} IS NOT NULL`;
    }
    if (op === "before" || op === "after") {
      return `${col} ${op === "before" ? "<" : ">"} ${bind(value)} AND ${col} IS NOT NULL`;
    }
    if (op === "withinDays" || op === "olderThanDays") {
      const cutoff = new Date(Math.max(Date.parse(minimumIsoInstant), nowMs - Number(value) * 86400000)).toISOString();
      return `${col} ${op === "withinDays" ? ">=" : "<"} ${bind(cutoff)} AND ${col} IS NOT NULL`;
    }
    const operators: Record<string, string> = { lt: "<", gt: ">", equals: "=", notEquals: "<>" };
    return `${col} ${operators[op] ?? "="} ${bind(value)} AND ${col} IS NOT NULL`;
  };
  const compileNode = (node: NonNullable<MusicQuery["filter"]>): string => {
    if ("all" in node) return `(${node.all.map(compileNode).join(" AND ")})`;
    if ("any" in node) return `(${node.any.map(compileNode).join(" OR ")})`;
    return compare(node.field, node.operator, node.value);
  };
  const eligibility = entity === "label" ? `EXISTS (SELECT 1 FROM album_labels al JOIN albums a ON a.identity_id = al.album_id WHERE al.label_id = e.id AND a.catalogue_revision = ${bind(context.catalogueRevision)})` : `e.catalogue_revision = ${bind(context.catalogueRevision)}`;
  const where = [eligibility, ...(query.filter ? [compileNode(query.filter)] : [])].join(" AND ");
  const countParams = [...params];
  const baseFrom = ` FROM ${tables[entity]} e`;
  const from = query.orderBy?.some(({ field }) => field === "random") && entity !== "label"
    ? `${baseFrom} JOIN identities i ON i.identity_id=e.identity_id`
    : baseFrom;
  const order = (query.orderBy ?? []).map((item) => {
    if (item.field === "random") {
      const multiplier = (Math.imul(context.seed, 0x9e3779b1) >>> 1) + 1;
      // Cast bindings to keep the product in exact SQLite signed 64-bit arithmetic.
      return `(${entity === "label" ? "e.query_rank" : "i.query_rank"} * CAST(${bind(multiplier)} AS INTEGER) % 4294967291) ${item.direction.toUpperCase()}`;
    }
    const col = fieldSql[item.field];
    const direction = item.direction.toUpperCase();
    if (item.field === "releaseDate" || item.field === "editionReleaseDate") {
      const precision = albumColumn(`${dateColumns[item.field]}_precision`);
      const month = `CASE WHEN ${precision} <> 'year' THEN SUBSTR(${col}, 6, 2) END`;
      const day = `CASE WHEN ${precision} = 'exact' THEN SUBSTR(${col}, 9, 2) END`;
      return `(${col} IS NULL) ASC, SUBSTR(${col}, 1, 4) ${direction},
        ((${month}) IS NULL) ASC, (${month}) ${direction}, ((${day}) IS NULL) ASC, (${day}) ${direction}`;
    }
    return `(${col} IS NULL) ASC, ${col} ${direction}`;
  });
  order.push(entity === "label" ? "e.id ASC" : "e.identity_id ASC");
  const queryLimit = query.limit ?? 65000;
  const offset = context.offset ?? 0;
  const limit = Math.min(context.pageSize ?? queryLimit, Math.max(0, queryLimit - offset));
  params.push(limit, offset);
  return { ok: true, value: { sql: `SELECT e.*${from} WHERE ${where} ORDER BY ${order.join(", ")} LIMIT ? OFFSET ?`, countSql: `SELECT COUNT(*)${baseFrom} WHERE ${where}`, countParams, params, entity, limit, offset, queryLimit } };
}
