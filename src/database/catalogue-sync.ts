import type { CatalogueSnapshot, PublishDependencies } from "./catalogue-publisher";
import { publishCatalogue } from "./catalogue-publisher";
import type { SqlDatabase } from "./driver";

export interface CataloguePage {
  consistencyToken: string;
  counts: { artists: number; genres: number; albums: number; tracks: number };
  snapshot: CatalogueSnapshot;
  nextCursor: string | null;
}

export interface CatalogueSource {
  fetchPage(cursor: string | null, signal?: AbortSignal): Promise<CataloguePage>;
}

const syncing = new WeakSet<SqlDatabase>();
const PAGE_BUDGET = 10_000;

export async function syncCatalogue(
  db: SqlDatabase,
  source: CatalogueSource,
  providerId: string,
  revision: string,
  deps: PublishDependencies,
  signal?: AbortSignal,
): Promise<void> {
  if (syncing.has(db)) throw new Error("Catalogue sync already in progress");
  syncing.add(db);
  try {
    const snapshot = { artists: [] as CatalogueSnapshot["artists"][number][], genres: [] as CatalogueSnapshot["genres"][number][], albums: [] as CatalogueSnapshot["albums"][number][], tracks: [] as CatalogueSnapshot["tracks"][number][] };
    const cursorSeen = new Set<string>();
    let cursor: string | null = null;
    let counts: CataloguePage["counts"] | undefined;
    let token: string | undefined;
    let pages = 0;
    const keys = new Set<string>();
    do {
      if (++pages > PAGE_BUDGET) throw new Error(`Catalogue exceeded page budget (${PAGE_BUDGET})`);
      if (signal?.aborted) throw new DOMException("Catalogue sync cancelled", "AbortError");
      const page = await source.fetchPage(cursor, signal);
      if (!token) token = page.consistencyToken;
      if (!token || page.consistencyToken !== token || (counts && (counts.artists !== page.counts.artists || counts.genres !== page.counts.genres || counts.albums !== page.counts.albums || counts.tracks !== page.counts.tracks))) throw new Error("Catalogue changed during pagination");
      for (const [kind, items] of Object.entries(page.snapshot)) for (const item of items) {
        const key = item.sourceKey;
        if (!key.trim() || keys.has(key)) throw new Error("Catalogue contains an empty or duplicate source key");
        keys.add(key);
        const expected = page.counts[kind as keyof CataloguePage["counts"]];
        const total = snapshot[kind as keyof typeof snapshot].length + items.length;
        if (total > expected) throw new Error(`Catalogue ${kind} count exceeded`);
      }
      for (const count of Object.values(page.counts)) if (!Number.isSafeInteger(count) || count < 0) throw new Error("Invalid catalogue count");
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
    syncing.delete(db);
  }
}
