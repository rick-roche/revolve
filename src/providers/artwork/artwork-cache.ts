import { isValidSpeakerIPv4 } from "../../domain/local-host";

const NORMALIZE_ORIGIN = "http://sonos.local:1400";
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
  host?: string | null;
  maxBytes?: number;
  maxConcurrency?: number;
  enabled: () => boolean;
}

export function normalizeArtworkPath(path: string | undefined): string | null {
  if (!path || path.length > 1024 || path.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(path)) return null;
  try {
    const speakerUrl = /^http:\/\/(?:\d{1,3}\.){3}\d{1,3}:1400(?:\/|$)/.test(path);
    if (!path.startsWith("/") && !speakerUrl) return null;
    const rawPath = speakerUrl ? path.slice(path.indexOf("/", "http://".length) < 0 ? path.length : path.indexOf("/", "http://".length)) : path;
    if (/(^|\/)\.\.?($|\/|\?)/.test(rawPath) || /%2e/i.test(rawPath)) return null;
    const parsed = new URL(path, NORMALIZE_ORIGIN);
    if (speakerUrl && (parsed.protocol !== "http:" || parsed.port !== "1400" || !isValidSpeakerIPv4(parsed.hostname))) return null;
    return speakerUrl || parsed.origin === NORMALIZE_ORIGIN ? `${parsed.pathname}${parsed.search}` : null;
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
  const endpoint = options.host === undefined
    ? NORMALIZE_ORIGIN
    : options.host && isValidSpeakerIPv4(options.host)
      ? `http://${options.host}:1400`
      : null;
  const inFlight = new Map<string, Promise<string | null>>();
  const resolved = new Map<string, string>();
  const maxConcurrency = Math.max(1, Math.floor(options.maxConcurrency ?? 4));
  let active = 0;
  const waiting: { start: () => void; signal: AbortSignal; cancel: () => void }[] = [];
  const limitedTransport: ArtworkTransport = async (url, signal) => {
    if (active >= maxConcurrency) {
      await new Promise<void>((resolve, reject) => {
        const waiter = {
          signal,
          start: () => { signal.removeEventListener("abort", abort); resolve(); },
          cancel: () => { const index = waiting.indexOf(waiter); if (index >= 0) waiting.splice(index, 1); reject(new Error("Artwork request aborted")); },
        };
        const abort = () => waiter.cancel();
        waiting.push(waiter);
        signal.addEventListener("abort", abort, { once: true });
      });
    }
    if (signal.aborted) throw new Error("Artwork request aborted");
    active++;
    try { return await options.transport(url, signal); }
    finally {
      active--;
      waiting.shift()?.start();
    }
  };
  return {
    async get(input, signal) {
      const path = normalizeArtworkPath(input);
      if (!path) return null;
      const memoryCached = resolved.get(path);
      if (memoryCached) return memoryCached;
      const cached = await options.storage.get(path).catch(() => null);
      if (cached) { resolved.set(path, cached.uri); return cached.uri; }
      if (signal?.aborted || !options.enabled() || !endpoint) return null;
      let request = inFlight.get(path);
      if (!request) {
        request = (async () => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        try {
        const response = await limitedTransport(`${endpoint}${path}`, controller.signal);
        if (response.status !== 200 || Number(response.headers.get("content-length")) > maxBytes) {
          controller.abort();
          return null;
        }
        const mime = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
        const bytes = await readBounded(response, maxBytes);
        if (controller.signal.aborted || !validImage(bytes, mime)) return null;
        const uri = await options.storage.put(path, { bytes, mime });
        resolved.set(path, uri);
        return uri;
        } catch { return null; }
        finally {
        clearTimeout(timeout);
        inFlight.delete(path);
        }
        })();
        inFlight.set(path, request);
      }
      if (!signal) return request;
      return new Promise(resolve => {
        if (signal.aborted) {
          resolve(null);
          return;
        }
        const onAbort = () => resolve(null);
        signal.addEventListener("abort", onAbort, { once: true });
        request.then(value => {
          signal.removeEventListener("abort", onAbort);
          resolve(signal.aborted ? null : value);
        });
      });
    },
  };
}
