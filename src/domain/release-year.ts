function yearLimit(maxYear?: number): number {
  return maxYear ?? new Date().getUTCFullYear() + 1;
}

export function parseReleaseYearFromDate(dateText?: string, maxYear?: number): number | undefined {
  const match = dateText?.match(/^(\d{4})(?:$|-\d{2}(?:-\d{2})?)$/);
  if (!match) return undefined;
  const year = Number(match[1]);
  return year >= 1900 && year <= yearLimit(maxYear) ? year : undefined;
}

function isDiscFolder(segment: string): boolean {
  return /^(?:cd|disc|disk)\s*\d+$/i.test(segment.trim());
}

function yearFromFolder(folder: string, maxYear?: number): number | undefined {
  const validYear = (text: string) => {
    const year = Number(text);
    return year >= 1900 && year <= yearLimit(maxYear);
  };
  const parenthesized = [...folder.matchAll(/\((\d{4})\)/g)].map(match => match[1]).filter((text): text is string => text !== undefined);
  const year = parenthesized.find(validYear);
  if (year) return Number(year);
  const bracketed = [...folder.matchAll(/\[(\d{4})\]/g)].map(match => match[1]).find((text): text is string => text !== undefined && validYear(text));
  return bracketed ? Number(bracketed) : undefined;
}

export function extractReleaseYearFromMediaPath(uriOrArtPath?: string, maxYear?: number): number | undefined {
  if (!uriOrArtPath) return undefined;
  let path = uriOrArtPath;
  if (/\/getaa(?:\?|$)/i.test(path)) {
    try {
      const encoded = new URL(path, "http://sonos.invalid").searchParams.get("u");
      if (encoded) {
        path = encoded;
        for (let i = 0; i < 2; i++) {
          try {
            const decoded = decodeURIComponent(path);
            if (decoded === path) break;
            path = decoded;
          } catch {
            break;
          }
        }
      }
    } catch {
      return undefined;
    }
  }
  const segments = path.split(/[\\/]/).filter(Boolean);
  if (segments.length < 2) return undefined;
  const parent = segments.at(-2) ?? "";
  const candidates = isDiscFolder(parent) ? [segments.at(-3) ?? "", parent] : [parent];
  for (const folder of candidates) {
    const year = yearFromFolder(folder, maxYear);
    if (year !== undefined) return year;
  }
  return undefined;
}
