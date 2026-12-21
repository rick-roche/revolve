import { downloadLibraryArtwork } from "../../src/application/mobile-artwork";

jest.mock("expo-crypto", () => ({ CryptoDigestAlgorithm: { SHA256: "SHA256" }, digestStringAsync: jest.fn() }));
jest.mock("expo-file-system", () => ({ Directory: jest.fn(), File: jest.fn(), Paths: { document: {} } }));
jest.mock("expo/fetch", () => ({ fetch: jest.fn() }));
jest.mock("../../src/providers/sonos/upnp-read-probe", () => ({ isValidSpeakerIPv4: () => true }));

describe("downloadLibraryArtwork", () => {
  it("deduplicates paths, bounds concurrency, and reports progress", async () => {
    let active = 0;
    let maximum = 0;
    const progress: number[] = [];
    const resolve = jest.fn(async (path: string) => {
      active += 1;
      maximum = Math.max(maximum, active);
      await Promise.resolve();
      active -= 1;
      return `file://${path}`;
    });
    const result = await downloadLibraryArtwork(["a", "b", "a", "", null, "c"], resolve, {
      concurrency: 2, onProgress: value => progress.push(value.completed),
    });
    expect(resolve).toHaveBeenCalledTimes(3);
    expect(maximum).toBeLessThanOrEqual(2);
    expect(result).toEqual({ completed: 3, total: 3, cached: 3, failed: 0 });
    expect(progress).toEqual([0, 1, 2, 3]);
  });

  it("counts failures and continues through remaining artwork", async () => {
    const result = await downloadLibraryArtwork(["bad", "empty", "good"], async path => {
      if (path === "bad") throw new Error("offline");
      return path === "good" ? "file://good" : null;
    });
    expect(result).toEqual({ completed: 3, total: 3, cached: 1, failed: 2 });
  });

  it("stops scheduling items after abort", async () => {
    const controller = new AbortController();
    let started = 0;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const pending = downloadLibraryArtwork(["a", "b", "c"], async () => {
      started += 1;
      await gate;
      return "file://cached";
    }, { concurrency: 1, signal: controller.signal });
    await Promise.resolve();
    controller.abort();
    release();
    expect(await pending).toEqual({ completed: 1, total: 3, cached: 1, failed: 0 });
    expect(started).toBe(1);
  });
});
