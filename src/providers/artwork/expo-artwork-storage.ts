import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import { MAX_IMAGE_BYTES, validImage, type ArtworkStorage } from "./artwork-cache";

const CACHE = new Directory(Paths.document, "revolve-artwork");
const MAX_ENTRIES = 600;
const EXTENSIONS = ["jpg", "png", "gif", "webp"];

export function createExpoArtworkStorage(): ArtworkStorage {
  const resolved = new Map<string, { uri: string; mime: string }>();
  let entryCount: number | undefined;
  return {
    async get(key) {
      const cached = resolved.get(key);
      if (cached) {
        const file = new File(CACHE, cached.uri.slice(cached.uri.lastIndexOf("/") + 1));
        if (file.exists && file.size > 0 && file.size <= MAX_IMAGE_BYTES) return cached;
        resolved.delete(key);
      }
      const name = await digestStringAsync(CryptoDigestAlgorithm.SHA256, key);
      for (const extension of EXTENSIONS) {
        const file = new File(CACHE, `${name}.${extension}`);
        if (!file.exists) continue;
        const mime = extension === "jpg" ? "image/jpeg" : `image/${extension}`;
        if (file.size > 0 && file.size <= MAX_IMAGE_BYTES) {
          const value = { uri: file.uri, mime };
          resolved.set(key, value);
          return value;
        }
        file.delete();
      }
      return null;
    },
    async put(key, value) {
      if (value.bytes.byteLength > MAX_IMAGE_BYTES || !validImage(value.bytes, value.mime)) throw new Error("Invalid artwork");
      const name = await digestStringAsync(CryptoDigestAlgorithm.SHA256, key);
      CACHE.create({ intermediates: true, idempotent: true });
      const extension = value.mime === "image/jpeg" ? "jpg" : value.mime.slice(6);
      const file = new File(CACHE, `${name}.${extension}`);
      if (entryCount === undefined) entryCount = CACHE.list().filter(entry => entry instanceof File).length;
      if (!file.exists) entryCount++;
      if (entryCount > MAX_ENTRIES) {
        const files = CACHE.list().filter((entry): entry is File => entry instanceof File && entry.uri !== file.uri);
        files.sort((a, b) => (a.modificationTime ?? 0) - (b.modificationTime ?? 0) || a.uri.localeCompare(b.uri));
        const evicted = files.slice(0, Math.max(0, files.length - MAX_ENTRIES + 1));
        for (const old of evicted) {
          old.delete();
          for (const [cachedKey, value] of resolved) if (value.uri === old.uri) resolved.delete(cachedKey);
        }
        entryCount -= evicted.length;
      }
      if (file.exists) file.delete();
      file.create({ overwrite: true });
      file.write(value.bytes);
      resolved.set(key, { uri: file.uri, mime: value.mime });
      return file.uri;
    },
  };
}
