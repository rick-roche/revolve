import { z } from "zod";
import { createDefaultRails, type HomeRailId } from "../domain/query/default-rails";
import { hashQueryIdentity } from "../domain/query/ranking";
import type { SqlDatabase } from "./driver";
import { executeMusicQuery } from "./query-executor";
import { scoreRediscovery } from "../domain/rediscovery";

type HomeCard = {
  id: string;
  entity: "album" | "artist";
  title: string;
  artworkUri: string | null;
  subtitle?: string;
  detail?: string | undefined;
};

export type HomeRail = { id: HomeRailId; title: string; items: HomeCard[] };

const cardRow = z.object({ identity_id: z.string(), artwork_uri: z.string().nullable() });
const albumRow = cardRow.extend({
  title: z.string(),
  release_date_start: z.string().nullable(),
  added_at: z.string().nullable(),
});
const artistRow = cardRow.extend({ name: z.string() });
const albumMetadata = z.object({
  identity_id: z.string(),
  artist_name: z.string().nullable(),
  added_at_source: z.enum(["inferred", "imported"]).nullable(),
  last_played_at: z.string().nullable(),
  play_count: z.number(),
  is_favourite: z.number(),
});

export function readHomeRails(db: SqlDatabase, catalogueRevision: string, now: Date, options: { installationId?: string; railId?: HomeRailId; cursor?: string; pageSize?: number; } = {}): HomeRail[] {
  const nowIso = now.toISOString();
  const localDate = [String(now.getFullYear()).padStart(4, "0"), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
  const rails = createDefaultRails(localDate).filter(rail => !options.railId || rail.id === options.railId).map(({ id, title, query, limit }) => {
    const section = db.prepare("SELECT refresh_counter FROM home_sections WHERE id = ?").get(id);
    const counter = typeof section?.refresh_counter === "number" ? section.refresh_counter : 0;
    const seed = hashQueryIdentity(`${options.installationId ?? "local"}:${id}:${localDate}:${counter}`);
    const result = executeMusicQuery(db, query, {
      nowIso, catalogueRevision, seed,
      ...(options.cursor !== undefined ? { cursor: options.cursor } : {}),
      pageSize: options.pageSize ?? limit,
    });
    if (!result.ok) throw new Error(result.message);
    return query.entity === "artist"
      ? { id, title, entity: "artist" as const, rows: z.array(artistRow).parse(result.value.items) }
      : { id, title, entity: "album" as const, rows: z.array(albumRow).parse(result.value.items) };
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
  const rediscoveryScores = new Map<string, number>();
  for (const rail of rails) {
    if (rail.id !== "rediscover") continue;
    const seed = hashQueryIdentity(`${options.installationId ?? "local"}:rediscover:${localDate}`);
    const scores = scoreRediscovery(rail.rows.flatMap(row => {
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
    items: rail.entity === "artist"
      ? rail.rows.map(row => ({ id: row.identity_id, entity: rail.entity, title: row.name, artworkUri: row.artwork_uri }))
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
              : undefined;
        return {
          id: row.identity_id, entity: rail.entity, title: row.title, artworkUri: row.artwork_uri,
          subtitle: info?.artist_name ?? "Unknown artist", detail,
        };
      }),
  }));
}

export function readHomeRailPage(db: SqlDatabase, catalogueRevision: string, now: Date, railId: HomeRailId, options: { installationId: string; cursor?: string; pageSize?: number }): (HomeRail & { entity: "album" | "artist"; totalMatches: number; nextCursor: string | null; revision: string; seed: string }) | null {
  const rail = createDefaultRails([String(now.getFullYear()).padStart(4, "0"), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-")).find(item => item.id === railId);
  if (!rail) return null;
  const preview = readHomeRails(db, catalogueRevision, now, { ...options, railId, pageSize: options.pageSize ?? 50 })[0];
  if (!preview) return null;
  const section = db.prepare("SELECT refresh_counter FROM home_sections WHERE id = ?").get(railId);
  const counter = typeof section?.refresh_counter === "number" ? section.refresh_counter : 0;
  const date = [String(now.getFullYear()).padStart(4, "0"), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
  const seed = String(hashQueryIdentity(`${options.installationId}:${railId}:${date}:${counter}`));
  const result = executeMusicQuery(db, rail.query, { nowIso: now.toISOString(), catalogueRevision, seed: Number(seed), ...(options.cursor !== undefined ? { cursor: options.cursor } : {}), pageSize: options.pageSize ?? 50 });
  if (!result.ok) throw new Error(result.message);
  return { ...preview, entity: rail.query.entity === "artist" ? "artist" : "album", totalMatches: result.value.totalCount, nextCursor: result.value.nextCursor, revision: catalogueRevision, seed };
}
