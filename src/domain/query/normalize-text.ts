import { caseFold } from "unicode-case-folding";

export function normalizeQueryText(value: string): string {
  return caseFold(value.normalize("NFKC")).normalize("NFKC");
}
