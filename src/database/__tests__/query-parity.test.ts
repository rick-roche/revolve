import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { publishCatalogue } from "../catalogue-publisher";
import { migrate } from "../migrations";
import { NodeSqliteDatabase } from "../node-driver";
import { executeMusicQuery } from "../query-executor";
import { createRepositories } from "../repositories";

type Album = {
  id: string;
  title: string;
  year?: number;
  plays: number;
  favourite: boolean;
};

type Filter =
  | { all: Filter[] }
  | { any: Filter[] }
  | { field: "title"; operator: "contains"; value: string }
  | { field: "playCount"; operator: "gt"; value: number }
  | { field: "favourite"; operator: "eq"; value: boolean }
  | { field: "releaseYear"; operator: "isUnknown" };

function matches(album: Album, filter: Filter): boolean {
  if ("all" in filter) return filter.all.every(child => matches(album, child));
  if ("any" in filter) return filter.any.some(child => matches(album, child));
  switch (filter.field) {
    case "title": return album.title.toLowerCase().includes(filter.value.toLowerCase());
    case "playCount": return album.plays > filter.value;
    case "favourite": return album.favourite === filter.value;
    case "releaseYear": return album.year === undefined;
  }
}

function reference(albums: Album[], filter: Filter | null, direction: "asc" | "desc", limit: number) {
  const found = albums.filter(album => filter === null || matches(album, filter));
  found.sort((left, right) => {
    if (left.year !== right.year) {
      if (left.year === undefined) return 1;
      if (right.year === undefined) return -1;
      return (left.year - right.year) * (direction === "asc" ? 1 : -1);
    }
    return left.id < right.id ? -1 : left.id === right.id ? 0 : 1;
  });
  return { totalCount: found.length, ids: found.slice(0, limit).map(album => album.id) };
}

const leaf: fc.Arbitrary<Filter> = fc.oneof(
  fc.constantFrom("loud", "%_", "QUIET", "Missing").map((value): Filter => ({ field: "title", operator: "contains", value })),
  fc.integer({ min: 0, max: 3 }).map((value): Filter => ({ field: "playCount", operator: "gt", value })),
  fc.boolean().map((value): Filter => ({ field: "favourite", operator: "eq", value })),
  fc.constant({ field: "releaseYear", operator: "isUnknown" }),
);
const filters = fc.oneof(
  fc.constant(null),
  leaf,
  fc.tuple(leaf, leaf, leaf).map(([first, second, third]) => ({ all: [first, { any: [second, third] }] })),
  fc.tuple(leaf, leaf, leaf).map(([first, second, third]) => ({ any: [first, { all: [second, third] }] })),
);

describe("SQLite album query parity", () => {
  it("matches an independent evaluator across filters, sort order, counts and limited pages", () => {
    const albums: Album[] = [
      { id: "ad-aa", title: "Loud %_ sounds", year: 2005, plays: 0, favourite: true },
      { id: "aa-aa", title: "Loud xx sounds", year: 2005, plays: 2, favourite: false },
      { id: "ab-aa", title: "Quiet", year: 1990, plays: 1, favourite: true },
      { id: "ac-aa", title: "Quiet time", plays: 3, favourite: false },
    ];
    const db = new NodeSqliteDatabase(":memory:");
    const context = { catalogueRevision: "parity", nowIso: "2026-12-18T00:00:00.000Z", seed: 1 };
    try {
      migrate(db);
      const ids = ["artist", ...albums.map(album => album.id)].values();
      publishCatalogue(db, {
        providerId: "fixture",
        revision: context.catalogueRevision,
        snapshot: {
          artists: [{ sourceKey: "artist", name: "Artist" }],
          genres: [],
          tracks: [],
          albums: albums.map(album => ({
            sourceKey: album.id, title: album.title, albumArtistKey: "artist",
            ...(album.year === undefined ? {} : { releaseYear: album.year }),
          })),
        },
      }, {
        clock: { now: () => new Date(context.nowIso) },
        idGenerator: () => {
          const next = ids.next();
          if (next.done) throw new Error("Missing fixture ID");
          return next.value;
        },
      });
      const repos = createRepositories(db);
      for (const album of albums) {
        if (album.favourite) repos.setFavourite(album.id, true);
        for (let play = 0; play < album.plays; play++) {
          const id = `${album.id}-${play}`;
          repos.appendListeningHistory({
            id, identityId: album.id, source: "observed", playedAt: context.nowIso, dedupeKey: id,
          });
        }
      }

      const randomQuery = { version: 1, entity: "album", orderBy: [{ field: "random", direction: "asc" }] };
      for (const [seed, expected] of [
        [101, ["aa-aa", "ab-aa", "ad-aa", "ac-aa"]],
        [202, ["ab-aa", "aa-aa", "ad-aa", "ac-aa"]],
      ] as const) {
        const result = executeMusicQuery(db, randomQuery, { ...context, seed });
        expect(result.ok && result.value.items.map(row => row.identity_id)).toEqual(expected);
      }

      fc.assert(fc.property(filters, fc.constantFrom("asc", "desc"), fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 1, max: 3 }), (filter, direction, limit, pageSize) => {
          const expected = reference(albums, filter, direction, limit);
          const query = { version: 1, entity: "album", filter, orderBy: [{ field: "releaseYear", direction }], limit };
          let cursor: string | null = null;
          for (let start = 0; ; start += pageSize) {
            const pageContext = { ...context, pageSize, ...(cursor ? { cursor } : {}) };
            const result = executeMusicQuery(db, query, pageContext);
            if (!result.ok) throw new Error(result.message);
            const page = expected.ids.slice(start, start + pageSize);
            expect(result.value.items.map(item => item.identity_id)).toEqual(page);
            expect(result.value.totalCount).toBe(expected.totalCount);
            expect(result.value.returnedCount).toBe(page.length);
            cursor = result.value.nextCursor;
            const hasNext = start + pageSize < expected.ids.length;
            expect(cursor !== null).toBe(hasNext);
            if (!hasNext) break;
          }
        }), {
          seed: 1,
          numRuns: 100,
          examples: [
            [null, "desc", 2, 1],
            [null, "asc", 1, 3],
            [null, "asc", 3, 2],
            [null, "desc", 4, 3],
            [{ field: "title", operator: "contains", value: "%_" }, "asc", 4, 2],
          ],
        });
    } finally {
      db.close();
    }
  });
});
