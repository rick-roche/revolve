import { beforeEach, describe, expect, it, vi } from "vitest";
import { createExpoArtworkStorage } from "./expo-artwork-storage";

const fileSystem = vi.hoisted(() => {
  const directories = new Map<string, Map<string, MockFile>>();
  class MockDirectory {
    readonly uri: string;
    readonly entries: Map<string, MockFile>;
    constructor(readonly root: string, readonly name: string) {
      this.uri = `${root}/${name}`;
      const existing = directories.get(this.uri) ?? new Map<string, MockFile>();
      directories.set(this.uri, existing);
      this.entries = existing;
    }
    create() {}
    list() { return [...this.entries.values()]; }
  }
  class MockFile {
    readonly uri: string;
    exists = false;
    size = 0;
    modificationTime = 1;
    data = new Uint8Array();
    constructor(readonly directory: MockDirectory, readonly name: string) {
      this.uri = `${directory.uri}/${name}`;
      const existing = directory.entries.get(name);
      if (existing) return existing;
    }
    bytesSync() { return this.data; }
    delete() { this.directory.entries.delete(this.name); this.exists = false; }
    create() { this.exists = true; this.directory.entries.set(this.name, this); }
    write(bytes: Uint8Array) { this.data = new Uint8Array(bytes); this.size = bytes.byteLength; }
  }
  return { Directory: MockDirectory, File: MockFile, Paths: { cache: "cache-root", document: "document-root" }, directories };
});

vi.mock("expo-file-system", () => fileSystem);
vi.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: { SHA256: "SHA256" },
  digestStringAsync: async (_algorithm: string, _value: string) => "hashed",
}));

describe("Expo artwork storage", () => {
  beforeEach(() => {
    for (const entries of fileSystem.directories.values()) entries.clear();
  });

  it("persists hashed artwork in the document directory and can read and delete it", async () => {
    const storage = createExpoArtworkStorage();
    const bytes = Uint8Array.from([255, 216, 255, 0]);
    const uri = await storage.put("/album", { bytes, mime: "image/jpeg" });

    expect(uri).toBe("document-root/revolve-artwork/hashed.jpg");
    expect(await storage.get("/album")).toEqual({ uri, mime: "image/jpeg" });
    const directory = new fileSystem.Directory(fileSystem.Paths.document, "revolve-artwork");
    const stored = directory.list()[0];
    expect(stored?.name).toBe("hashed.jpg");
    stored?.delete();
    expect(await storage.get("/album")).toBeNull();
    expect(uri).not.toContain(fileSystem.Paths.cache);
  });
});
