import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { createCachedLibrary } from "../cached-library";
import { NodeSqliteDatabase } from "../../database/node-driver";

const databases: NodeSqliteDatabase[] = [];
let nextId = 0;
const deps = {
  clock: { now: () => new Date("2026-01-01T00:00:00Z") },
  idGenerator: () => `test-id-${nextId++}`,
};
const sha256 = async (text: string) => createHash("sha256").update(text).digest("hex");
const fixture = (track = "Song") => JSON.stringify([
  { artist: "Artist", album: "Album", track, playedAt: "2025-01-01T00:00:00Z" },
]);
function library(withChecksum = true) {
  const db = new NodeSqliteDatabase(":memory:");
  databases.push(db);
  return createCachedLibrary(db, "provider", deps, withChecksum ? sha256 : undefined);
}

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});

describe("portable history import", () => {
  it("exposes local sync status and built-in queries without a published catalogue", () => {
    const app = library();
    expect(app.getLastFmSyncStatus()).toMatchObject({ status: null, totalObservations: 0, portableObservations: 0 });
    expect(app.listUnmatchedLastFmTracks()).toEqual([]);
    expect(app.listBuiltinQueries()).toEqual(expect.any(Array));
    expect(app.getRevision()).toBeNull();
    expect(app.getPendingEnrichmentCount()).toBe(0);
    expect(app.getListeningWindowStats("missing")).toEqual(expect.any(Object));
    expect(app.getAppearancePreference()).toBeDefined();
    expect(app.getIntegrationPreferences()).toBeDefined();
    expect(app.listPlaylists()).toEqual([]);
    expect(app.countPlaylists()).toBe(0);
  });

  it("requires a checksum provider and accepts empty input", async () => {
    await expect(library(false).importPortableHistory("json", fixture())).rejects.toThrow(
      "Portable history checksum provider is required.",
    );
    await expect(library().importPortableHistory("json", "[]")).resolves.toMatchObject({ imported: 0 });
  });

  it("recognizes an exact legacy import and remains idempotent", async () => {
    const app = library();
    await expect(app.importPortableHistory("json", fixture())).resolves.toMatchObject({ imported: 1 });
    expect(app.getLastFmSyncStatus().portableObservations).toBe(1);
    // A different encoding of the same entries exercises legacy batch matching.
    const csv = "artist,album,track,playedAt\nArtist,Album,Song,2025-01-01T00:00:00Z";
    await expect(app.importPortableHistory("csv", csv)).resolves.toMatchObject({ imported: 0 });
  });

  it("imports a changed history as a separate batch", async () => {
    const app = library();
    await app.importPortableHistory("json", fixture());
    await expect(app.importPortableHistory("json", fixture("Different Song"))).resolves.toMatchObject({ imported: 1 });
  });
});
