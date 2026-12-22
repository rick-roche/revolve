import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

describe("domain test tooling", () => {
  it("runs a smoke unit test", () => {
    expect("revolve").toBe("revolve");
  });

  it("preserves string length under reversal", () => {
    fc.assert(
      fc.property(fc.string(), (value) => {
        expect([...value].reverse()).toHaveLength([...value].length);
      }),
    );
  });
});
