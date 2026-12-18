export interface ArtworkStorage {
  get(key: string): Promise<{ uri: string; mime: string } | null>;
  put(key: string, value: { uri: string; mime: string }): Promise<void>;
}

export interface ArtworkCacheOptions {
  storage: ArtworkStorage;
  fetchArtwork: (path: string) => Promise<{ bytes: Uint8Array; mime: string }>;
  maxBytes: number;
}

export function normalizeArtworkPath(path: string | undefined): string | null {
  if (!path || !path.startsWith("/") || path.startsWith("//") || path.includes("\\") ||
      /[\u0000-\u001f]/.test(path) || /(^|\/)\.\.?($|\/)/.test(path)) return null;
  try {
    const parsed = new URL(path, "http://192.168.1.193:1400");
    if (parsed.origin !== "http://192.168.1.193:1400") return null;
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return null;
  }
}

function validImage(bytes: Uint8Array, mime: string): boolean {
  return (mime === "image/jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) ||
    (mime === "image/png" && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) ||
    (mime === "image/gif" && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) ||
    (mime === "image/webp" && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46);
}

export function createArtworkCache(options: ArtworkCacheOptions): { get(path?: string): Promise<string | null> } {
  return {
    async get(input) {
      const path = normalizeArtworkPath(input);
      if (!path) return null;
      const cached = await options.storage.get(path).catch(() => null);
      if (cached) return cached.uri;
      try {
        const result = await options.fetchArtwork(path);
        if (result.bytes.byteLength > options.maxBytes || !validImage(result.bytes, result.mime)) return null;
        const uri = `file:///artwork/${encodeURIComponent(path)}.${result.mime.slice(6)}`;
        await options.storage.put(path, { uri, mime: result.mime });
        return uri;
      } catch {
        return null;
      }
    },
  };
}
