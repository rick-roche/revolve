import { expect, it } from "vitest";
import { publishCatalogue, type CatalogueSnapshot } from "../catalogue-publisher";
import { migrate } from "../migrations";
import { NodeSqliteDatabase } from "../node-driver";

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
    expect(getDates("baseline")).toEqual({ created_at: date(1), added_at: null, added_at_source: null });
    publish(2, { ...empty, albums: [baseline, added], tracks: [song] });
    expect(getDates("added")).toEqual({ created_at: date(2), added_at: date(2), added_at_source: "inferred" });
    expect(db.prepare("SELECT added_at FROM tracks").get()).toEqual({ added_at: date(2) });
    publish(3, empty);
    publish(4, { ...empty, albums: [baseline, { ...added, addedAt: date(1) }], tracks: [song] });
    publish(5, { ...empty, albums: [baseline, added], tracks: [song] });
    expect(getDates("baseline")).toEqual({ created_at: date(1), added_at: null, added_at_source: null });
    expect(getDates("added")).toEqual({ created_at: date(2), added_at: date(1), added_at_source: "imported" });
    expect(db.prepare("SELECT added_at FROM albums WHERE title = ?").get(added.title)).toEqual({ added_at: date(1) });
    expect(getDates("song")).toEqual({ created_at: date(2), added_at: date(2), added_at_source: "inferred" });
  } finally {
    db.close();
  }
});
