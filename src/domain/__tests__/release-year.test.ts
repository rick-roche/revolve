import { describe, expect, it } from "vitest";
import { extractReleaseYearFromMediaPath, parseReleaseYearFromDate } from "../release-year";

describe("release-year extraction", () => {
  it("parses leading date years and validates bounds", () => {
    expect(parseReleaseYearFromDate("2003-02-01", 2026)).toBe(2003);
    expect(parseReleaseYearFromDate("1850", 2026)).toBeUndefined();
    expect(parseReleaseYearFromDate("2099", 2026)).toBeUndefined();
    expect(parseReleaseYearFromDate("10000", 2026)).toBeUndefined();
  });

  it("extracts album-folder years from media and encoded artwork paths", () => {
    expect(extractReleaseYearFromMediaPath("x-file-cifs://eternos/Music/Air - 10 000 Hz Legend (2021) [FLAC]/01 - 1984.flac", 2026)).toBe(2021);
    const art = "/getaa?u=x-file-cifs%3a%2f%2feternos%2fMusic%2fFischerspooner%2520-%2520%25231%2520(2003)%2520%255bFLAC%255d%2f01%2520-%2520Sweetness.flac&v=873";
    expect(extractReleaseYearFromMediaPath(art, 2026)).toBe(2003);
  });

  it("checks a disc folder's parent, and ignores track filename years", () => {
    expect(extractReleaseYearFromMediaPath("x-file-cifs://host/Album (2003)/Disc 1/01 - Song.flac", 2026)).toBe(2003);
    expect(extractReleaseYearFromMediaPath("x-file-cifs://host/Album/1984.flac", 2026)).toBeUndefined();
  });

  it("prefers the first parenthesized year and falls back to bracketed years", () => {
    expect(extractReleaseYearFromMediaPath("x-file-cifs://host/Album (2001) (2002)/track.flac", 2026)).toBe(2001);
    expect(extractReleaseYearFromMediaPath("x-file-cifs://host/Album [2001]/track.flac", 2026)).toBe(2001);
  });
});
