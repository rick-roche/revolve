import type { SqlDatabase } from "./driver";
import { parsePartialReleaseDate, type MusicBrainzLabelMatch, type MusicBrainzMatch } from "../providers/musicbrainz/musicbrainz-client";
import { normalizeQueryText } from "../domain/query/normalize-text";
import { hashQueryIdentity } from "../domain/query/ranking";

const POSITIVE_TTL_DAYS = 180;
const NEGATIVE_TTL_DAYS = 30;
type Deps = { clock: { now(): Date }; idGenerator: () => string };
export type EnrichmentProgress = { processed: number; total: number; matched: number; negative: number; ambiguous: number; currentAlbum: string };
export async function runAlbumEnrichment(db: SqlDatabase, client: { lookupAlbum(query: { artist: string; album: string }, signal?: AbortSignal): Promise<MusicBrainzMatch> }, deps: Deps, options: { optIn: boolean; maxItems?: number; signal?: AbortSignal; onProgress?: (progress: EnrichmentProgress) => void }) {
  const counts = { processed: 0, matched: 0, negative: 0, ambiguous: 0, failed: 0 };
  let lastError: unknown;
  if (!options.optIn) return { skippedReason: "opt_in_required" as const, ...counts, lastError };
  const albums = db.prepare(`SELECT a.identity_id, a.title, COALESCE(ar.name, '') AS artist FROM albums a
    JOIN identities i ON i.identity_id=a.identity_id LEFT JOIN artists ar ON ar.identity_id=a.album_artist_id
    WHERE i.tombstoned_at IS NULL AND NOT EXISTS(SELECT 1 FROM metadata_overrides o WHERE o.entity_id=a.identity_id AND o.field='original_release_date')
    AND NOT EXISTS(SELECT 1 FROM enrichment_cache c WHERE c.entity_id=a.identity_id AND c.field='original_release_date' AND c.provider='musicbrainz' AND c.expires_at>?)
     AND NOT EXISTS(SELECT 1 FROM enrichment_jobs j WHERE j.entity_id=a.identity_id AND j.provider='musicbrainz' AND j.status='failed' AND j.next_attempt_at>?)
     ORDER BY (a.release_date_start IS NULL) DESC, a.identity_id LIMIT ?`).all(deps.clock.now().toISOString(), deps.clock.now().toISOString(), options.maxItems ?? 100);
  for (const album of albums) {
    if (options.signal?.aborted) break;
    const id = album.identity_id, title = album.title, artist = album.artist;
    if (typeof id !== "string" || typeof title !== "string" || typeof artist !== "string") throw new Error("Invalid album row");
    const now = deps.clock.now(), fetched = now.toISOString();
    db.prepare("INSERT INTO enrichment_jobs(entity_id,provider,status,attempts,updated_at) VALUES(?,'musicbrainz','pending',1,?) ON CONFLICT(entity_id,provider) DO UPDATE SET status='pending', attempts=attempts+1, updated_at=excluded.updated_at").run(id, fetched);
    try {
      const result = await client.lookupAlbum({ artist, album: title }, options.signal);
      const matched = result.status === "matched", date = matched ? result.originalDate : null;
      const expiry = new Date(now.getTime() + (matched ? POSITIVE_TTL_DAYS : NEGATIVE_TTL_DAYS) * 86400000).toISOString();
      db.transaction(() => {
        db.prepare(`INSERT INTO enrichment_cache(entity_id,field,provider,status,value,precision,confidence,evidence_json,fetched_at,expires_at)
          VALUES(?,'original_release_date','musicbrainz',?,?,?,?,?,?,?) ON CONFLICT(entity_id,field,provider) DO UPDATE SET status=excluded.status,value=excluded.value,precision=excluded.precision,confidence=excluded.confidence,evidence_json=excluded.evidence_json,fetched_at=excluded.fetched_at,expires_at=excluded.expires_at`)
          .run(id, result.status, date?.raw ?? null, date?.precision ?? null, matched ? result.confidence : null, JSON.stringify(result.evidence), fetched, expiry);
        db.prepare("UPDATE enrichment_jobs SET status='completed',updated_at=? WHERE entity_id=? AND provider='musicbrainz'").run(fetched, id);
        if (result.status === "matched" && !db.prepare("SELECT 1 FROM metadata_overrides WHERE entity_id=? AND field='original_release_date'").get(id)) {
          const date = result.originalDate;
          db.prepare(`UPDATE albums SET release_year=?,release_date_start=?,release_date_end=?,release_date_precision=?,
            edition_release_date_start=COALESCE(?,edition_release_date_start),edition_release_date_end=COALESCE(?,edition_release_date_end),edition_release_date_precision=COALESCE(?,edition_release_date_precision) WHERE identity_id=?`)
            .run(date.year, date.start, date.end, date.precision, result.editionDate?.start ?? null, result.editionDate?.end ?? null, result.editionDate?.precision ?? null, id);
        }
      });
      counts.processed++; counts[result.status]++;
      options.onProgress?.({ ...counts, total: albums.length, currentAlbum: title });
    } catch (error) {
      counts.failed++;
      lastError = error;
      const failedAt = deps.clock.now();
      const attempt = db.prepare("SELECT attempts FROM enrichment_jobs WHERE entity_id=? AND provider='musicbrainz'").get(id)?.attempts;
      const delay = Math.min(1000 * 2 ** Math.min(Number(attempt ?? 1) - 1, 10), 86400000);
      db.prepare("UPDATE enrichment_jobs SET status=?,last_error=?,next_attempt_at=?,updated_at=? WHERE entity_id=? AND provider='musicbrainz'").run(options.signal?.aborted ? "cancelled" : "failed", error instanceof Error ? error.message : String(error), options.signal?.aborted ? null : new Date(failedAt.getTime() + delay).toISOString(), failedAt.toISOString(), id);
      if (options.signal?.aborted) break;
      options.onProgress?.({ ...counts, total: albums.length, currentAlbum: title });
    }
  }
  return { ...counts, lastError };
}
export function getPendingEnrichmentCount(db: SqlDatabase, now: Date): number {
  const row = db.prepare(`SELECT count(*) AS count FROM albums a JOIN identities i ON i.identity_id=a.identity_id
    WHERE i.tombstoned_at IS NULL AND NOT EXISTS(SELECT 1 FROM metadata_overrides o WHERE o.entity_id=a.identity_id AND o.field='original_release_date')
    AND NOT EXISTS(SELECT 1 FROM enrichment_cache c WHERE c.entity_id=a.identity_id AND c.field='original_release_date' AND c.provider='musicbrainz' AND c.expires_at>?)`).get(now.toISOString());
  return Number(row?.count ?? 0);
}
export function setManualReleaseDateOverride(db: SqlDatabase, albumId: string, rawDate: string, deps: Deps): void {
  const date = parsePartialReleaseDate(rawDate);
  if (!date) throw new Error("Invalid release date");
  db.transaction(() => {
    if (!db.prepare("SELECT 1 FROM albums WHERE identity_id=?").get(albumId)) throw new Error("Album does not exist");
    const now = deps.clock.now().toISOString();
    db.prepare(`INSERT INTO metadata_overrides(entity_id,field,value,precision,updated_at) VALUES(?,'original_release_date',?,?,?)
      ON CONFLICT(entity_id,field) DO UPDATE SET value=excluded.value,precision=excluded.precision,updated_at=excluded.updated_at`).run(albumId, rawDate, date.precision, now);
    db.prepare("UPDATE albums SET release_year=?,release_date_start=?,release_date_end=?,release_date_precision=? WHERE identity_id=?").run(date.year,date.start,date.end,date.precision,albumId);
  });
}
export function getReleaseDateCoverage(db: SqlDatabase) {
  const row = db.prepare(`SELECT count(*) AS totalAlbums,
    sum(CASE WHEN a.release_date_start IS NOT NULL AND a.release_date_precision IN ('year','month','day') THEN 1 ELSE 0 END) AS knownOriginalDate,
    sum(CASE WHEN a.release_date_start IS NULL OR a.release_date_precision NOT IN ('year','month','day') THEN 1 ELSE 0 END) AS unknownOriginalDate,
    sum(CASE WHEN o.entity_id IS NOT NULL THEN 1 ELSE 0 END) AS overriddenCount,
    sum(CASE WHEN c.status IN ('negative','ambiguous') THEN 1 ELSE 0 END) AS cachedNegativeOrAmbiguous
    FROM albums a JOIN identities i ON i.identity_id=a.identity_id AND i.tombstoned_at IS NULL
    LEFT JOIN metadata_overrides o ON o.entity_id=a.identity_id AND o.field='original_release_date'
    LEFT JOIN enrichment_cache c ON c.entity_id=a.identity_id AND c.field='original_release_date' AND c.provider='musicbrainz'`).get();
  return { totalAlbums: Number(row?.totalAlbums ?? 0), knownOriginalDate: Number(row?.knownOriginalDate ?? 0), unknownOriginalDate: Number(row?.unknownOriginalDate ?? 0), overriddenCount: Number(row?.overriddenCount ?? 0), cachedNegativeOrAmbiguous: Number(row?.cachedNegativeOrAmbiguous ?? 0) };
}

