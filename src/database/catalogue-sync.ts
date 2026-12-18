import type { CatalogueSnapshot, PublishDependencies } from "./catalogue-publisher";
import { publishCatalogue } from "./catalogue-publisher";
import type { SqlDatabase } from "./driver";

export interface CataloguePage {
  revision: string;
  counts: { artists: number; genres: number; albums: number; tracks: number };
  snapshot: CatalogueSnapshot;
  nextCursor: string | null;
}

export interface CatalogueSource {
  fetchPage(cursor: string | null, signal?: AbortSignal): Promise<CataloguePage>;
}

let syncing = false;

export async function syncCatalogue(
  db: SqlDatabase,
  source: CatalogueSource,
  providerId: string,
  revision: string,
  deps: PublishDependencies,
  signal?: AbortSignal,
): Promise<void> {
  if (syncing) throw new Error("Catalogue sync already in progress");
  syncing = true;
  try {
    const snapshot = { artists: [] as CatalogueSnapshot["artists"][number][], genres: [] as CatalogueSnapshot["genres"][number][], albums: [] as CatalogueSnapshot["albums"][number][], tracks: [] as CatalogueSnapshot["tracks"][number][] };
    const cursorSeen = new Set<string>();
    let cursor: string | null = null;
    let counts: CataloguePage["counts"] | undefined;
    do {
      if (signal?.aborted) throw new DOMException("Catalogue sync cancelled", "AbortError");
      const page = await source.fetchPage(cursor, signal);
      if (page.revision !== revision || (counts && JSON.stringify(counts) !== JSON.stringify(page.counts))) throw new Error("Catalogue changed during pagination");
      counts = page.counts;
      snapshot.artists.push(...page.snapshot.artists);
      snapshot.genres.push(...page.snapshot.genres);
      snapshot.albums.push(...page.snapshot.albums);
      snapshot.tracks.push(...page.snapshot.tracks);
      cursor = page.nextCursor;
      if (cursor !== null) {
        if (cursorSeen.has(cursor)) throw new Error("Catalogue cursor repeated");
        cursorSeen.add(cursor);
      }
    } while (cursor !== null);
    if (!counts || snapshot.artists.length !== counts.artists || snapshot.genres.length !== counts.genres ||
        snapshot.albums.length !== counts.albums || snapshot.tracks.length !== counts.tracks) {
      throw new Error("Catalogue counts do not match complete snapshot");
    }
    if (signal?.aborted) throw new DOMException("Catalogue sync cancelled", "AbortError");
    publishCatalogue(db, { providerId, revision, snapshot }, deps);
  } finally {
    syncing = false;
  }
}
