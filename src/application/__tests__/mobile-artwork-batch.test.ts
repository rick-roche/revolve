import { describe, expect, it, vi } from "vitest";
import { collectAlbumArtworkPaths, downloadArtworkBatch } from "../mobile-artwork";

vi.mock("expo-crypto", () => ({ CryptoDigestAlgorithm: { SHA256: "SHA256" }, digestStringAsync: vi.fn() }));
vi.mock("expo-file-system", () => ({ Directory: vi.fn(), File: vi.fn(), Paths: { document: {} } }));
vi.mock("expo/fetch", () => ({ fetch: vi.fn() }));
vi.mock("../../providers/sonos/upnp-read-probe", () => ({ isValidSpeakerIPv4: () => true }));

describe("downloadArtworkBatch", () => {
  it("deduplicates paths and filters empty values while reporting progress", async () => {
    const artwork = { get: vi.fn(async (path: string) => path === "failed" ? null : `cached:${path}`) };
    const progress: { completed: number; total: number; cached: number; failed: number }[] = [];
    const result = await downloadArtworkBatch(artwork, ["a", "", null, undefined, "a", "failed", "b"], {
      onProgress: value => progress.push(value),
    });
    expect(artwork.get.mock.calls.map(([path]) => path)).toEqual(["a", "failed", "b"]);
    expect(progress).toEqual([
      { completed: 0, total: 3, cached: 0, failed: 0 },
      { completed: 1, total: 3, cached: 1, failed: 0 },
      { completed: 2, total: 3, cached: 1, failed: 1 },
      { completed: 3, total: 3, cached: 2, failed: 1 },
    ]);
    expect(result).toEqual({ completed: 3, total: 3, cached: 2, failed: 1, aborted: false });
  });

  it("does not start when already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const get = vi.fn(async () => "cached");
    const result = await downloadArtworkBatch({ get }, ["a", "b"], { signal: controller.signal });
    expect(get).not.toHaveBeenCalled();
    expect(result).toEqual({ completed: 0, total: 2, cached: 0, failed: 0, aborted: true });
  });

  it("stops after the in-flight request when aborted mid-batch", async () => {
    const controller = new AbortController();
    const get = vi.fn(async (path: string) => {
      if (path === "a") controller.abort();
      return `cached:${path}`;
    });
    const result = await downloadArtworkBatch({ get }, ["a", "b"], { signal: controller.signal });
    expect(get.mock.calls.map(([path]) => path)).toEqual(["a"]);
    expect(result).toEqual({ completed: 1, total: 2, cached: 1, failed: 0, aborted: true });
  });

  it("counts thrown resolves as failures", async () => {
    const get = vi.fn(async (path: string) => {
      if (path === "throws") throw new Error("network failed");
      return `cached:${path}`;
    });
    const result = await downloadArtworkBatch({ get }, ["throws", "cached"]);
    expect(get).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ completed: 2, total: 2, cached: 1, failed: 1, aborted: false });
  });

  it("collects non-empty artwork paths across album pages", () => {
    const calls: number[] = [];
    const paths = collectAlbumArtworkPaths((offset, limit) => {
      calls.push(offset);
      return offset === 0
        ? { items: [{ artworkUri: "/a" }, ...Array.from({ length: 99 }, () => ({ artworkUri: null }))], limit }
        : { items: [{ artworkUri: "/b" }], limit };
    });
    expect(calls).toEqual([0, 100]);
    expect(paths).toEqual(["/a", "/b"]);
  });
});