export function upsertAlbumLabel(db: SqlDatabase, albumId: string, rawLabel: string, source: "musicbrainz" | "manual" | "catalogue"): string {
  const name = rawLabel.trim();
  if (!name) throw new Error("Label must not be empty");
  const normalized = normalizeQueryText(name);
  if (!normalized) throw new Error("Label must have a normalized name");
  const labelId = `label:${normalized}`;
  db.prepare("INSERT INTO labels(id,name,normalized_name,query_rank) VALUES(?,?,?,?) ON CONFLICT(normalized_name) DO NOTHING")
    .run(labelId, name, normalized, hashQueryIdentity(labelId));
  const existing = db.prepare("SELECT id FROM labels WHERE normalized_name=?").get(normalized)?.id;
  if (typeof existing !== "string") throw new Error("Could not read stored label");
  db.prepare("DELETE FROM album_labels WHERE album_id=?").run(albumId);
  db.prepare("INSERT INTO album_labels(album_id,label_id,source) VALUES(?,?,?)").run(albumId, existing, source);
  return labelId;
}

export async function runAlbumLabelEnrichment(db: SqlDatabase, client: { lookupAlbumLabel(query: { artist: string; album: string; releaseGroupId?: string }, signal?: AbortSignal): Promise<MusicBrainzLabelMatch> }, deps: Deps, options: { optIn: boolean; maxItems?: number; signal?: AbortSignal; onProgress?: (progress: EnrichmentProgress) => void }) {
  const counts = { processed: 0, matched: 0, negative: 0, ambiguous: 0, failed: 0 };
  let lastError: unknown;
  if (!options.optIn) return { skippedReason: "opt_in_required" as const, ...counts, lastError };
  const albums = db.prepare(`SELECT a.identity_id,a.title,COALESCE(ar.name,'') AS artist,
    (SELECT c.evidence_json FROM enrichment_cache c WHERE c.entity_id=a.identity_id AND c.field='original_release_date' AND c.provider='musicbrainz' AND c.status='matched') AS date_evidence
    FROM albums a JOIN identities i ON i.identity_id=a.identity_id LEFT JOIN artists ar ON ar.identity_id=a.album_artist_id
    WHERE i.tombstoned_at IS NULL AND NOT EXISTS(SELECT 1 FROM metadata_overrides o WHERE o.entity_id=a.identity_id AND o.field='record_label')
    AND NOT EXISTS(SELECT 1 FROM enrichment_cache c WHERE c.entity_id=a.identity_id AND c.field='record_label' AND c.provider='musicbrainz' AND c.expires_at>?)
    AND NOT EXISTS(SELECT 1 FROM enrichment_jobs j WHERE j.entity_id=a.identity_id AND j.provider='musicbrainz_label' AND j.status='failed' AND j.next_attempt_at>?)
    ORDER BY a.identity_id LIMIT ?`).all(deps.clock.now().toISOString(), deps.clock.now().toISOString(), options.maxItems ?? 100);
  for (const row of albums) {
    if (options.signal?.aborted) break;
    const id = row.identity_id, title = row.title, artist = row.artist;
    if (typeof id !== "string" || typeof title !== "string" || typeof artist !== "string") throw new Error("Invalid album row");
    let releaseGroupId: string | undefined;
    if (typeof row.date_evidence === "string") {
      try {
        const evidence: unknown = JSON.parse(row.date_evidence);
        if (typeof evidence === "object" && evidence !== null && "id" in evidence && typeof evidence.id === "string") releaseGroupId = evidence.id;
      } catch { /* malformed optional cache evidence is ignored */ }
    }
    const now = deps.clock.now(), fetched = now.toISOString();
    db.prepare("INSERT INTO enrichment_jobs(entity_id,provider,status,attempts,updated_at) VALUES(?,'musicbrainz_label','pending',1,?) ON CONFLICT(entity_id,provider) DO UPDATE SET status='pending',attempts=attempts+1,updated_at=excluded.updated_at").run(id, fetched);
    try {
      const result = await client.lookupAlbumLabel({ artist, album: title, ...(releaseGroupId ? { releaseGroupId } : {}) }, options.signal);
      const matched = result.status === "matched";
      db.transaction(() => {
        db.prepare(`INSERT INTO enrichment_cache(entity_id,field,provider,status,value,precision,confidence,evidence_json,fetched_at,expires_at)
          VALUES(?,'record_label','musicbrainz',?,?,NULL,?,?,?,?) ON CONFLICT(entity_id,field,provider) DO UPDATE SET status=excluded.status,value=excluded.value,precision=NULL,confidence=excluded.confidence,evidence_json=excluded.evidence_json,fetched_at=excluded.fetched_at,expires_at=excluded.expires_at`)
          .run(id, result.status, matched ? result.label : null, matched ? result.confidence : null, JSON.stringify(result.evidence), fetched, new Date(now.getTime() + (matched ? POSITIVE_TTL_DAYS : NEGATIVE_TTL_DAYS) * 86400000).toISOString());
        db.prepare("UPDATE enrichment_jobs SET status='completed',updated_at=? WHERE entity_id=? AND provider='musicbrainz_label'").run(fetched, id);
        if (matched && !db.prepare("SELECT 1 FROM metadata_overrides WHERE entity_id=? AND field='record_label'").get(id)) upsertAlbumLabel(db, id, result.label, "musicbrainz");
      });
      counts.processed++; counts[result.status]++;
      options.onProgress?.({ ...counts, total: albums.length, currentAlbum: title });
    } catch (error) {
      counts.failed++; lastError = error;
      const failedAt = deps.clock.now();
      db.prepare("UPDATE enrichment_jobs SET status=?,last_error=?,next_attempt_at=?,updated_at=? WHERE entity_id=? AND provider='musicbrainz_label'")
        .run(options.signal?.aborted ? "cancelled" : "failed", error instanceof Error ? error.message : String(error), options.signal?.aborted ? null : new Date(failedAt.getTime() + 1000).toISOString(), failedAt.toISOString(), id);
      if (options.signal?.aborted) break;
      options.onProgress?.({ ...counts, total: albums.length, currentAlbum: title });
    }
  }
  return { ...counts, lastError };
}

