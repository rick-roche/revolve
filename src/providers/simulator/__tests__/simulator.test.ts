import { describe, expect, it } from "vitest";
import { createSeededRandom } from "../../../domain/random";
import { generateCatalogue } from "../fixtures";
import { SimulatorProvider } from "../simulator-provider";
import { NodeSqliteDatabase } from "../../../database/node-driver";
import { migrate } from "../../../database/migrations";
import { publishCatalogue } from "../../../database/catalogue-publisher";

describe("deterministic simulator fixtures", () => {
  it("generates identical catalogues for the same seed", () => {
    expect(generateCatalogue({ count: 500, random: createSeededRandom(41) }))
      .toEqual(generateCatalogue({ count: 500, random: createSeededRandom(41) }));
  });

  it("generates scale fixtures quickly and includes catalogue edge cases", () => {
    const catalogue = generateCatalogue({ count: 30_000, random: createSeededRandom(41) });
    expect(catalogue.tracks).toHaveLength(30_000);
    expect(catalogue.albums.some(album => /Remaster|Edition/.test(album.title))).toBe(true);
    expect(catalogue.artists.some(artist => /Various Artists/.test(artist.name))).toBe(true);
    expect(catalogue.tracks.some(track => /[^\u0000-\u007f]/.test(track.title))).toBe(true);
  });

  it("fetches every page in deterministic order", async () => {
    const provider = new SimulatorProvider({ count: 500, random: createSeededRandom(9) });
    const snapshot = await provider.getSnapshot();
    expect(snapshot.ok).toBe(true);
    if (!snapshot.ok) return;
    const seen: unknown[] = [];
    let cursor: string | null = null;
    do {
      const page = await provider.fetchPage(snapshot.value.token, cursor, 37);
      expect(page.ok).toBe(true);
      if (!page.ok) return;
      seen.push(...page.value.items);
      cursor = page.value.nextCursor;
    } while (cursor);
    expect(seen).toEqual(provider.catalogue.tracks);
  });

  it("fails an incomplete sync without replacing an already published SQLite catalogue", async () => {
    const provider = new SimulatorProvider({ count: 50, random: createSeededRandom(2) });
    const db = new NodeSqliteDatabase(":memory:");
    migrate(db);
    const deps = { clock: { now: () => new Date("2026-01-01T00:00:00Z") }, idGenerator: () => crypto.randomUUID() };
    const old = { artists: [{ sourceKey: "old-a", name: "Old" }], genres: [], albums: [{ sourceKey: "old-b", title: "Old album", albumArtistKey: "old-a" }], tracks: [{ sourceKey: "old-t", albumKey: "old-b", title: "Preserved", playableRef: "old-ref" }] };
    publishCatalogue(db, { providerId: "sim", revision: "old", snapshot: old }, deps);
    const before = db.prepare("SELECT title FROM tracks").all();
    const snap = await provider.getSnapshot();
    if (!snap.ok) throw new Error("snapshot unavailable");
    provider.injectFault("incomplete-page");
    const page = await provider.fetchPage(snap.value.token, null, 10);
    expect(page.ok).toBe(true);
    if (!page.ok) throw new Error("page call failed");
    expect(page.value.total).toBe(49);
    expect(await provider.validateCatalogue(snap.value.token)).toMatchObject({ ok: false, code: "SYNC_INCOMPLETE" });
    const validation = await provider.validateCatalogue(snap.value.token);
    if (validation.ok && validation.value.complete) {
      publishCatalogue(db, { providerId: "sim", revision: "broken", snapshot: {
        artists: provider.catalogue.artists, genres: [],
        albums: provider.catalogue.albums.map(a => ({ sourceKey: a.sourceKey, title: a.title, albumArtistKey: a.albumArtistKey })),
        tracks: provider.catalogue.tracks.slice(0, 49).map(t => ({ ...t })),
      } }, deps);
    }
    expect(db.prepare("SELECT title FROM tracks").all()).toEqual(before);
    db.close();
  });

  it("executes playback controls, checks revisions/targets, observes changes and recovers", async () => {
    const p = new SimulatorProvider({ count: 20, random: createSeededRandom(12) });
    const targetId = "sim-room-0";
    const coordinator = targetId;
    const base = { commandId: "cmd", targetId, expectedCoordinatorId: coordinator };
    const queue = await p.getQueue(targetId);
    if (!queue.ok) throw new Error("queue unavailable");
    const playable = await p.resolvePlayable(["sim-track-0", "sim-track-1"]);
    if (!playable.ok || !playable.value[0]!.available || !playable.value[1]!.available) throw new Error("tracks unavailable");
    const revision = queue.value.revision;
    const send = (command: Parameters<typeof p.execute>[0]) => p.execute(command);
    expect((await send({ ...base, type: "replaceQueueAndPlay", items: [playable.value[0]!.item], expectedQueueRevision: revision })).ok).toBe(true);
    const afterReplace = await p.getQueue(targetId);
    if (!afterReplace.ok) throw new Error("queue unavailable");
    expect(afterReplace.value.items).toHaveLength(1);
    expect((await send({ ...base, type: "appendQueue", items: [playable.value[1]!.item], expectedQueueRevision: afterReplace.value.revision })).ok).toBe(true);
    const afterAppend = await p.getQueue(targetId);
    if (!afterAppend.ok) throw new Error("queue unavailable");
    expect((await send({ ...base, type: "playNext", items: [playable.value[0]!.item], expectedQueueRevision: afterAppend.value.revision })).ok).toBe(true);
    const q = await p.getQueue(targetId);
    if (!q.ok) throw new Error("queue unavailable");
    const stale = await send({ ...base, type: "clearQueue", expectedQueueRevision: revision });
    expect(stale).toMatchObject({ ok: false, code: "QUEUE_CONFLICT" });
    const ids = q.value.items.map(item => item.occurrenceId);
    expect((await send({ ...base, type: "reorderQueueItem", occurrenceId: ids[0]!, expectedQueueRevision: q.value.revision, toIndex: 2 })).ok).toBe(true);
    const q2 = await p.getQueue(targetId);
    if (!q2.ok) throw new Error("queue unavailable");
    expect((await send({ ...base, type: "removeQueueItem", occurrenceId: ids[1]!, expectedQueueRevision: q2.value.revision })).ok).toBe(true);
    for (const command of [
      { ...base, type: "play" }, { ...base, type: "pause" }, { ...base, type: "stop" },
      { ...base, type: "seek", seconds: 12 }, { ...base, type: "next" }, { ...base, type: "previous" },
      { ...base, type: "setVolume", volume: 35 }, { ...base, type: "setMute", muted: true },
      { ...base, type: "setRepeat", mode: "all" }, { ...base, type: "setShuffle", enabled: true },
    ] as const) expect((await send(command)).ok).toBe(true);
    const clear = await p.getQueue(targetId);
    if (!clear.ok) throw new Error("queue unavailable");
    expect((await send({ ...base, type: "clearQueue", expectedQueueRevision: clear.value.revision })).ok).toBe(true);
    expect(await send({ ...base, targetId: "bad-room", type: "play" })).toMatchObject({ ok: false, code: "ROOM_NOT_FOUND" });
    expect(await send({ ...base, expectedCoordinatorId: "bad-coordinator", type: "play" })).toMatchObject({ ok: false, code: "TARGET_CHANGED" });
    const controller = new AbortController();
    const iterator = p.observe(controller.signal)[Symbol.asyncIterator]();
    const pending = iterator.next();
    p.simulateExternalChange(targetId, { type: "volume", value: 80 });
    expect((await pending).value).toMatchObject({ type: "playback", targetId });
    controller.abort();
    await iterator.return?.();
    p.simulateDisconnect();
    expect(await p.listTargets()).toMatchObject({ ok: false, code: "SONOS_UNAVAILABLE" });
    expect((await p.reconnect()).ok).toBe(true);
    expect((await p.listTargets()).ok).toBe(true);
    expect((await p.execute({ ...base, type: "setGroup", roomIds: ["sim-room-0", "sim-room-1"] })).ok).toBe(true);
  });
});
