import { expect, it } from "vitest";
import { parsePartialReleaseDate } from "../../providers/musicbrainz/musicbrainz-client";

it("parses release date precision without inventing a day", () => {
  expect(parsePartialReleaseDate("1997")).toMatchObject({ raw: "1997", precision: "year", start: "1997", end: "1997" });
  expect(parsePartialReleaseDate("1997-05")).toMatchObject({ precision: "month", start: "1997-05", end: "1997-05" });
  expect(parsePartialReleaseDate("1997-05-21")).toMatchObject({ precision: "day", start: "1997-05-21", end: "1997-05-21" });
  expect(parsePartialReleaseDate("1997-02-29")).toBeNull();
});
