import type { SeededRandom } from "../../contracts/common";
import { createSeededRandom } from "../random";

/** FNV-1a over the complete stable ID's UTF-16 code units. */
export function hashQueryIdentity(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return hash >>> 0;
}
export type RediscoverInput = { daysSinceLast: number; plays: number; trackCount?: number; favourite: boolean; entity?: "album" | "artist" | "track" };
export function computeRediscoverScore(input: RediscoverInput, seed: number): number {
  const recency = Math.min(input.daysSinceLast / 365, 1);
  const denominator = input.entity === "album" ? Math.log1p(Math.max(20, 3 * (input.trackCount ?? 0))) : Math.log1p(50);
  const affinity = Math.min(Math.log1p(input.plays) / denominator, 1);
  return 0.5 * recency + 0.25 * affinity + 0.15 * Number(input.favourite) + 0.1 * createSeededRandom(seed).next();
}
export function seededShuffle<T>(items: readonly T[], rng: SeededRandom): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [result[i], result[j]] = [result[j]!, result[i]!]; }
  return result;
}
