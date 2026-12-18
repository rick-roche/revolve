import { MusicQuerySchema, type MusicQuery } from "../../contracts/query";
import type { Result } from "../../contracts/common";

export type CompiledMusicQuery = { sql: string; countSql: string; params: unknown[]; entity: MusicQuery["entity"]; limit: number; offset: number };
type Context = { nowIso: string; seed: number; catalogueRevision: string; offset?: number };
const tables = { album: "albums", artist: "artists", track: "tracks" } as const;

export function compileMusicQuery(rawQuery: unknown, context: Context): Result<CompiledMusicQuery> {
  const parsed = MusicQuerySchema.safeParse(rawQuery);
  if (!parsed.success) return { ok: false, code: "INVALID_QUERY", message: parsed.error.message, retryable: false };
  const query = parsed.data, params: unknown[] = [];
  const entity = query.entity;
  const joins = entity === "album" ? " JOIN identities i ON i.identity_id=e.identity_id" : " JOIN identities i ON i.identity_id=e.identity_id";
  const fieldSql: Record<string, string> = {
    genre: entity === "track" ? "EXISTS (SELECT 1 FROM track_genres tg WHERE tg.track_id=e.identity_id AND tg.genre_id IN (" :
      "EXISTS (SELECT 1 FROM album_genres ag WHERE ag.album_id=e.identity_id AND ag.genre_id IN (",
    title: entity === "artist" ? "e.name" : entity === "album" ? "e.title" : "e.title",
    albumTitle: "(SELECT a.title FROM albums a WHERE a.identity_id=e.album_id)",
    releaseYear: entity === "album" ? "e.release_year" : "(SELECT a.release_year FROM albums a WHERE a.identity_id=e.album_id)",
    releaseDate: entity === "album" ? "e.release_date_start" : "(SELECT a.release_date_start FROM albums a WHERE a.identity_id=e.album_id)",
    editionReleaseDate: "(SELECT a.edition_release_date_start FROM albums a WHERE a.identity_id=" + (entity === "album" ? "e.identity_id)" : "e.album_id)"),
    addedAt: "e.added_at", durationSeconds: "e.duration_seconds",
    lastPlayedAt: "(SELECT ls.last_played_at FROM listening_stats ls WHERE ls.identity_id=e.identity_id)",
    playCount: "COALESCE((SELECT ls.play_count FROM listening_stats ls WHERE ls.identity_id=e.identity_id),0)",
    favourite: "EXISTS (SELECT 1 FROM favourites f WHERE f.identity_id=e.identity_id)",
  };
  const bind = (v: unknown) => { params.push(v); return "?"; };
  const compare = (field: string, op: string, value: unknown): string => {
    const col = fieldSql[field];
    if (op === "isUnknown") {
      if (field === "genre") {
        return entity === "track"
          ? "(NOT EXISTS (SELECT 1 FROM track_genres tg WHERE tg.track_id=e.identity_id) AND NOT EXISTS (SELECT 1 FROM album_genres ag WHERE ag.album_id=e.album_id))"
          : "NOT EXISTS (SELECT 1 FROM album_genres ag WHERE ag.album_id=e.identity_id)";
      }
      return `${col} IS NULL`;
    }
    if (field === "genre") {
      const values = value as string[], placeholders = values.map(bind).join(",");
      const matching = entity === "track"
        ? `(EXISTS (SELECT 1 FROM track_genres tg WHERE tg.track_id=e.identity_id AND tg.genre_id IN (${placeholders})) OR EXISTS (SELECT 1 FROM album_genres ag JOIN tracks t ON t.album_id=ag.album_id WHERE t.identity_id=e.identity_id AND ag.genre_id IN (${values.map(bind).join(",")})))`
        : `${col}${placeholders}))`;
      return op === "notIn" ? `(${entity === "track" ? "EXISTS (SELECT 1 FROM track_genres tg WHERE tg.track_id=e.identity_id) OR EXISTS (SELECT 1 FROM album_genres ag WHERE ag.album_id=e.album_id)" : "EXISTS (SELECT 1 FROM album_genres ag WHERE ag.album_id=e.identity_id)"} AND NOT ${matching})` : matching;
    }
    if (field === "title" || field === "albumTitle") {
      const text = `LOWER(${col})`;
      if (op === "contains") {
        const literal = String(value).normalize("NFKC").toLowerCase().replace(/[\\%_]/g, "\\$&");
        return `${text} LIKE ${bind(`%${literal}%`)} ESCAPE '\\' AND ${col} IS NOT NULL`;
      }
      return `${text} ${op === "notEquals" ? "<>" : "="} ${bind(String(value).normalize("NFKC").toLowerCase())} AND ${col} IS NOT NULL`;
    }
    if (op === "eq") {
      const bound = typeof value === "boolean" ? (value ? 1 : 0) : value;
      return `${col} = ${bind(bound)} AND ${col} IS NOT NULL`;
    }
    if (op === "between") {
      const range = value as [unknown, unknown];
      if (field.includes("Date")) {
        const end = field === "releaseDate" ? "release_date_end" : "edition_release_date_end";
        const endCol = entity === "album" ? `e.${end}` : `(SELECT a.${end} FROM albums a WHERE a.identity_id=e.album_id)`;
        params.push(range[0], range[1]);
        return `${col} >= ? AND ${endCol} <= ?`;
      }
      return `${col} BETWEEN ${bind(range[0])} AND ${bind(range[1])} AND ${col} IS NOT NULL`;
    }
    if (op === "before" || op === "after") {
      if (field.includes("Date")) {
        const endCol = field === "releaseDate" ? "release_date_end" : "edition_release_date_end";
        const whole = op === "before" ? (entity === "album" ? `e.${endCol}` : `(SELECT a.${endCol} FROM albums a WHERE a.identity_id=e.album_id)`) : col;
        return `${whole} ${op === "before" ? "<" : ">"} ${bind(value)} AND ${col} IS NOT NULL`;
      }
      return `${col} ${op === "before" ? "<" : ">"} ${bind(value)} AND ${col} IS NOT NULL`;
    }
    if (op === "withinDays" || op === "olderThanDays") {
      const cutoff = new Date(new Date(context.nowIso).getTime() - Number(value) * 86400000).toISOString();
      return `${col} ${op === "withinDays" ? ">=" : "<"} ${bind(cutoff)} AND ${col} IS NOT NULL`;
    }
    const operators: Record<string, string> = { lt: "<", gt: ">", equals: "=", notEquals: "<>" };
    return `${col} ${operators[op] ?? "="} ${bind(value)} AND ${col} IS NOT NULL`;
  };
  const compileNode = (node: NonNullable<MusicQuery["filter"]>): string => {
    if ("all" in node) return `(${node.all.map((child) => compileNode(child as NonNullable<MusicQuery["filter"]>)).join(" AND ")})`;
    if ("any" in node) return `(${node.any.map((child) => compileNode(child as NonNullable<MusicQuery["filter"]>)).join(" OR ")})`;
    return compare(node.field, node.operator, node.value);
  };
  const where = [`e.catalogue_revision = ${bind(context.catalogueRevision)}`, ...(query.filter ? [compileNode(query.filter)] : [])].join(" AND ");
  const order = (query.orderBy ?? []).map((item) => {
    if (item.field === "random") {
      const mix = Math.abs((Math.imul(context.seed | 0, 2654435761) ^ 0x9e3779b9) >>> 0) % 999983 + 1;
      const revHash = [...context.catalogueRevision].reduce((acc, ch) => (Math.imul(acc, 31) + ch.charCodeAt(0)) >>> 0, 7) % 999983 + 1;
      params.push(mix, revHash);
      return `(((UNICODE(SUBSTR(e.identity_id, 1, 1)) * 131 + UNICODE(SUBSTR(e.identity_id, LENGTH(e.identity_id), 1)) * 17 + UNICODE(SUBSTR(e.identity_id, (LENGTH(e.identity_id) / 2) + 1, 1)) * 53 + LENGTH(e.identity_id) * 7) * ? + ?) % 1000003) ${item.direction.toUpperCase()}`;
    }
    const col = fieldSql[item.field] ?? "e.identity_id";
    return `(${col} IS NULL) ASC, ${col} ${item.direction.toUpperCase()}`;
  });
  order.push("e.identity_id ASC");
  const limit = query.limit ?? 65000, offset = context.offset ?? 0;
  params.push(limit, offset);
  const from = ` FROM ${tables[entity]} e${joins}`;
  return { ok: true, value: { sql: `SELECT e.*${from} WHERE ${where} ORDER BY ${order.join(", ")} LIMIT ? OFFSET ?`, countSql: `SELECT COUNT(*)${from} WHERE ${where}`, params, entity, limit, offset } };
}
