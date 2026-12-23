import { describe, expect, it } from "vitest";
import { createBuiltinQueries } from "./builtins";

describe("createBuiltinQueries", () => {
  it("provides seven validated queries and explicitly defers unsupported extensions", () => {
    const queries = createBuiltinQueries("2026-02-01");
    expect(queries.filter(item => item.supported)).toHaveLength(7);
    expect(queries.filter(item => !item.supported)).toHaveLength(2);
    expect(queries.find((item): item is Extract<typeof item, { supported: true }> => item.id === "from-vault")?.query).toMatchObject({
      filter: { field: "releaseYear", operator: "before", value: 2007 },
    });
  });
});
