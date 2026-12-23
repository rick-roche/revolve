import { z } from "zod";
import { hashQueryIdentity } from "../domain/query/ranking";
import { MusicQuerySchema } from "../contracts/query";
import type { SqlDatabase } from "./driver";
import { executeMusicQuery } from "./query-executor";
import { scoreRediscovery } from "../domain/rediscovery";
import { createHomeSectionsStore, ensureDefaultHomeSections } from "./home-sections";
import { createLibraryQueries } from "./library-queries";

const rediscoverFallbackQuery = MusicQuerySchema.parse({
  version: 1,
  entity: "album",
  filter: { field: "playCount", operator: "eq", value: 0 },
  orderBy: [{ field: "random", direction: "desc" }],
});

type HomeCard = {
  id: string;
  entity: "album" | "artist" | "track" | "label";
  title: string;
  artworkUri: string | null;
  artworkUris?: string[];
  subtitle?: string;
  detail?: string | undefined;
};

export type HomeRail = { id: string; title: string; items: HomeCard[]; isRandom?: boolean };

const cardRow = z.object({ identity_id: z.string(), artwork_uri: z.string().nullable() });
const albumRow = cardRow.extend({
  title: z.string(),
  release_date_start: z.string().nullable(),
  added_at: z.string().nullable(),
});
const artistRow = cardRow.extend({ name: z.string() });
const labelRow = z.object({ id: z.string(), name: z.string() });
const albumMetadata = z.object({
  identity_id: z.string(),
  artist_name: z.string().nullable(),
  added_at_source: z.enum(["inferred", "imported"]).nullable(),
  last_played_at: z.string().nullable(),
  play_count: z.number(),
  is_favourite: z.number(),
});

