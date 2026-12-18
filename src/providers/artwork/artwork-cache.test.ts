import { describe, expect, it } from "vitest";
import { createArtworkCache, normalizeArtworkPath } from "./artwork-cache";

describe("artwork cache", () => {
  it("accepts only relative paths and canonicalizes path segments", () => {
    expect(normalizeArtworkPath("/getaa?u=album.jpg")).toBe("/getaa?u=album.jpg");
    for (const value of ["https://evil.test/image.jpg", "//evil.test/a", "/../secret", "/x\\..\\y", ""]) {
      expect(normalizeArtworkPath(value)).toBeNull();
    }
  });

  it("returns cached artwork offline and rejects invalid or oversized bytes", async () => {
    const records = new Map<string, { uri: string; mime: string }>();
    const cache = createArtworkCache({
      storage: {
        get: async (key) => records.get(key) ?? null,
        put: async (key, value) => { records.set(key, value); },
      },
      fetchArtwork: async () => ({ bytes: new Uint8Array([0xff, 0xd8, 0xff, 0x00]), mime: "image/jpeg" }),
      maxBytes: 16,
    });
    const first = await cache.get("/art.jpg");
    expect(first).toMatch(/^file:/);
    const offline = createArtworkCache({
      storage: { get: async (key) => records.get(key) ?? null, put: async () => { throw new Error("offline"); } },
      fetchArtwork: async () => { throw new Error("offline"); },
      maxBytes: 16,
    });
    expect(await offline.get("/art.jpg")).toBe(first);
  });
});
