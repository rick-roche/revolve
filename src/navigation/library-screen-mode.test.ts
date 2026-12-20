import { describe, expect, it } from "vitest";
import {
  rejectsLibraryDemoRoute,
  resolveLibraryScreenMode,
  resolveLibraryScreenSelection,
  type LibraryScreenSelection,
} from "./library-screen-mode";
import { librarySelectionKey } from "./library-routes";

describe("resolveLibraryScreenSelection", () => {
  it("uses a newly navigated route mode and IDs together before rendering", () => {
    const previous: LibraryScreenSelection = {
      key: librarySelectionKey({ mode: "sonos", genreId: "old", selectionId: "1" }),
      mode: "sonos",
      showSelection: true,
    };
    const nextKey = librarySelectionKey({ mode: "demo", genreId: "new", selectionId: "2" });

    expect(resolveLibraryScreenSelection(nextKey, "demo", previous)).toEqual({
      key: nextKey,
      mode: "demo",
      showSelection: true,
    });
  });

  it("preserves a user-selected mode while the current route selection stays mounted", () => {
    const selected: LibraryScreenSelection = { key: "demo:genre:4", mode: "sonos", showSelection: false };

    expect(resolveLibraryScreenSelection("demo:genre:4", "demo", selected)).toBe(selected);
  });

  it("falls back to the real library for a demo route in production", () => {
    expect(resolveLibraryScreenMode("demo", false)).toBe("sonos");
  });

  it("rejects a production demo route before rendering library content", () => {
    expect(rejectsLibraryDemoRoute("demo", false)).toBe(true);
  });

  it("rejects a repeated production mode query if any value requests demo", () => {
    expect(rejectsLibraryDemoRoute(["sonos", "demo"], false)).toBe(true);
    expect(rejectsLibraryDemoRoute(["demo", "sonos"], false)).toBe(true);
  });

  it("does not reject demo routes in development", () => {
    expect(rejectsLibraryDemoRoute(["sonos", "demo"], true)).toBe(false);
    expect(resolveLibraryScreenMode(["sonos", "demo"], true)).toBe("demo");
  });

  it("accepts a demo route in development", () => {
    expect(resolveLibraryScreenMode("demo", true)).toBe("demo");
  });
});
