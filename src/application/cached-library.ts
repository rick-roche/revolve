import type { PublishDependencies } from "../database/catalogue-publisher";
import { syncCatalogue, type CatalogueSource } from "../database/catalogue-sync";
import type { SqlDatabase } from "../database/driver";
import { createLibraryQueries } from "../database/library-queries";
import { migrate } from "../database/migrations";

/** One local database per library. Opening it never contacts a provider. */
export function createCachedLibrary(db: SqlDatabase, providerId: string, deps: PublishDependencies) {
  migrate(db);
  const queries = createLibraryQueries(db);
  return {
    queries,
    getRevision(): string | null {
      const row = db.prepare("SELECT revision FROM catalogue_revisions WHERE provider_id = ? AND status = 'published'").get(providerId);
      if (!row) return null;
      if (typeof row.revision !== "string") throw new Error("Invalid local catalogue revision.");
      return row.revision;
    },
    async refresh(source: CatalogueSource, signal?: AbortSignal): Promise<string> {
      const revision = deps.idGenerator();
      await syncCatalogue(db, source, providerId, revision, deps, signal);
      return revision;
    },
  };
}
