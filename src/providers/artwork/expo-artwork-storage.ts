import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import { MAX_IMAGE_BYTES, validImage, type ArtworkStorage } from "./artwork-cache";

const CACHE = new Directory(Paths.document, "revolve-artwork");
const MAX_ENTRIES = 80;
const EXTENSIONS = ["jpg", "png", "gif", "webp"];

export function createExpoArtworkStorage(): ArtworkStorage {
  return {
    async get(key) {
      const name = await digestStringAsync(CryptoDigestAlgorithm.SHA256, key);
      for (const extension of EXTENSIONS) {
        const file = new File(CACHE, `${name}.${extension}`);
        if (!file.exists) continue;
        const mime = extension === "jpg" ? "image/jpeg" : `image/${extension}`;
        if (file.size <= MAX_IMAGE_BYTES && validImage(file.bytesSync(), mime)) return { uri: file.uri, mime };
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
      const files = CACHE.list().filter((entry): entry is File => entry instanceof File && entry.uri !== file.uri);
      files.sort((a, b) => (a.modificationTime ?? 0) - (b.modificationTime ?? 0));
      for (const old of files.slice(0, Math.max(0, files.length - MAX_ENTRIES + 1))) old.delete();
      if (file.exists) file.delete();
      file.create({ overwrite: true });
      file.write(value.bytes);
      return file.uri;
    },
  };
}
