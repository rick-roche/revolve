const latinVariants: Record<string, string> = {
  "ø": "o", "Ø": "O", "ł": "l", "Ł": "L", "đ": "d", "Đ": "D",
  "ð": "d", "Ð": "D", "þ": "th", "Þ": "Th", "æ": "ae", "Æ": "AE",
  "œ": "oe", "Œ": "OE", "ß": "ss", "ı": "i",
};

export function normalizeCatalogueSearchText(value: string): string {
  return Array.from(value, character => latinVariants[character] ?? character)
    .join("")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("und")
    .replace(/[^\p{L}\p{N}]/gu, "");
}
