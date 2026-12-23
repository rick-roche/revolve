import { readFileSync } from "node:fs";
import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { executeMusicQuery } from "../query-executor";
import { NodeSqliteDatabase } from "../node-driver";
import { migrate } from "../migrations";
import { publishCatalogue } from "../catalogue-publisher";
import { createRepositories } from "../repositories";
import { createDefaultRails } from "../../domain/query/default-rails";
import { generateCatalogue } from "../../providers/simulator/fixtures";
import { createSeededRandom } from "../../domain/random";

function createTestDb() {
  const db = new NodeSqliteDatabase(":memory:");
  migrate(db);
  return db;
}

describe("SQLite music query executor", () => {
  it("matches normalized Unicode text and treats wildcard characters literally", () => {
    const db = createTestDb();
    try {
      let seq = 0;
      publishCatalogue(
        db,
        {
          providerId: "fixture",
          revision: "r1",
          snapshot: {
            artists: [{ sourceKey: "a1", name: "Σίσυφος" }],
            genres: [],
            albums: [
              { sourceKey: "literal", title: "100%_Real Album", albumArtistKey: "a1" },
              { sourceKey: "wildcard", title: "100xxYreal Album", albumArtistKey: "a1" },
              { sourceKey: "unicode", title: "Ｓtraße Café", albumArtistKey: "a1" },
            ],
            tracks: [{ sourceKey: "t1", albumKey: "unicode", title: "ÉCHO", playableRef: "sim://t1" }],
          },
        },
        { clock: { now: () => new Date("2026-12-18T00:00:00.000Z") }, idGenerator: () => `id-${++seq}` },
      );

      const result = executeMusicQuery(
        db,
        { version: 1, entity: "album", filter: { field: "title", operator: "contains", value: "100%_real" } },
        { nowIso: "2026-12-18T00:00:00.000Z", seed: 42, catalogueRevision: "r1" },
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.totalCount).toBe(1);
        expect(result.value.items[0]?.title).toBe("100%_Real Album");
      }

      const context = { nowIso: "2026-12-18T00:00:00.000Z", seed: 42, catalogueRevision: "r1" };
      const unicodeCases = [
        { entity: "album", field: "title", value: "STRASSE CAFE\u0301", expected: "id-4" },
        { entity: "track", field: "albumTitle", value: "strasse café", expected: "id-5" },
        { entity: "track", field: "title", value: "e\u0301cho", expected: "id-5" },
        { entity: "artist", field: "title", value: "ΣΊΣΥΦΟΣ", expected: "id-1" },
      ];
      const checkUnicode = () => {
        for (const { entity, field, value, expected } of unicodeCases) {
          const query = { version: 1, entity, filter: { field, operator: "equals", value } };
          const result = executeMusicQuery(db, query, context);
          expect(result.ok && result.value.items.map(row => row.identity_id)).toEqual([expected]);
        }
      };
      checkUnicode();
      db.exec(`ALTER TABLE artists DROP COLUMN query_title;
        ALTER TABLE albums DROP COLUMN query_title;
        ALTER TABLE tracks DROP COLUMN query_title;
        ALTER TABLE identities DROP COLUMN query_rank;
        DROP INDEX track_artists_artist_idx;
        DELETE FROM schema_migrations WHERE version=5;`);
      migrate(db);
      checkUnicode();
    } finally {
      db.close();
    }
  });

  it("executes contracts/example-query.json and all six default rails end-to-end", () => {
    const db = createTestDb();
    try {
      const clock = { now: () => new Date("2026-12-18T00:00:00.000Z") };
      let seq = 0;
      const ids = ["artist-1", "genre-post-punk", "album-1", "album-today", "album-future", "album-undated", "track-1"];
      publishCatalogue(
        db,
        {
          providerId: "fixture",
          revision: "r1",
          snapshot: {
            artists: [{ sourceKey: "a1", name: "Artist One" }],
            genres: [{ sourceKey: "g1", name: "Post-punk" }],
            albums: [
              {
                sourceKey: "al1",
                title: "Unknown Pleasures Fixture",
                albumArtistKey: "a1",
                genreKeys: ["g1"],
                releaseYear: 1979,
                addedAt: "2026-12-01T00:00:00.000Z",
              },
              { sourceKey: "today", title: "Current Year", releaseYear: 2026, addedAt: "2026-12-18T00:00:00.000Z" },
              { sourceKey: "future", title: "Future Release", releaseYear: 2027 },
              { sourceKey: "undated", title: "Undated Release" },
            ],
            tracks: [{ sourceKey: "t1", albumKey: "al1", title: "Track One", playableRef: "sim://t1" }],
          },
        },
        { clock, idGenerator: () => ids[seq++] ?? `id-${seq}` },
      );

      const context = { nowIso: "2026-12-18T00:00:00.000Z", seed: 42, catalogueRevision: "r1" };
      const example = JSON.parse(
        readFileSync(new URL("../../../contracts/example-query.json", import.meta.url).pathname, "utf8"),
      );
      const result = executeMusicQuery(db, example, context);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.totalCount).toBe(1);
        expect(result.value.returnedCount).toBe(1);
      }

      const rails = createDefaultRails("2026-12-18").map(rail => {
        const result = executeMusicQuery(db, rail.query, { ...context, pageSize: rail.limit });
        if (!result.ok) throw new Error(result.message);
        return [rail.id, result.value.items.map(row => row.identity_id ?? row.id)];
      });
      expect(rails).toEqual([
        ["recently-added", ["album-future", "album-today", "album-undated", "album-1"]],
        ["new", ["album-today", "album-1"]],
        ["rediscover", []],
        ["random-albums", expect.arrayContaining(["album-today", "album-1", "album-future", "album-undated"])],
        ["random-artists", ["artist-1"]],
        ["random-labels", []],
        ["favourite-albums", []],
      ]);
    } finally {
      db.close();
    }
  });

  it("enforces unknown-metadata exclusion, playCount=0 vs unknown lastPlayedAt, partial-date intervals, and rolling 24h UTC cutoffs", () => {
    const db = createTestDb();
    try {
      const repos = createRepositories(db);
      const clock = { now: () => new Date("2026-12-18T12:00:00.000Z") };
      let seq = 0;
      const ids = ["ar-1", "al-known-old", "al-known-recent", "al-unknown-meta", "t-1", "t-2", "t-3"];
      publishCatalogue(
        db,
        {
          providerId: "fixture",
          revision: "r1",
          snapshot: {
            artists: [{ sourceKey: "a1", name: "Artist" }],
            genres: [],
            albums: [
              {
                sourceKey: "al1",
                title: "Old Exact Album",
                albumArtistKey: "a1",
                genreKeys: [],
                releaseYear: 1995,
                addedAt: "2026-01-01T00:00:00.000Z",
              },
              {
                sourceKey: "al2",
                title: "Partial Year Album",
                albumArtistKey: "a1",
                genreKeys: [],
                releaseYear: 2020,
                addedAt: "2026-12-17T00:00:00.000Z",
              },
              {
                sourceKey: "al3",
                title: "Unknown Date Album",
                albumArtistKey: "a1",
                genreKeys: [],
                addedAt: "2026-06-01T00:00:00.000Z",
              },
            ],
            tracks: [
              { sourceKey: "t1", albumKey: "al1", title: "T1", playableRef: "sim://1", durationSeconds: 80 },
              { sourceKey: "t2", albumKey: "al2", title: "T2", playableRef: "sim://2" },
              { sourceKey: "t3", albumKey: "al3", title: "T3", playableRef: "sim://3" },
            ],
          },
        },
        { clock, idGenerator: () => ids[seq++] ?? `id-${seq}` },
      );

      db.prepare("UPDATE albums SET release_date_start = ?, release_date_end = ?, release_date_precision = ? WHERE identity_id = ?").run(
        "1995-03-10",
        "1995-03-10",
        "exact",
        "al-known-old",
      );
      db.prepare("UPDATE albums SET release_date_start = ?, release_date_end = ?, release_date_precision = ? WHERE identity_id = ?").run(
        "2020-01-01",
        "2020-12-31",
        "year",
        "al-known-recent",
      );
      db.prepare("UPDATE albums SET edition_release_date_start = ?, edition_release_date_end = ?, edition_release_date_precision = ? WHERE identity_id = ?").run(
        "2020-06", "2020-06-30", "month", "al-known-old",
      );

      repos.appendListeningHistory({
        id: "ev-1",
        identityId: "al-known-old",
        source: "observed",
        playedAt: "2026-09-01T00:00:00.000Z",
        dedupeKey: "dk-1",
      });
      repos.appendListeningHistory({
        id: "ev-2",
        identityId: "al-known-recent",
        source: "observed",
        playedAt: "2026-12-16T12:00:00.000Z",
        dedupeKey: "dk-2",
      });

      const ctx = { nowIso: "2026-12-18T12:00:00.000Z", seed: 7, catalogueRevision: "r1" };

      const after1995 = executeMusicQuery(
        db,
        { version: 1, entity: "album", filter: { field: "releaseYear", operator: "after", value: 1995 } },
        ctx,
      );
      expect(after1995.ok && after1995.value.items.map((r) => r.identity_id)).toEqual(["al-known-recent"]);

      const before2025 = executeMusicQuery(
        db,
        { version: 1, entity: "album", filter: { field: "releaseYear", operator: "before", value: 2025 } },
        ctx,
      );
      expect(before2025.ok && before2025.value.items.map((r) => r.identity_id)).toEqual(["al-known-old", "al-known-recent"]);

      const unknownYear = executeMusicQuery(
        db,
        { version: 1, entity: "album", filter: { field: "releaseYear", operator: "isUnknown" } },
        ctx,
      );
      expect(unknownYear.ok && unknownYear.value.items.map((r) => r.identity_id)).toEqual(["al-unknown-meta"]);

      const zeroPlays = executeMusicQuery(
        db,
        { version: 1, entity: "album", filter: { field: "playCount", operator: "eq", value: 0 } },
        ctx,
      );
      expect(zeroPlays.ok && zeroPlays.value.items.map((r) => r.identity_id)).toEqual(["al-unknown-meta"]);

      const beforeMid2020 = executeMusicQuery(
        db,
        { version: 1, entity: "album", filter: { field: "releaseDate", operator: "before", value: "2020-06-01" } },
        ctx,
      );
      expect(beforeMid2020.ok && beforeMid2020.value.items.map((r) => r.identity_id)).toEqual(["al-known-old"]);

      const interval = executeMusicQuery(db, {
        version: 1, entity: "track",
        filter: { field: "editionReleaseDate", operator: "between", value: ["2020-06-01", "2020-06-30"] },
      }, ctx);
      expect(interval.ok && interval.value.items.map(row => row.identity_id)).toEqual(["t-1"]);

      const duration = executeMusicQuery(db, {
        version: 1, entity: "album",
        filter: { field: "durationSeconds", operator: "eq", value: 80 },
      }, ctx);
      expect(duration.ok && duration.value.items.map(row => row.identity_id)).toEqual(["al-known-old"]);

      db.prepare("UPDATE albums SET release_date_start = ?, release_date_end = ? WHERE identity_id = ?")
        .run("2020-03-10", "2020-03-10", "al-known-old");
      for (const direction of ["asc", "desc"]) {
        const byPrecision = executeMusicQuery(db, {
          version: 1, entity: "track", orderBy: [{ field: "releaseDate", direction }],
        }, ctx);
        expect(byPrecision.ok && byPrecision.value.items.map(row => row.identity_id)).toEqual(["t-1", "t-2", "t-3"]);
      }

      const older30 = executeMusicQuery(
        db,
        { version: 1, entity: "album", filter: { field: "lastPlayedAt", operator: "olderThanDays", value: 30 } },
        ctx,
      );
      expect(older30.ok && older30.value.items.map((r) => r.identity_id)).toEqual(["al-known-old"]);

      const sortedYear = executeMusicQuery(
        db,
        { version: 1, entity: "album", filter: null, orderBy: [{ field: "releaseYear", direction: "asc" }] },
        ctx,
      );
      expect(sortedYear.ok && sortedYear.value.items.map((r) => r.identity_id)).toEqual([
        "al-known-old",
        "al-known-recent",
        "al-unknown-meta",
      ]);
    } finally {
      db.close();
    }
  });

  it("supports deterministic random ordering, cursor pagination, and stale cursor invalidation", () => {
    const db = createTestDb();
    try {
      const fixture = generateCatalogue({ count: 120, random: createSeededRandom(99) });
      const clock = { now: () => new Date("2026-12-18T00:00:00.000Z") };
      let seq = 0;
      publishCatalogue(
        db,
        {
          providerId: "sim",
          revision: "rev-1",
          snapshot: {
            artists: fixture.artists.map((a) => ({ sourceKey: a.sourceKey, name: a.name })),
            genres: [],
            albums: fixture.albums.map((a) => ({ sourceKey: a.sourceKey, title: a.title, albumArtistKey: a.albumArtistKey })),
            tracks: fixture.tracks.map((t) => ({ sourceKey: t.sourceKey, albumKey: t.albumKey, title: t.title, playableRef: t.playableRef })),
          },
        },
        { clock, idGenerator: () => `id-${++seq}` },
      );

      const q = {
        version: 1 as const,
        entity: "album" as const,
        filter: null,
        orderBy: [{ field: "random" as const, direction: "asc" as const }],
      };
      const ctx1 = { nowIso: "2026-12-18T00:00:00.000Z", seed: 101, catalogueRevision: "rev-1", pageSize: 5 };
      const ctx2 = { ...ctx1, seed: 202 };

      vi.stubGlobal("Buffer", undefined);
      const p1a = executeMusicQuery(db, q, ctx1);
      const p1b = executeMusicQuery(db, q, ctx1);
      const p1Diff = executeMusicQuery(db, q, ctx2);
      expect(p1a.ok && p1b.ok && p1Diff.ok).toBe(true);
      if (p1a.ok && p1b.ok && p1Diff.ok) {
        expect(p1a.value.items.map((r) => r.identity_id)).toEqual(p1b.value.items.map((r) => r.identity_id));
        expect(p1a.value.items.map((r) => r.identity_id)).not.toEqual(p1Diff.value.items.map((r) => r.identity_id));
        const cursor = p1a.value.nextCursor;
        expect(cursor).not.toBeNull();
        if (cursor) {
          const p2 = executeMusicQuery(db, q, { ...ctx1, cursor });
          expect(p2.ok).toBe(true);
          if (p2.ok) {
            expect(p2.value.items.length).toBeGreaterThan(0);
            expect(p2.value.items[0]?.identity_id).not.toBe(p1a.value.items[0]?.identity_id);
          }

          const staleSeed = executeMusicQuery(db, q, { ...ctx2, cursor });
          expect(staleSeed.ok).toBe(false);
          const staleRev = executeMusicQuery(db, q, { ...ctx1, catalogueRevision: "rev-2", cursor });
          expect(staleRev.ok).toBe(false);
          const differentQuery = { ...q, filter: { field: "title", operator: "contains", value: "Light" } };
          expect(executeMusicQuery(db, differentQuery, { ...ctx1, cursor }))
            .toMatchObject({ ok: false, code: "INVALID_QUERY" });
          expect(executeMusicQuery(db, { ...q, limit: 6 }, { ...ctx1, cursor }))
            .toMatchObject({ ok: false, code: "INVALID_QUERY" });
          expect(executeMusicQuery(db, q, { ...ctx1, cursor: "malformed" }))
            .toMatchObject({ ok: false, code: "INVALID_QUERY" });
        }
      }
    } finally {
      vi.unstubAllGlobals();
      db.close();
    }
  });

  it("safely parameterizes arbitrary user title strings (property test) and queries 65,000 tracks", () => {
    const db = createTestDb();
    try {
      const fixture = generateCatalogue({ count: 65000, random: createSeededRandom(1234) });
      const clock = { now: () => new Date("2026-12-18T00:00:00.000Z") };
      let seq = 0;
      publishCatalogue(
        db,
        {
          providerId: "sim",
          revision: "rev-perf",
          snapshot: {
            artists: fixture.artists.map((a) => ({ sourceKey: a.sourceKey, name: a.name })),
            genres: [],
            albums: fixture.albums.map((a) => ({
              sourceKey: a.sourceKey,
              title: a.title,
              albumArtistKey: a.albumArtistKey,
              ...(a.releaseDate.value ? { releaseYear: Number(a.releaseDate.value.slice(0, 4)) } : {}),
              addedAt: "2026-12-01T00:00:00.000Z",
            })),
            tracks: fixture.tracks.map((t) => ({ sourceKey: t.sourceKey, albumKey: t.albumKey, title: t.title, playableRef: t.playableRef })),
          },
        },
        { clock, idGenerator: () => `id-${++seq}` },
      );

      const ctx = { nowIso: "2026-12-18T00:00:00.000Z", seed: 77, catalogueRevision: "rev-perf" };

      fc.assert(
        fc.property(fc.string({ minLength: 1, maxLength: 60 }), (needle) => {
          const res = executeMusicQuery(
            db,
            { version: 1, entity: "album", filter: { field: "title", operator: "contains", value: needle }, limit: 10 },
            ctx,
          );
          expect(res.ok).toBe(true);
        }),
        { numRuns: 30 },
      );

      const query = {
        version: 1,
        entity: "track",
        filter: { field: "releaseYear", operator: "between", value: [1990, 2020] },
        orderBy: [{ field: "addedAt", direction: "desc" }],
        limit: 50,
      };
      const measure = () => {
        const start = performance.now();
        const res = executeMusicQuery(db, query, ctx);
        const duration = performance.now() - start;
        expect(res.ok && res.value.returnedCount).toBe(50);
        return duration;
      };
      measure();
      if (process.env.REVOLVE_BENCHMARK === "1") {
        const samples = Array.from({ length: 30 }, measure).sort((a, b) => a - b);
        const p95 = samples[Math.ceil(samples.length * 0.95) - 1]!;
        console.info(`Desktop Node/SQLite (not physical-device validation), 65,000-track release-year range + addition-date sort, page of 50: p95 ${p95.toFixed(1)} ms (n=${samples.length})`);
      }
    } finally {
      db.close();
    }
  }, process.env.REVOLVE_BENCHMARK === "1" ? 180_000 : 30_000);
});
