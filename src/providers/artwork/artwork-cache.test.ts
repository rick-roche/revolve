import { describe, expect, it, vi } from "vitest";
import { createArtworkCache, normalizeArtworkPath } from "./artwork-cache";

describe("artwork cache", () => {
  it("accepts only relative paths and canonicalizes path segments", () => {
    expect(normalizeArtworkPath("/getaa?u=album.jpg")).toBe("/getaa?u=album.jpg");
    for (const value of ["https://evil.test/image.jpg", "//evil.test/a", "/../secret", "/x\\..\\y", ""]) {
      expect(normalizeArtworkPath(value)).toBeNull();
    }
  });

  it("normalizes safe speaker-origin artwork URLs and rejects unsafe origins", () => {
    expect(normalizeArtworkPath("http://192.168.1.50:1400/getaa?u=1")).toBe("/getaa?u=1");
    for (const value of ["http://unsafe.invalid/a", "http://192.168.1.50:1401/a", "https://192.168.1.50:1400/a", "http://192.168.1.50:1400/../secret"]) {
      expect(normalizeArtworkPath(value)).toBeNull();
    }
  });

  it("returns cached artwork offline and rejects invalid or oversized bytes", async () => {
    const records = new Map<string, { uri: string; mime: string }>();
    const transport = async () => ({ status: 200, headers: { get: () => "image/jpeg" },
      body: new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array([0xff, 0xd8, 0xff, 0x00])); controller.close(); } }) });
    const cache = createArtworkCache({
      storage: {
        get: async (key) => records.get(key) ?? null,
        put: async (key, value) => { const uri = "file:///test/art.jpg"; records.set(key, { uri, mime: value.mime }); return uri; },
      },
      transport,
      enabled: () => true,
      maxBytes: 16,
    });
    const first = await cache.get("/art.jpg");
    expect(first).toMatch(/^file:/);
    const offline = createArtworkCache({
      storage: { get: async (key) => records.get(key) ?? null, put: async () => { throw new Error("offline"); } },
      transport: async () => { throw new Error("offline"); },
      enabled: () => false,
      maxBytes: 16,
    });
    expect(await offline.get("/art.jpg")).toBe(first);
    expect(await offline.get("/missing.jpg")).toBeNull();
  });

  it("does not store a RIFF file that lacks the WebP signature", async () => {
    const cache = createArtworkCache({
      storage: { get: async () => null, put: async () => "file:///test/wrong.webp" },
      enabled: () => true,
      transport: async () => new Response(Uint8Array.from([82, 73, 70, 70, 4, 0, 0, 0, 87, 65, 86, 69]), {
        headers: { "content-type": "image/webp" },
      }),
    });
    expect(await cache.get("/wrong.webp")).toBeNull();
  });

  it("rejects oversized streamed bodies without a content-length header", async () => {
    const cache = createArtworkCache({
      storage: { get: async () => null, put: async () => "file:///test/large.jpg" },
      enabled: () => true,
      maxBytes: 3,
      transport: async () => new Response(Uint8Array.from([255, 216, 255, 0]), {
        headers: { "content-type": "image/jpeg" },
      }),
    });
    expect(await cache.get("/large.jpg")).toBeNull();
  });

  it("does not start a download cancelled during the cache lookup", async () => {
    const request = new AbortController();
    const downloads: string[] = [];
    const cache = createArtworkCache({
      storage: {
        get: async () => { request.abort(); return null; },
        put: async () => "file:///test/cancelled.jpg",
      },
      enabled: () => true,
      transport: async (url) => {
        downloads.push(url);
        return new Response(Uint8Array.from([255, 216, 255, 0]), {
          headers: { "content-type": "image/jpeg" },
        });
      },
    });
    expect(await cache.get("/cancelled.jpg", request.signal)).toBeNull();
    expect(downloads).toEqual([]);
  });

  it("coalesces concurrent misses while keeping each caller's abort independent", async () => {
    let finish!: (response: Response) => void;
    const transport = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
    const storage = {
      get: async () => null,
      put: async () => "file:///test/shared.jpg",
    };
    const cache = createArtworkCache({ storage, transport, enabled: () => true });
    const cancelled = new AbortController();
    const first = cache.get("/shared.jpg", cancelled.signal);
    const second = cache.get("/shared.jpg");
    await Promise.resolve();
    await Promise.resolve();
    cancelled.abort();
    finish(new Response(Uint8Array.from([255, 216, 255]), { headers: { "content-type": "image/jpeg" } }));
    await expect(first).resolves.toBeNull();
    await expect(second).resolves.toBe("file:///test/shared.jpg");
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("limits concurrent artwork downloads and reuses resolved artwork without another storage lookup", async () => {
    let finishFirst!: (response: Response) => void;
    let finishSecond!: (response: Response) => void;
    let active = 0;
    let maxActive = 0;
    const storageGet = vi.fn(async () => null);
    const transport = vi.fn((url: string) => {
      active++;
      maxActive = Math.max(maxActive, active);
      return new Promise<Response>(resolve => {
        if (url.endsWith("/one.jpg")) finishFirst = resolve;
        else finishSecond = resolve;
      }).finally(() => { active--; });
    });
    const cache = createArtworkCache({
      storage: { get: storageGet, put: async key => `file:///test${key}` },
      transport,
      enabled: () => true,
      maxConcurrency: 1,
    });
    const first = cache.get("/one.jpg");
    const second = cache.get("/two.jpg");
    await Promise.resolve();
    await Promise.resolve();
    expect(transport).toHaveBeenCalledTimes(1);
    finishFirst(new Response(Uint8Array.from([255, 216, 255]), { headers: { "content-type": "image/jpeg" } }));
    await expect(first).resolves.toBe("file:///test/one.jpg");
    await Promise.resolve();
    finishSecond(new Response(Uint8Array.from([255, 216, 255]), { headers: { "content-type": "image/jpeg" } }));
    await expect(second).resolves.toBe("file:///test/two.jpg");
    await expect(cache.get("/one.jpg")).resolves.toBe("file:///test/one.jpg");
    expect(maxActive).toBe(1);
    expect(storageGet).toHaveBeenCalledTimes(2);
  });
});
