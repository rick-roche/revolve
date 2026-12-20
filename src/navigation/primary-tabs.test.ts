import { describe, expect, it } from "vitest";
import { primaryTabs } from "./primary-tabs";

describe("primary navigation", () => {
  it("defines the four stable primary destinations in product order", () => {
    expect(primaryTabs.map(({ name, title }) => [name, title])).toEqual([
      ["index", "Home"],
      ["library", "Library"],
      ["search", "Search"],
      ["mixes", "Mixes"],
    ]);
  });
});
