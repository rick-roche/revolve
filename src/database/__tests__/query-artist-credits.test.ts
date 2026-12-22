import { expect, it } from "vitest";
import * as fc from "fast-check";
import { publishCatalogue } from "../catalogue-publisher";
import { migrate } from "../migrations";
import { NodeSqliteDatabase } from "../node-driver";
import { executeMusicQuery } from "../query-executor";

it("filters artist credits and inherited genres by stable ID without matching unknown metadata", () => {
  const db = new NodeSqliteDatabase(":memory:");
  const context = { catalogueRevision: "credits", nowIso: "2026-12-18T00:00:00.000Z", seed: 1 };
  const ids = [
    "artist-lead", "artist-guest", "artist-unlinked", "genre-album", "genre-track",
    "album-credited", "album-unknown", "track-duet", "track-solo", "track-unknown",
  ].values();
  try {
    migrate(db);
    publishCatalogue(db, {
      providerId: "fixture",
      revision: context.catalogueRevision,
      snapshot: {
        artists: [
          { sourceKey: "lead", name: "Same Name" },
          { sourceKey: "guest", name: "Same Name" },
          { sourceKey: "unlinked", name: "Unlinked" },
        ],
        genres: [
          { sourceKey: "album-genre", name: "Album Genre" },
          { sourceKey: "track-genre", name: "Track Genre" },
        ],
        albums: [
          { sourceKey: "credited", title: "Credited", albumArtistKey: "lead", genreKeys: ["album-genre"] },
          { sourceKey: "unknown", title: "Unknown" },
        ],
        tracks: [
          { sourceKey: "duet", albumKey: "credited", title: "Duet", artistKeys: ["lead", "guest"], genreKeys: ["track-genre"], playableRef: "duet" },
          { sourceKey: "solo", albumKey: "credited", title: "Solo", artistKeys: ["lead"], playableRef: "solo" },
          { sourceKey: "unknown", albumKey: "unknown", title: "Unknown", playableRef: "unknown" },
        ],
      },
    }, {
      clock: { now: () => new Date(context.nowIso) },
      idGenerator: () => {
        const next = ids.next();
        if (next.done) throw new Error("Missing fixture ID");
        return next.value;
      },
    });

    const cases = [
      { entity: "artist", field: "artist", operator: "in", expected: ["artist-guest"] },
      { entity: "artist", field: "artist", operator: "notIn", expected: ["artist-lead", "artist-unlinked"] },
      { entity: "album", field: "artist", operator: "in", expected: [] },
      { entity: "album", field: "artist", operator: "notIn", expected: ["album-credited"] },
      { entity: "album", field: "albumArtist", operator: "notIn", expected: ["album-credited"] },
      { entity: "track", field: "artist", operator: "in", expected: ["track-duet"] },
      { entity: "track", field: "artist", operator: "notIn", expected: ["track-solo"] },
      { entity: "track", field: "albumArtist", operator: "in", expected: [] },
      { entity: "track", field: "albumArtist", operator: "notIn", expected: ["track-duet", "track-solo"] },
    ];
    for (const { entity, field, operator, expected } of cases) {
      const filter = { field, operator, value: ["artist-guest", "missing-id"] };
      const result = executeMusicQuery(db, { version: 1, entity, filter }, context);
      if (!result.ok) throw new Error(result.message);
      expect(result.value.items.map(item => item.identity_id), `${entity}.${field} ${operator}`).toEqual(expected);
      expect(result.value.totalCount).toBe(expected.length);
    }

    const genreCases = [
      { entity: "album", operator: "in", genreIds: ["genre-track"], expected: ["album-credited"] },
      { entity: "album", operator: "notIn", genreIds: ["genre-track"], expected: [] },
      { entity: "artist", operator: "in", genreIds: ["genre-track"], expected: ["artist-guest", "artist-lead"] },
      { entity: "artist", operator: "in", genreIds: ["genre-album"], expected: ["artist-guest", "artist-lead"] },
      { entity: "artist", operator: "notIn", genreIds: ["missing-id"], expected: ["artist-guest", "artist-lead"] },
      { entity: "track", operator: "in", genreIds: ["genre-album"], expected: ["track-duet", "track-solo"] },
      { entity: "track", operator: "notIn", genreIds: ["genre-track"], expected: ["track-solo"] },
    ];
    for (const { entity, operator, genreIds, expected } of genreCases) {
      const filter = { field: "genre", operator, value: genreIds };
      const result = executeMusicQuery(db, { version: 1, entity, filter }, context);
      if (!result.ok) throw new Error(result.message);
      expect(result.value.items.map(item => item.identity_id), `${entity}.genre ${operator}`).toEqual(expected);
    }

    // Independent view of the same catalogue, including inherited genres and unknowns.
    const relationships = {
      artist: [
        { id: "artist-guest", genres: ["genre-album", "genre-track"], credits: ["artist-guest"] },
        { id: "artist-lead", genres: ["genre-album", "genre-track"], credits: ["artist-lead"] },
        { id: "artist-unlinked", genres: [], credits: ["artist-unlinked"] },
      ],
      track: [
        { id: "track-duet", genres: ["genre-album", "genre-track"], credits: ["artist-lead", "artist-guest"] },
        { id: "track-solo", genres: ["genre-album"], credits: ["artist-lead"] },
        { id: "track-unknown", genres: [], credits: [] },
      ],
    };
    const operator = fc.constantFrom("in", "notIn");
    fc.assert(fc.property(
      fc.constantFrom("artist", "track"),
      fc.subarray(["genre-album", "genre-track", "missing-id"], { minLength: 1 }),
      fc.subarray(["artist-lead", "artist-guest", "missing-id"], { minLength: 1 }),
      operator, operator, fc.constantFrom("all", "any"),
      (entity, genres, credits, genreOperator, creditOperator, group) => {
        const matches = (known: string[], selected: string[], mode: "in" | "notIn") => {
          if (known.length === 0) return false;
          const overlaps = known.some(id => selected.includes(id));
          return mode === "in" ? overlaps : !overlaps;
        };
        const expected = relationships[entity].filter(row => {
          const genreMatches = matches(row.genres, genres, genreOperator);
          const creditsMatch = matches(row.credits, credits, creditOperator);
          return group === "all" ? genreMatches && creditsMatch : genreMatches || creditsMatch;
        }).map(row => row.id);
        const filter = { [group]: [
          { field: "genre", operator: genreOperator, value: genres },
          { field: "artist", operator: creditOperator, value: credits },
        ] };
        const result = executeMusicQuery(db, { version: 1, entity, filter }, context);
        if (!result.ok) throw new Error(result.message);
        expect(result.value.items.map(item => item.identity_id)).toEqual(expected);
        expect(result.value.totalCount).toBe(expected.length);
      },
    ), { seed: 1, numRuns: 100 });

    for (const field of ["genre", "artist", "albumArtist"]) {
      const orderBy = [{ field, direction: "asc" }];
      expect(executeMusicQuery(db, { version: 1, entity: "track", orderBy }, context))
        .toMatchObject({ ok: false, code: "INVALID_QUERY" });
    }
  } finally {
    db.close();
  }
});
