import { createSeededRandom } from "./random";

export const REDISCOVERY_ALGORITHM_VERSION = "v1" as const;
export type RediscoveryEntity = "album" | "track" | "artist";
export type RediscoveryItem = { id: string; playCount: number; lastPlayedAt: Date; isFavourite: boolean; trackCount?: number };
export type ScoredRediscoveryItem = { id: string; score: number; algorithmVersion: typeof REDISCOVERY_ALGORITHM_VERSION; reason: { lastPlayedAt: Date; playCount: number; isFavourite: boolean } };

export function scoreRediscovery(items: readonly RediscoveryItem[], options: { now: Date; seed: number; entity: RediscoveryEntity }): ScoredRediscoveryItem[] {
  const scored = items.flatMap((item) => {
    const daysSinceLast = (options.now.getTime() - item.lastPlayedAt.getTime()) / 86_400_000;
    if (item.playCount < 1 || daysSinceLast <= 90) return [];
    const affinityBase = options.entity === "album"
      ? Math.log1p(Math.max(20, 3 * Math.max(1, item.trackCount ?? 0)))
      : Math.log1p(50);
    const affinity = Math.min(Math.log1p(item.playCount) / affinityBase, 1);
    const variation = createSeededRandom(hashSeed(options.seed, item.id)).next();
    return [{ id: item.id, score: 0.5 * Math.min(daysSinceLast / 365, 1) + 0.25 * affinity + 0.15 * Number(item.isFavourite) + 0.1 * variation, algorithmVersion: REDISCOVERY_ALGORITHM_VERSION, reason: { lastPlayedAt: item.lastPlayedAt, playCount: item.playCount, isFavourite: item.isFavourite } }];
  });
  return scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}
function hashSeed(seed: number, id: string): number { let h = seed >>> 0; for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619) >>> 0; return h; }
