import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.doUnmock("../album-session");
  vi.doUnmock("../mobile-library");
  vi.doUnmock("../../database/expo-driver");
  vi.doUnmock("../../providers/simulator/fixtures");
  vi.doUnmock("../../application/cached-library");
  vi.doUnmock("expo-crypto");
  vi.doUnmock("expo/fetch");
  vi.doUnmock("expo-constants");
  vi.doUnmock("../../providers/secure-store/expo-secure-credential-store");
  vi.doUnmock("../../providers/simulator/catalogue-source");
  vi.doUnmock("../sonos-catalogue");
  vi.doUnmock("../portable-backup-crypto");
  vi.doUnmock("../sonos-discovery");
  vi.resetModules();
  vi.unstubAllGlobals();
});

describe("standalone demo boundaries", () => {
  it("rejects demo album sessions before generating fixture data", async () => {
    vi.stubGlobal("__DEV__", false);
    const generateCatalogue = vi.fn();
    vi.doMock("../../providers/simulator/fixtures", () => ({ generateCatalogue }));
    const { createDemoAlbumSession } = await import("../album-session");

    expect(() => createDemoAlbumSession()).toThrow(/only available in development/i);
    expect(generateCatalogue).not.toHaveBeenCalled();
  });

  it("rejects demo libraries before opening a database", async () => {
    vi.stubGlobal("__DEV__", false);
    const openDemoDatabase = vi.fn();
    const openAppDatabase = vi.fn();
    vi.doMock("../../database/expo-driver", () => ({ openDemoDatabase, openAppDatabase }));
    vi.doMock("expo-crypto", () => ({ randomUUID: vi.fn() }));
    vi.doMock("expo/fetch", () => ({ fetch: vi.fn() }));
    vi.doMock("expo-constants", () => ({ default: { expoConfig: { version: "0.1.0" } } }));
    vi.doMock("../../providers/secure-store/expo-secure-credential-store", () => ({
      secureCredentialStore: { get: vi.fn(), set: vi.fn(), remove: vi.fn() },
    }));
    vi.doMock("../../providers/simulator/catalogue-source", () => ({ createDemoCatalogueSource: vi.fn() }));
    vi.doMock("../sonos-catalogue", () => ({ createSonosCatalogueSource: vi.fn() }));
    vi.doMock("../portable-backup-crypto", () => ({ sha256: vi.fn() }));
    vi.doMock("../sonos-discovery", () => ({ discoverSonosHousehold: vi.fn() }));
    const { openMobileLibrary } = await import("../mobile-library");

    expect(() => openMobileLibrary("demo")).toThrow(/only available in development/i);
    expect(openDemoDatabase).not.toHaveBeenCalled();
    expect(openAppDatabase).not.toHaveBeenCalled();
  });

  it("rejects both demo factories when the development flag is missing", async () => {
    vi.stubGlobal("__DEV__", undefined);
    const generateCatalogue = vi.fn();
    const openDemoDatabase = vi.fn();
    const openAppDatabase = vi.fn();
    vi.doMock("../../providers/simulator/fixtures", () => ({ generateCatalogue }));
    vi.doMock("../../database/expo-driver", () => ({ openDemoDatabase, openAppDatabase }));
    vi.doMock("expo-crypto", () => ({ randomUUID: vi.fn() }));
    vi.doMock("expo/fetch", () => ({ fetch: vi.fn() }));
    vi.doMock("expo-constants", () => ({ default: { expoConfig: { version: "0.1.0" } } }));
    vi.doMock("../../providers/secure-store/expo-secure-credential-store", () => ({
      secureCredentialStore: { get: vi.fn(), set: vi.fn(), remove: vi.fn() },
    }));
    vi.doMock("../../providers/simulator/catalogue-source", () => ({ createDemoCatalogueSource: vi.fn() }));
    vi.doMock("../sonos-catalogue", () => ({ createSonosCatalogueSource: vi.fn() }));
    vi.doMock("../portable-backup-crypto", () => ({ sha256: vi.fn() }));
    vi.doMock("../sonos-discovery", () => ({ discoverSonosHousehold: vi.fn() }));
    const [{ createDemoAlbumSession }, { openMobileLibrary }] = await Promise.all([
      import("../album-session"),
      import("../mobile-library"),
    ]);

    expect(() => createDemoAlbumSession()).toThrow(/only available in development/i);
    expect(() => openMobileLibrary("demo")).toThrow(/only available in development/i);
    expect(generateCatalogue).not.toHaveBeenCalled();
    expect(openDemoDatabase).not.toHaveBeenCalled();
    expect(openAppDatabase).not.toHaveBeenCalled();
  });

  it("rejects both demo factories when the development flag is truthy but not true", async () => {
    vi.stubGlobal("__DEV__", "yes");
    const generateCatalogue = vi.fn();
    const openDemoDatabase = vi.fn();
    const openAppDatabase = vi.fn();
    vi.doMock("../../providers/simulator/fixtures", () => ({ generateCatalogue }));
    vi.doMock("../../database/expo-driver", () => ({ openDemoDatabase, openAppDatabase }));
    vi.doMock("expo-crypto", () => ({ randomUUID: vi.fn() }));
    vi.doMock("expo/fetch", () => ({ fetch: vi.fn() }));
    vi.doMock("expo-constants", () => ({ default: { expoConfig: { version: "0.1.0" } } }));
    vi.doMock("../../providers/secure-store/expo-secure-credential-store", () => ({
      secureCredentialStore: { get: vi.fn(), set: vi.fn(), remove: vi.fn() },
    }));
    vi.doMock("../../providers/simulator/catalogue-source", () => ({ createDemoCatalogueSource: vi.fn() }));
    vi.doMock("../sonos-catalogue", () => ({ createSonosCatalogueSource: vi.fn() }));
    vi.doMock("../portable-backup-crypto", () => ({ sha256: vi.fn() }));
    vi.doMock("../sonos-discovery", () => ({ discoverSonosHousehold: vi.fn() }));
    const [{ createDemoAlbumSession }, { openMobileLibrary }] = await Promise.all([
      import("../album-session"),
      import("../mobile-library"),
    ]);

    expect(() => createDemoAlbumSession()).toThrow(/only available in development/i);
    expect(() => openMobileLibrary("demo")).toThrow(/only available in development/i);
    expect(generateCatalogue).not.toHaveBeenCalled();
    expect(openDemoDatabase).not.toHaveBeenCalled();
    expect(openAppDatabase).not.toHaveBeenCalled();
  });

  it("creates an in-memory demo session in development", async () => {
    vi.stubGlobal("__DEV__", true);
    const { createDemoAlbumSession } = await import("../album-session");

    await expect(createDemoAlbumSession().listAlbums(null)).resolves.toMatchObject({
      albums: expect.arrayContaining([expect.objectContaining({ title: expect.any(String) })]),
    });
  });

  it("preserves standalone Sonos library opening without refreshing or network access", async () => {
    vi.stubGlobal("__DEV__", false);
    const db = { close: vi.fn(), prepare: vi.fn(() => ({ run: vi.fn(), get: vi.fn(() => undefined), all: vi.fn(() => []) })) };
    const openDemoDatabase = vi.fn();
    const openAppDatabase = vi.fn(() => db);
    const sentinel = vi.fn();
    const library = new Proxy({}, { get: () => sentinel });
    const createCachedLibrary = vi.fn(() => library);
    vi.doMock("../../database/expo-driver", () => ({ openDemoDatabase, openAppDatabase }));
    vi.doMock("../cached-library", () => ({ createCachedLibrary }));
    vi.doMock("expo-crypto", () => ({ randomUUID: vi.fn() }));
    vi.doMock("expo/fetch", () => ({ fetch: vi.fn() }));
    vi.doMock("expo-constants", () => ({ default: { expoConfig: { version: "0.1.0" } } }));
    vi.doMock("../../providers/secure-store/expo-secure-credential-store", () => ({
      secureCredentialStore: { get: vi.fn(), set: vi.fn(), remove: vi.fn() },
    }));
    vi.doMock("../../providers/simulator/catalogue-source", () => ({ createDemoCatalogueSource: vi.fn() }));
    vi.doMock("../sonos-catalogue", () => ({ createSonosCatalogueSource: vi.fn() }));
    vi.doMock("../portable-backup-crypto", () => ({ sha256: vi.fn() }));
    vi.doMock("../sonos-discovery", () => ({ discoverSonosHousehold: vi.fn() }));
    vi.doMock("../sonos-connection-store", () => ({
      readSonosConnection: () => ({ knownHosts: [], selectedHost: null }),
      writeSonosConnection: vi.fn(),
    }));
    const { openMobileLibrary } = await import("../mobile-library");

    const opened = openMobileLibrary("sonos");
    expect(openAppDatabase).toHaveBeenCalledOnce();
    expect(openDemoDatabase).not.toHaveBeenCalled();
    expect(createCachedLibrary).toHaveBeenCalledOnce();
    expect(opened.close).toBeTypeOf("function");
  });
});
