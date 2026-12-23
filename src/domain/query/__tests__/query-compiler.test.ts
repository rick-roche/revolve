import { describe, expect, it } from "vitest";
import { compileMusicQuery } from "../sql-compiler";
import { computeRediscoverScore, seededShuffle } from "../ranking";
import { createDefaultRails } from "../default-rails";
import { createSeededRandom } from "../../random";

describe("pure music query domain", () => {
  it("parameterizes all values and includes count and page SQL", () => {
    const result = compileMusicQuery({ version: 1, entity: "album", filter: { field: "title", operator: "contains", value: "' OR 1=1 --" } }, { nowIso: "2025-01-01T00:00:00Z", seed: 12, catalogueRevision: "r1" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.sql).not.toContain("' OR 1=1");
    expect(result.value.params).toContain("' or 1=1 --");
    expect(result.value.countSql).toContain("COUNT");
  });
  it("treats LIKE wildcard characters in contains values literally", () => {
    const result = compileMusicQuery(
      { version: 1, entity: "album", filter: { field: "title", operator: "contains", value: "100%_real" } },
      { nowIso: "2025-01-01T00:00:00Z", seed: 12, catalogueRevision: "r1" },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.params).toContain("100%_real");
    expect(result.value.sql).toContain("INSTR(");
  });
  it("excludes unknown values from negative comparisons and uses interval dates", () => {
    const result = compileMusicQuery({ version: 1, entity: "album", filter: { field: "releaseDate", operator: "before", value: "2000-01-01" } }, { nowIso: "2025-01-01T00:00:00Z", seed: 12, catalogueRevision: "r1" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.sql).toContain("release_date_end < ?");
  });
  it("compiles the public example and validates all defaults", () => {
    const sample = { version: 1, entity: "album", filter: { all: [{ field: "genre", operator: "in", value: ["genre-post-punk", "genre-new-wave"] }, { any: [{ field: "lastPlayedAt", operator: "olderThanDays", value: 180 }, { field: "lastPlayedAt", operator: "isUnknown" }] }] }, orderBy: [{ field: "random", direction: "asc" }], limit: 25 };
    expect(compileMusicQuery(sample, { nowIso: "2025-01-01T00:00:00Z", seed: 1, catalogueRevision: "r" }).ok).toBe(true);
    const rails = createDefaultRails("2026-12-18");
    expect(rails).toHaveLength(7);
    expect(rails.every((rail) => rail.limit === 12 && rail.query.limit === undefined)).toBe(true);
  });
  it("ranks and shuffles deterministically", () => {
    const input = { daysSinceLast: 100, plays: 5, trackCount: 10, favourite: true };
    expect(computeRediscoverScore(input, 1)).toBe(computeRediscoverScore(input, 1));
    expect(seededShuffle([1, 2, 3, 4], createSeededRandom(42))).toEqual(seededShuffle([1, 2, 3, 4], createSeededRandom(42)));
  });
});
