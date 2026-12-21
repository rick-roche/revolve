import { expect, it } from "vitest";
import { backfillCatalogueAddedAt, publishCatalogue, type CatalogueSnapshot } from "../catalogue-publisher";
import { migrate } from "../migrations";
import { NodeSqliteDatabase } from "../node-driver";
import { readHomeRails } from "../home-rails";

it("keeps first-seen dates across removal and lets imported dates replace inferred additions", () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    migrate(db);
    const empty: CatalogueSnapshot = { artists: [], genres: [], albums: [], tracks: [] };
    const baseline = { sourceKey: "baseline", title: "Initial album" };
    const added = { sourceKey: "added", title: "New album" };
    const song = { sourceKey: "song", albumKey: "added", title: "New track", playableRef: "local" };
    const date = (day: number) => `2026-03-0${day}T00:00:00.000Z`;
    const publish = (day: number, snapshot: CatalogueSnapshot) => publishCatalogue(
      db, { providerId: "library", revision: `${day}`, snapshot },
      { clock: { now: () => new Date(date(day)) }, idGenerator: () => crypto.randomUUID() },
    );
    const getDates = (key: string) => db.prepare(`
      SELECT i.created_at, i.added_at, i.added_at_source FROM identities i
      JOIN source_references s ON s.identity_id = i.identity_id WHERE s.source_key = ?
    `).get(key);

    publish(1, { ...empty, albums: [baseline] });
    expect(getDates("baseline")).toEqual({ created_at: date(1), added_at: date(1), added_at_source: "inferred" });
    expect(readHomeRails(db, "1", new Date(date(1))).find(rail => rail.id === "recently-added")?.items).toMatchObject([
      { title: "Initial album", detail: "First seen 2026-03-01" },
    ]);
    publish(2, { ...empty, albums: [baseline, added], tracks: [song] });
    expect(getDates("added")).toEqual({ created_at: date(2), added_at: date(2), added_at_source: "inferred" });
    expect(db.prepare("SELECT added_at FROM tracks").get()).toEqual({ added_at: date(2) });
    expect(readHomeRails(db, "2", new Date(date(2))).find(rail => rail.id === "recently-added")?.items[0]).toMatchObject({
      title: "New album", detail: "First seen 2026-03-02",
    });
    publish(3, empty);
    publish(4, { ...empty, albums: [baseline, { ...added, addedAt: date(1) }], tracks: [song] });
    publish(5, { ...empty, albums: [baseline, added], tracks: [song] });
    expect(getDates("baseline")).toEqual({ created_at: date(1), added_at: date(1), added_at_source: "inferred" });
    expect(getDates("added")).toEqual({ created_at: date(2), added_at: date(1), added_at_source: "imported" });
    expect(db.prepare("SELECT added_at FROM albums WHERE title = ?").get(added.title)).toEqual({ added_at: date(1) });
    expect(getDates("song")).toEqual({ created_at: date(2), added_at: date(2), added_at_source: "inferred" });
  } finally {
    db.close();
  }
});

it("backfills legacy album and track first-seen dates idempotently", () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    migrate(db);
    db.exec(`INSERT INTO identities (identity_id, entity_type, created_at, canonical_name, added_at, added_at_source, query_rank)
      VALUES ('legacy-album', 'album', '2025-01-02T00:00:00.000Z', 'Legacy album', NULL, NULL, 1),
      ('legacy-track', 'track', '2025-01-03T00:00:00.000Z', 'Legacy track', NULL, NULL, 2);
      INSERT INTO albums (identity_id, title, sort_title, added_at, track_count, catalogue_revision, query_title)
      VALUES ('legacy-album', 'Legacy album', 'Legacy album', NULL, 0, 'legacy', 'legacy album');
      INSERT INTO tracks (identity_id, album_id, title, source_order, added_at, playable_ref, catalogue_revision, query_title)
      VALUES ('legacy-track', 'legacy-album', 'Legacy track', 0, NULL, 'legacy-ref', 'legacy', 'legacy track');`);
    backfillCatalogueAddedAt(db);
    backfillCatalogueAddedAt(db);
    expect(db.prepare("SELECT added_at, added_at_source FROM identities WHERE identity_id='legacy-album'").get())
      .toEqual({ added_at: "2025-01-02T00:00:00.000Z", added_at_source: "inferred" });
    expect(db.prepare("SELECT added_at FROM albums WHERE identity_id='legacy-album'").get())
      .toEqual({ added_at: "2025-01-02T00:00:00.000Z" });
    expect(db.prepare("SELECT added_at FROM tracks WHERE identity_id='legacy-track'").get())
      .toEqual({ added_at: "2025-01-03T00:00:00.000Z" });
  } finally {
    db.close();
  }
});
