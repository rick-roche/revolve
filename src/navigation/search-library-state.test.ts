import { describe, expect, it, vi } from "vitest";

import { acquireSearchLibrary, resolveSearchLibraryState } from "./search-library-state";

describe("search library state", () => {
  it("does not expose a library or error from a different mode", () => {
    const previous = { mode: "demo" as const, library: { getRevision: () => 1 }, close: vi.fn() };

    expect(resolveSearchLibraryState("sonos", previous)).toBeUndefined();
  });

  it("closes each acquired library handle at most once", () => {
    const close = vi.fn();
    const lease = acquireSearchLibrary("demo", () => ({ close }));

    lease.close();
    lease.close();

    expect(close).toHaveBeenCalledTimes(1);
  });

  it("returns an error state without a handle after open fails, then allows a later successful open", () => {
    const failed = acquireSearchLibrary("sonos", () => {
      throw new Error("database unavailable");
    });
    const recovered = acquireSearchLibrary("sonos", () => ({ close: vi.fn() }));

    expect(failed).toMatchObject({ mode: "sonos", error: "database unavailable" });
    expect("library" in failed).toBe(false);
    expect(resolveSearchLibraryState("sonos", recovered)?.mode).toBe("sonos");
    expect(resolveSearchLibraryState("demo", recovered)).toBeUndefined();
  });
});