export function getPendingLabelEnrichmentCount(db: SqlDatabase, now: Date): number {
  return Number(db.prepare(`SELECT count(*) AS count FROM albums a JOIN identities i ON i.identity_id=a.identity_id
    WHERE i.tombstoned_at IS NULL AND NOT EXISTS(SELECT 1 FROM metadata_overrides o WHERE o.entity_id=a.identity_id AND o.field='record_label')
    AND NOT EXISTS(SELECT 1 FROM enrichment_cache c WHERE c.entity_id=a.identity_id AND c.field='record_label' AND c.provider='musicbrainz' AND c.expires_at>?)`).get(now.toISOString())?.count ?? 0);
}

export function setManualLabelOverride(db: SqlDatabase, albumId: string, rawLabel: string, deps: Deps): void {
  const name = rawLabel.trim();
  if (!name || !normalizeQueryText(name)) throw new Error("Invalid record label");
  db.transaction(() => {
    if (!db.prepare("SELECT 1 FROM albums WHERE identity_id=?").get(albumId)) throw new Error("Album does not exist");
    db.prepare(`INSERT INTO metadata_overrides(entity_id,field,value,precision,updated_at) VALUES(?,'record_label',?,NULL,?)
      ON CONFLICT(entity_id,field) DO UPDATE SET value=excluded.value,precision=NULL,updated_at=excluded.updated_at`).run(albumId, name, deps.clock.now().toISOString());
    // Inline the write because this transaction must remain atomic with the override.
    const normalized = normalizeQueryText(name);
    const labelId = `label:${normalized}`;
    db.prepare("INSERT INTO labels(id,name,normalized_name,query_rank) VALUES(?,?,?,?) ON CONFLICT(normalized_name) DO NOTHING")
      .run(labelId, name, normalized, hashQueryIdentity(labelId));
    const storedId = db.prepare("SELECT id FROM labels WHERE normalized_name=?").get(normalized)?.id;
    if (typeof storedId !== "string") throw new Error("Could not read stored label");
    db.prepare("DELETE FROM album_labels WHERE album_id=?").run(albumId);
    db.prepare("INSERT INTO album_labels(album_id,label_id,source) VALUES(?,?,?)").run(albumId, storedId, "manual");
  });
}