export function readHomeRails(db: SqlDatabase, catalogueRevision: string, now: Date, options: { installationId?: string; railId?: string; cursor?: string; pageSize?: number; } = {}): HomeRail[] {
  const nowIso = now.toISOString();
  const localDate = [String(now.getFullYear()).padStart(4, "0"), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
  const sectionsStore = createHomeSectionsStore(db);
  const sections = sectionsStore.list(localDate).filter(section => section.enabled);
  const rails = sections.filter(section => !options.railId || section.id === options.railId).map(({ id, title, query, limitCount, refreshCounter }) => {
    const counter = refreshCounter;
    const seed = hashQueryIdentity(`${options.installationId ?? "local"}:${id}:${localDate}:${counter}`);
    let result = executeMusicQuery(db, query, {
      nowIso, catalogueRevision, seed,
      ...(id === "rediscover" ? {} : options.cursor !== undefined ? { cursor: options.cursor } : {}),
      pageSize: options.pageSize ?? limitCount,
    });
    if (!result.ok) throw new Error(result.message);
    if (id === "rediscover" && result.value.items.length === 0) {
      result = executeMusicQuery(db, rediscoverFallbackQuery, {
        nowIso, catalogueRevision, seed,
        ...(options.cursor !== undefined ? { cursor: options.cursor } : {}),
        pageSize: options.pageSize ?? limitCount,
      });
      if (!result.ok) throw new Error(result.message);
    } else if (id === "rediscover" && options.cursor !== undefined) {
      result = executeMusicQuery(db, query, {
        nowIso, catalogueRevision, seed, cursor: options.cursor,
        pageSize: options.pageSize ?? limitCount,
      });
      if (!result.ok) throw new Error(result.message);
    }
    return query.entity === "label"
      ? { id, title, entity: "label" as const, rows: z.array(labelRow).parse(result.value.items), isRandom: query.orderBy?.some(order => order.field === "random") ?? false }
      : query.entity === "artist"
      ? { id, title, entity: "artist" as const, rows: z.array(artistRow).parse(result.value.items), isRandom: query.orderBy?.some(order => order.field === "random") ?? false }
      : query.entity === "track"
        ? { id, title, entity: "track" as const, rows: z.array(cardRow.extend({ title: z.string() })).parse(result.value.items), isRandom: query.orderBy?.some(order => order.field === "random") ?? false }
        : { id, title, entity: "album" as const, rows: z.array(albumRow).parse(result.value.items), isRandom: query.orderBy?.some(order => order.field === "random") ?? false };
  });
  const albumIds = [...new Set(rails.flatMap(rail => rail.entity === "album" ? rail.rows.map(row => row.identity_id) : []))];
  const metadataRows = albumIds.length === 0 ? [] : db.prepare(`
    SELECT a.identity_id, ar.name AS artist_name, i.added_at_source, s.last_played_at,
      COALESCE(s.play_count, 0) AS play_count,
      EXISTS (SELECT 1 FROM favourites f WHERE f.identity_id=a.identity_id) AS is_favourite
    FROM albums a JOIN identities i ON i.identity_id=a.identity_id
    LEFT JOIN artists ar ON ar.identity_id=a.album_artist_id
    LEFT JOIN listening_stats s ON s.identity_id=a.identity_id
    WHERE a.identity_id IN (${albumIds.map(() => "?").join(",")})
  `).all(...albumIds);
  const metadata = new Map(z.array(albumMetadata).parse(metadataRows).map(row => [row.identity_id, row]));
  const artistQueries = createLibraryQueries(db);
  const labelQueries = artistQueries;
  const rediscoveryScores = new Map<string, number>();
  for (const rail of rails) {
    if (rail.id !== "rediscover") continue;
    const seed = hashQueryIdentity(`${options.installationId ?? "local"}:rediscover:${localDate}`);
    const scores = scoreRediscovery(rail.rows.flatMap(row => {
      if (!("identity_id" in row)) return [];
      const info = metadata.get(row.identity_id);
      return info?.last_played_at ? [{
        id: row.identity_id, playCount: info.play_count,
        lastPlayedAt: new Date(info.last_played_at), isFavourite: info.is_favourite === 1,
      }] : [];
    }), { now, seed, entity: "album" });
    scores.forEach((item, index) => rediscoveryScores.set(item.id, index));
  }

  return rails.map(rail => ({
    id: rail.id,
    title: rail.title,
    isRandom: rail.isRandom,
    items: rail.entity === "label"
      ? rail.rows.map(row => {
        const label = labelQueries.getLabel(row.id);
        return { id: row.id, entity: "label" as const, title: row.name, artworkUri: label?.artworkUri ?? null, artworkUris: label?.artworkUris ?? [], ...(label ? { subtitle: `${label.albumCount} ${label.albumCount === 1 ? "album" : "albums"}` } : {}) };
      })
      : rail.entity === "artist" || rail.entity === "track"
      ? rail.rows.map(row => {
        const artist = rail.entity === "artist" ? artistQueries.getArtist(row.identity_id) : undefined;
        const artworkUris = artist?.artworkUris ?? [];
        return {
          id: row.identity_id, entity: rail.entity, title: "name" in row ? row.name : row.title,
          artworkUri: artist?.artworkUri ?? row.artwork_uri,
          ...(rail.entity === "artist" ? { artworkUris } : {}),
        };
      })
      : (rail.id === "rediscover" ? [...rail.rows].sort((a, b) =>
        (rediscoveryScores.get(a.identity_id) ?? Number.MAX_SAFE_INTEGER) -
        (rediscoveryScores.get(b.identity_id) ?? Number.MAX_SAFE_INTEGER)) : rail.rows).map(row => {
        const info = metadata.get(row.identity_id);
        const addedLabel = info?.added_at_source === "inferred" ? "First seen" : "Added";
        const detail = rail.id === "recently-added" && row.added_at
          ? `${addedLabel} ${row.added_at.slice(0, 10)}`
          : rail.id === "new" && row.release_date_start
            ? `Released ${row.release_date_start}`
              : rail.id === "rediscover" && info?.last_played_at
                ? `Rediscovery v1 · ${info.play_count} recorded plays${info.is_favourite === 1 ? " · Favourite" : ""} · last played ${info.last_played_at.slice(0, 10)}`
                : rail.id === "rediscover"
                  ? `${row.release_date_start ? `Released ${row.release_date_start.slice(0, 4)} · ` : ""}Unplayed`
                : undefined;
        return {
          id: row.identity_id, entity: rail.entity, title: row.title, artworkUri: row.artwork_uri,
          subtitle: info?.artist_name ?? "Unknown artist", detail,
        };
      }),
  }));
}

export function readHomeRailPage(db: SqlDatabase, catalogueRevision: string, now: Date, railId: string, options: { installationId: string; cursor?: string; pageSize?: number }): (HomeRail & { entity: "album" | "artist" | "track" | "label"; totalMatches: number; nextCursor: string | null; revision: string; seed: string }) | null {
  const localDate = [String(now.getFullYear()).padStart(4, "0"), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
  ensureDefaultHomeSections(db, localDate);
  const rail = createHomeSectionsStore(db).list(localDate).find(item => item.id === railId && item.enabled);
  if (!rail) return null;
  const preview = readHomeRails(db, catalogueRevision, now, { ...options, railId, pageSize: options.pageSize ?? 50 })[0];
  if (!preview) return null;
  const counter = rail.refreshCounter;
  const date = [String(now.getFullYear()).padStart(4, "0"), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
  const seed = String(hashQueryIdentity(`${options.installationId}:${railId}:${date}:${counter}`));
  let result = executeMusicQuery(db, rail.query, { nowIso: now.toISOString(), catalogueRevision, seed: Number(seed), ...(railId !== "rediscover" && options.cursor !== undefined ? { cursor: options.cursor } : {}), pageSize: options.pageSize ?? 50 });
  if (!result.ok) throw new Error(result.message);
  if (railId === "rediscover" && result.value.totalCount === 0) {
    result = executeMusicQuery(db, rediscoverFallbackQuery, { nowIso: now.toISOString(), catalogueRevision, seed: Number(seed), ...(options.cursor !== undefined ? { cursor: options.cursor } : {}), pageSize: options.pageSize ?? 50 });
    if (!result.ok) throw new Error(result.message);
  } else if (railId === "rediscover" && options.cursor !== undefined) {
    result = executeMusicQuery(db, rail.query, { nowIso: now.toISOString(), catalogueRevision, seed: Number(seed), cursor: options.cursor, pageSize: options.pageSize ?? 50 });
    if (!result.ok) throw new Error(result.message);
  }
  return { ...preview, entity: rail.query.entity, totalMatches: result.value.totalCount, nextCursor: result.value.nextCursor, revision: catalogueRevision, seed };
}
