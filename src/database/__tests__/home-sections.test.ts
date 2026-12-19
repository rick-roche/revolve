import { expect, it } from "vitest";
import { createBuiltinQueries } from "../../domain/query/builtins";
import { createHomeSectionsStore } from "../home-sections";
import { executeMusicQuery } from "../query-executor";
import { migrate } from "../migrations";
import { NodeSqliteDatabase } from "../node-driver";

it("persists ordered Home sections, changes visibility and allows adding/removing custom sections", () => {
  const db = new NodeSqliteDatabase(":memory:");
  try {
    migrate(db);
    const store = createHomeSectionsStore(db, { idGenerator: () => "custom" });
    const defaults = store.list("2026-06-15");
    expect(defaults.map(section => section.id)).toEqual([
      "recently-added", "new", "rediscover", "random-albums", "random-artists", "favourite-albums",
    ]);
    store.reorder([...defaults].reverse().map(section => section.id));
    store.setEnabled("random-artists", false);
    store.rename("new", "New today");
    store.remove("rediscover");
    store.addBuiltin("album-roulette", "2026-06-15");
    store.addSection({ title: "My section", query: defaults[0]!.query });
    const changed = store.list("2026-06-15");
    expect(changed.map(section => section.id)).toEqual([
      "favourite-albums", "random-artists", "random-albums", "new", "recently-added", "album-roulette", "custom",
    ]);
    expect(changed.find(section => section.id === "random-artists")?.enabled).toBe(false);
    expect(changed.find(section => section.id === "new")?.title).toBe("New today");
    expect(createBuiltinQueries("2026-06-15").filter(query => query.supported).length).toBe(6);
    expect(createBuiltinQueries("2026-06-15").filter(query => !query.supported).every(query => query.reason.length > 0)).toBe(true);
    for (const builtin of createBuiltinQueries("2026-06-15")) {
      if (builtin.supported) expect(executeMusicQuery(db, builtin.query, { nowIso: "2026-06-15T00:00:00.000Z", catalogueRevision: "test", seed: 1 }).ok).toBe(true);
    }
    store.resetDefaults("2026-06-15");
    expect(store.list("2026-06-15").map(section => section.id)).toEqual(defaults.map(section => section.id));
  } finally { db.close(); }
});