export function getLabelCoverage(db: SqlDatabase): { totalAlbums: number; knownLabel: number; unknownLabel: number; overriddenCount: number; cachedNegativeOrAmbiguous: number } {
  const row = db.prepare(`SELECT count(*) AS totalAlbums,
    sum(CASE WHEN al.album_id IS NOT NULL THEN 1 ELSE 0 END) AS knownLabel,
    sum(CASE WHEN al.album_id IS NULL THEN 1 ELSE 0 END) AS unknownLabel,
    sum(CASE WHEN o.entity_id IS NOT NULL THEN 1 ELSE 0 END) AS overriddenCount,
    sum(CASE WHEN c.status IN ('negative','ambiguous') THEN 1 ELSE 0 END) AS cachedNegativeOrAmbiguous
    FROM albums a JOIN identities i ON i.identity_id=a.identity_id AND i.tombstoned_at IS NULL
    LEFT JOIN (SELECT DISTINCT album_id FROM album_labels) al ON al.album_id=a.identity_id
    LEFT JOIN metadata_overrides o ON o.entity_id=a.identity_id AND o.field='record_label'
    LEFT JOIN enrichment_cache c ON c.entity_id=a.identity_id AND c.field='record_label' AND c.provider='musicbrainz'`).get();
  return { totalAlbums: Number(row?.totalAlbums ?? 0), knownLabel: Number(row?.knownLabel ?? 0), unknownLabel: Number(row?.unknownLabel ?? 0), overriddenCount: Number(row?.overriddenCount ?? 0), cachedNegativeOrAmbiguous: Number(row?.cachedNegativeOrAmbiguous ?? 0) };
}
