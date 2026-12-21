import { createArtworkCache, expoArtworkTransport } from "../providers/artwork/artwork-cache";
import { createExpoArtworkStorage } from "../providers/artwork/expo-artwork-storage";

export type ArtworkDownloadProgress = { completed: number; total: number; cached: number; failed: number };
export type ArtworkBatchSummary = ArtworkDownloadProgress & { aborted: boolean };
export type MobileArtworkResolver = (path: string, signal?: AbortSignal) => Promise<string | null>;

export function collectAlbumArtworkPaths(
  listAlbums: (offset: number, limit: number) => { items: readonly { artworkUri: string | null }[]; limit: number },
): string[] {
  const paths: string[] = [];
  let offset = 0;
  while (true) {
    const page = listAlbums(offset, 100);
    paths.push(...page.items.map(album => album.artworkUri).filter((path): path is string => !!path));
    offset += page.items.length;
    if (page.items.length === 0 || page.items.length < page.limit) return paths;
  }
}

export async function downloadArtworkBatch(
  artwork: { get: MobileArtworkResolver },
  paths: readonly (string | null | undefined)[],
  options: { signal?: AbortSignal; onProgress?: (progress: ArtworkDownloadProgress) => void } = {},
): Promise<ArtworkBatchSummary> {
  const unique = [...new Set(paths.filter((path): path is string => typeof path === "string" && path.length > 0))];
  const progress: ArtworkDownloadProgress = { completed: 0, total: unique.length, cached: 0, failed: 0 };
  options.onProgress?.({ ...progress });
  for (const path of unique) {
    if (options.signal?.aborted) break;
    try {
      if (await artwork.get(path, options.signal)) progress.cached += 1;
      else progress.failed += 1;
    } catch {
      progress.failed += 1;
    }
    progress.completed += 1;
    options.onProgress?.({ ...progress });
  }
  return { ...progress, aborted: options.signal?.aborted ?? false };
}

export async function downloadLibraryArtwork(
  paths: readonly (string | null | undefined)[],
  resolve: (path: string) => Promise<string | null>,
  options: { concurrency?: number; signal?: AbortSignal; onProgress?: (progress: ArtworkDownloadProgress) => void } = {},
): Promise<ArtworkDownloadProgress> {
  const unique = [...new Set(paths.filter((path): path is string => typeof path === "string" && path.length > 0))];
  const progress: ArtworkDownloadProgress = { completed: 0, total: unique.length, cached: 0, failed: 0 };
  if (progress.total === 0) return progress;
  const concurrency = Math.max(1, Math.floor(options.concurrency ?? 4));
  options.onProgress?.({ ...progress });
  let next = 0;
  const worker = async () => {
    while (!options.signal?.aborted) {
      const index = next++;
      if (index >= unique.length) return;
      try {
        if (await resolve(unique[index]!)) progress.cached += 1;
        else progress.failed += 1;
      } catch {
        progress.failed += 1;
      }
      progress.completed += 1;
      options.onProgress?.({ ...progress });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, unique.length) }, worker));
  return progress;
}

export function createMobileArtwork(downloadsEnabled: boolean, speakerHost?: string | null) {
  return createArtworkCache({
    storage: createExpoArtworkStorage(),
    transport: expoArtworkTransport,
    host: speakerHost ?? null,
    enabled: () => downloadsEnabled && !!speakerHost,
  }).get;
}
