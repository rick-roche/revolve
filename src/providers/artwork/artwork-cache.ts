const ENDPOINT = "http://192.168.1.193:1400";
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

export interface ArtworkStorage {
  get(key: string): Promise<{ uri: string; mime: string } | null>;
  put(key: string, value: { bytes: Uint8Array; mime: string }): Promise<string>;
}
export interface ArtworkResponse {
  status: number;
  headers: { get(name: string): string | null };
  body: ReadableStream<Uint8Array> | null;
}
export type ArtworkTransport = (url: string, signal: AbortSignal) => Promise<ArtworkResponse>;
export interface ArtworkCacheOptions {
  storage: ArtworkStorage;
  transport: ArtworkTransport;
  maxBytes?: number;
  enabled: () => boolean;
}

export function normalizeArtworkPath(path: string | undefined): string | null {
  if (!path || path.length > 1024 || !path.startsWith("/") || path.startsWith("//") || path.includes("\\") ||
    /[\u0000-\u001f]/.test(path) || /(^|\/)\.\.?($|\/)/.test(path)) return null;
  try {
    const parsed = new URL(path, ENDPOINT);
    return parsed.origin === ENDPOINT ? `${parsed.pathname}${parsed.search}` : null;
  } catch { return null; }
}

export function validImage(bytes: Uint8Array, mime: string): boolean {
  return (mime === "image/jpeg" && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) ||
    (mime === "image/png" && [137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte)) ||
    (mime === "image/gif" && ["GIF87a", "GIF89a"].includes(String.fromCharCode(...bytes.subarray(0, 6)))) ||
    (mime === "image/webp" && String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP");
}

async function readBounded(response: ArtworkResponse, maxBytes: number): Promise<Uint8Array> {
  if (!response.body) throw new Error("Missing artwork response body");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) { await reader.cancel(); throw new Error("Artwork exceeds size limit"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  return result;
}

export const expoArtworkTransport: ArtworkTransport = async (url, signal) => {
  const { fetch } = await import("expo/fetch");
  return fetch(url, { method: "GET", redirect: "error", signal });
};

export function createArtworkCache(options: ArtworkCacheOptions): {
  get(path?: string, signal?: AbortSignal): Promise<string | null>;
} {
  const maxBytes = options.maxBytes ?? MAX_IMAGE_BYTES;
  return {
    async get(input, signal) {
      const path = normalizeArtworkPath(input);
      if (!path) return null;
      const cached = await options.storage.get(path).catch(() => null);
      if (cached) return cached.uri;
      if (signal?.aborted || !options.enabled()) return null;
      const controller = new AbortController();
      const abort = () => controller.abort();
      signal?.addEventListener("abort", abort);
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const response = await options.transport(`${ENDPOINT}${path}`, controller.signal);
        if (response.status !== 200 || Number(response.headers.get("content-length")) > maxBytes) {
          controller.abort();
          return null;
        }
        const mime = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
        const bytes = await readBounded(response, maxBytes);
        if (controller.signal.aborted || !validImage(bytes, mime)) return null;
        return await options.storage.put(path, { bytes, mime });
      } catch { return null; }
      finally {
        clearTimeout(timeout);
        signal?.removeEventListener("abort", abort);
      }
    },
  };
}
