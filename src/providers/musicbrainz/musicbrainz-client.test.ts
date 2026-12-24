import { describe, expect, it, vi } from "vitest";
import { createMusicBrainzClient, parsePartialReleaseDate } from "./musicbrainz-client";

describe("parsePartialReleaseDate", () => {
  it("accepts year, month, and calendar-valid day precision", () => {
    expect(parsePartialReleaseDate("2024")).toMatchObject({ year: 2024, precision: "year" });
    expect(parsePartialReleaseDate("2024-02")).toMatchObject({ precision: "month" });
    expect(parsePartialReleaseDate("2024-02-29")).toMatchObject({ precision: "day" });
  });

  it.each(["0000", "2024-13", "2023-02-29", "2024-04-31", "24-01-01", "2024-01-01x"])(
    "rejects invalid date %s",
    raw => expect(parsePartialReleaseDate(raw)).toBeNull(),
  );
});

describe("createMusicBrainzClient", () => {
  const clientFor = (fetchFn: typeof fetch, maxRetries = 2) => {
    let now = 0;
    return createMusicBrainzClient({
      userAgent: "Revolve test",
      fetchFn,
      clock: { now: () => now },
      sleep: async (ms: number) => { now += ms; },
      minIntervalMs: 0,
      maxRetries,
    });
  };
  const response = (body: unknown, status = 200, headers?: HeadersInit) =>
    new Response(JSON.stringify(body), headers ? { status, headers } : { status });

  it("matches the highest confident valid release group and its first valid edition date", async () => {
    const fetchFn = vi.fn(async () => response({
      "release-groups": [
        { id: "bad", title: "Bad date", "first-release-date": "2024-02-30", score: 100 },
        { id: "match", title: "Album", "first-release-date": "1998", score: 96, releases: [{ date: "bad" }, { date: "1998-06" }] },
      ],
    }));
    const match = await clientFor(fetchFn).lookupAlbum({ artist: "Artist", album: "Album" });
    expect(match).toMatchObject({ status: "matched", confidence: 0.96, originalDate: { raw: "1998" }, editionDate: { raw: "1998-06" } });
    expect(fetchFn).toHaveBeenCalledWith(expect.stringContaining('artist%3A%22Artist%22'), expect.objectContaining({ headers: { "User-Agent": "Revolve test" } }));
  });

  it("escapes Lucene syntax and quotes in artist and album values", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => response({ "release-groups": [] }));
    await clientFor(fetchFn).lookupAlbum({ artist: 'A+B (Live)', album: '12" Remixes AND *' });
    const url = String(fetchFn.mock.calls[0]?.[0]);
    expect(new URL(url).searchParams.get("query")).toBe('artist:"A\\+B \\(Live\\)" AND releasegroup:"12\\" Remixes AND \\*"');
  });

  it("returns negative and ambiguous outcomes for no valid candidate or tied/low scores", async () => {
    const negative = await clientFor(vi.fn(async () => response({ "release-groups": [{ id: "x", title: "x", "first-release-date": "not-a-date" }] }))).lookupAlbum({ artist: "A", album: "B" });
    const ambiguous = await clientFor(vi.fn(async () => response({ "release-groups": [
      { id: "x", title: "x", "first-release-date": "2000", score: 89 },
      { id: "y", title: "y", "first-release-date": "2001", score: 89 },
    ] }))).lookupAlbum({ artist: "A", album: "B" });
    expect(negative.status).toBe("negative");
    expect(ambiguous.status).toBe("ambiguous");
  });

  it("retries rate limiting and rejects HTTP, schema, and excessive retry-after failures", async () => {
    const retryFetch = vi.fn()
      .mockResolvedValueOnce(response({}, 503))
      .mockResolvedValueOnce(response({ "release-groups": [] }));
    expect((await clientFor(retryFetch).lookupAlbum({ artist: "A", album: "B" })).status).toBe("negative");
    expect(retryFetch).toHaveBeenCalledTimes(2);

    await expect(clientFor(vi.fn(async () => response({}, 500))).lookupAlbum({ artist: "A", album: "B" })).rejects.toThrow("MusicBrainz request failed: 500");
    await expect(clientFor(vi.fn(async () => response({ "release-groups": "invalid" }))).lookupAlbum({ artist: "A", album: "B" })).rejects.toThrow("Invalid MusicBrainz response");
    await expect(clientFor(vi.fn(async () => response({}, 429, { "Retry-After": "9" })), 1).lookupAlbum({ artist: "A", album: "B" })).rejects.toThrow("exceeds maximum wait");
  });

  it("looks up the earliest official label by release-group id and filters no-label entries", async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      void input;
      return response({ releases: [
      { id: "later", date: "2002", status: "Official", "label-info": [{ label: { name: "Later" } }] },
      { id: "early", date: "1999", status: "Official", "label-info": [{ label: { name: "[no label]" } }, { label: { name: "Early" } }] },
      ] });
    });
    const result = await clientFor(fetchFn).lookupAlbumLabel({ artist: "A", album: "B", releaseGroupId: "rgid" });
    expect(result).toMatchObject({ status: "matched", label: "Early" });
    expect(String(fetchFn.mock.calls[0]?.[0])).toContain("rgid%3Argid");
  });

  it("returns ambiguous for low confidence and negative when labels are absent", async () => {
    expect((await clientFor(vi.fn(async () => response({ releases: [{ id: "x", score: 89, "label-info": [{ label: { name: "X" } }] }] }))).lookupAlbumLabel({ artist: "A", album: "B" })).status).toBe("ambiguous");
    expect((await clientFor(vi.fn(async () => response({ releases: [{ id: "x", score: 99, "label-info": [{ label: { name: "[no label]" } }] }] }))).lookupAlbumLabel({ artist: "A", album: "B" })).status).toBe("negative");
  });

  it("matches earliest high-confidence label by artist and album, flags disagreement as ambiguous, and retries 503/429", async () => {
    const matchedByQuery = await clientFor(vi.fn(async () => response({
      releases: [
        { id: "late", score: 100, date: "2005", "label-info": [{ label: { name: "Reissue" } }] },
        { id: "early-1", score: 100, date: "1998", "label-info": [{ label: { name: "Blue Note" } }] },
        { id: "early-2", score: 100, date: "1998", "label-info": [{ label: { name: "blue note" } }] },
      ],
    }))).lookupAlbumLabel({ artist: "A", album: "B" });
    expect(matchedByQuery).toMatchObject({ status: "matched", label: "Blue Note", confidence: 1 });

    const conflicting = await clientFor(vi.fn(async () => response({
      releases: [
        { id: "a", score: 100, date: "1998", "label-info": [{ label: { name: "Blue Note" } }] },
        { id: "b", score: 100, date: "1998", "label-info": [{ label: { name: "Impulse!" } }] },
      ],
    }))).lookupAlbumLabel({ artist: "A", album: "B" });
    expect(conflicting.status).toBe("ambiguous");

    const retryFetch = vi.fn()
      .mockResolvedValueOnce(response({}, 503))
      .mockResolvedValueOnce(response({ releases: [] }));
    expect((await clientFor(retryFetch).lookupAlbumLabel({ artist: "A", album: "B" })).status).toBe("negative");
    expect(retryFetch).toHaveBeenCalledTimes(2);

    await expect(clientFor(vi.fn(async () => response({}, 500))).lookupAlbumLabel({ artist: "A", album: "B" })).rejects.toThrow("MusicBrainz request failed: 500");
    await expect(clientFor(vi.fn(async () => response({ releases: "bad" }))).lookupAlbumLabel({ artist: "A", album: "B" })).rejects.toThrow("Invalid MusicBrainz response");
    await expect(clientFor(vi.fn(async () => response({}, 429, { "Retry-After": "9" })), 1).lookupAlbumLabel({ artist: "A", album: "B" })).rejects.toThrow("exceeds maximum wait");
  });
});
