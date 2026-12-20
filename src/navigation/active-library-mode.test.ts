import { describe, expect, it } from "vitest";
import {
  getActiveLibraryMode,
  resolveSearchLibraryMode,
  setActiveLibraryMode,
  subscribeToActiveLibraryMode,
} from "./active-library-mode";

describe("active library mode", () => {
  it("uses Home's selected demo library for Search in development", () => {
    setActiveLibraryMode("demo");

    expect(resolveSearchLibraryMode(getActiveLibraryMode(), true)).toBe("demo");
  });

  it("always uses the real library in production regardless of active demo mode", () => {
    setActiveLibraryMode("demo");

    expect(resolveSearchLibraryMode(getActiveLibraryMode(), false)).toBe("sonos");
  });

  it("defaults Search to the real library until Home selects a mode", () => {
    setActiveLibraryMode(null);

    expect(resolveSearchLibraryMode(getActiveLibraryMode(), true)).toBe("sonos");
  });

  it("notifies Search when Home changes the selected library", () => {
    const observedModes: (ReturnType<typeof getActiveLibraryMode>)[] = [];
    const unsubscribe = subscribeToActiveLibraryMode(() => {
      observedModes.push(getActiveLibraryMode());
    });

    setActiveLibraryMode("demo");
    setActiveLibraryMode("sonos");
    unsubscribe();

    expect(observedModes).toEqual(["demo", "sonos"]);
  });
});
