import { describe, expect, it } from "vitest";
import { libraryGenreHref, libraryLabelHref, librarySelectionKey } from "./library-routes";

describe("libraryGenreHref", () => {
  it("opens the Library route filtered by the selected genre ID", () => {
    expect(libraryGenreHref("sonos", "genre-42", "1")).toEqual({
      pathname: "/library",
      params: { mode: "sonos", genreId: "genre-42", selectionId: "1" },
    });
  });

  it("distinguishes repeated explicit selections of the same genre", () => {
    const first = libraryGenreHref("sonos", "genre-42", "1");
    const second = libraryGenreHref("sonos", "genre-42", "2");
    const mountedWithNestedDetail = librarySelectionKey({
      mode: "sonos",
      genreId: first.params.genreId,
      selectionId: first.params.selectionId,
      albumId: "album-7",
    });

    expect(first.params.genreId).toBe(second.params.genreId);
    expect(first.params.selectionId).not.toBe(second.params.selectionId);
    expect(mountedWithNestedDetail).not.toBe(librarySelectionKey(second.params));
  });

  it("keeps the mounted Library identity stable without a new selection intent", () => {
    const params = { mode: "sonos" as const, genreId: "genre-42" };

    expect(librarySelectionKey(params)).toBe(librarySelectionKey(params));
  });

  it("opens the Library route filtered by the selected record label ID", () => {
    const first = libraryLabelHref("sonos", "label-7", "1");
    const second = libraryLabelHref("sonos", "label-7", "2");
    expect(first).toEqual({
      pathname: "/library",
      params: { mode: "sonos", labelId: "label-7", selectionId: "1" },
    });
    expect(librarySelectionKey(first.params)).not.toBe(librarySelectionKey(second.params));
  });
});
