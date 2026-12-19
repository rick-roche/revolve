import { describe, expect, it } from "vitest";
import { createSeededRandom } from "../../domain/random";
import { createQueueManager, groupQueueDisplay, saveQueueAsPlaylist } from "../queue-manager";
import { SimulatorProvider } from "../../providers/simulator/simulator-provider";

const setup = async () => {
  const provider = new SimulatorProvider({ count: 10, random: createSeededRandom(17) });
  const targetId = "sim-room-0";
  const manager = createQueueManager({ provider, idGenerator: (() => { let n = 0; return () => `cmd-${++n}`; })() });
  const playable = await provider.resolvePlayable(["sim-track-0", "sim-track-1", "sim-track-2"]);
  if (!playable.ok || playable.value.some(item => !item.available)) throw new Error("fixtures unavailable");
  const items = playable.value.map(item => item.available ? item.item : undefined);
  const input = async () => {
    const queue = await provider.getQueue(targetId);
    if (!queue.ok) throw new Error("queue unavailable");
    return { targetId, expectedCoordinatorId: targetId, expectedQueueRevision: queue.value.revision };
  };
  return { provider, manager, targetId, playable: items as NonNullable<typeof items[number]>[], input };
};

describe("queue manager", () => {
  it("appends without interrupting current playback", async () => {
    const { provider, manager, targetId, playable, input } = await setup();
    const first = await manager.playNext({ ...await input(), items: [playable[0]!] , whenNoCurrent: "play_now" });
    expect(first.status).toBe("confirmed");
    const before = await provider.getQueue(targetId);
    const result = await manager.addToQueue({ ...await input(), items: [playable[1]!] });
    const after = await provider.getQueue(targetId);
    expect(result.status).toBe("confirmed");
    expect(after.ok && before.ok && after.value.currentOccurrenceId).toBe(before.ok ? before.value.currentOccurrenceId : undefined);
    expect(after.ok && after.value.items.map(item => item.trackId)).toEqual(["sim-track-0", "sim-track-1"]);
  });

  it("inserts play-next after the current occurrence, including index two", async () => {
    const { provider, manager, targetId, playable, input } = await setup();
    await manager.playNext({ ...await input(), items: [playable[0]!] , whenNoCurrent: "play_now" });
    await manager.addToQueue({ ...await input(), items: [playable[1]!, playable[2]!] });
    let queue = await provider.getQueue(targetId);
    if (!queue.ok) throw new Error("queue unavailable");
    const currentOccurrenceId = queue.value.items[1]!.occurrenceId;
    await provider.execute({ type: "next", commandId: "advance", targetId, expectedCoordinatorId: targetId });
    queue = await provider.getQueue(targetId);
    if (!queue.ok) throw new Error("queue unavailable");
    const result = await manager.playNext({ ...await input(), items: [playable[0]!] });
    const after = await provider.getQueue(targetId);
    expect(result.status).toBe("confirmed");
    expect(after.ok && after.value.items.map(item => item.trackId)).toEqual(["sim-track-0", "sim-track-1", "sim-track-0", "sim-track-2"]);
    expect(currentOccurrenceId).toBe(queue.value.items[1]!.occurrenceId);
  });

  it("requires a choice when no current track exists", async () => {
    const { manager, playable, input } = await setup();
    expect(await manager.playNext({ ...await input(), items: [playable[0]!] })).toMatchObject({ status: "requires_choice", targetName: "Living Room" });
  });

  it("targets exact duplicate occurrences for reorder and removal", async () => {
    const { provider, manager, targetId, playable, input } = await setup();
    await manager.addToQueue({ ...await input(), items: [playable[0]!, playable[1]!, playable[0]!] });
    let q = await provider.getQueue(targetId);
    if (!q.ok) throw new Error("queue unavailable");
    const duplicate = q.value.items[2]!;
    await manager.reorderItem({ ...await input(), occurrenceId: duplicate.occurrenceId, toIndex: 0 });
    q = await provider.getQueue(targetId);
    if (!q.ok) throw new Error("queue unavailable");
    expect(q.value.items[0]!.occurrenceId).toBe(duplicate.occurrenceId);
    await manager.removeItem({ ...await input(), occurrenceId: duplicate.occurrenceId });
    q = await provider.getQueue(targetId);
    expect(q.ok && q.value.items.map(item => item.trackId)).toEqual(["sim-track-0", "sim-track-1"]);
  });

  it("requires explicit clear confirmation and names the room", async () => {
    const { manager, input } = await setup();
    expect(await manager.clearQueue({ ...await input(), confirmed: false })).toMatchObject({ status: "requires_confirmation", targetName: "Living Room" });
  });

  it("reports external entries before saving and preserves local order and duplicates", async () => {
    const queue = { targetId: "r", revision: "1", observedAt: new Date(0).toISOString(), items: [
      { occurrenceId: "1", trackId: "local-a", title: "A" }, { occurrenceId: "2", title: "External" },
      { occurrenceId: "3", trackId: "local-a", title: "A again" }, { occurrenceId: "4", trackId: "local-b", title: "B" },
    ] };
    const save = async (confirmDropExternal?: boolean) => saveQueueAsPlaylist({ queue, name: "Mix", isLocalTrackId: id => id.startsWith("local-"), saveStaticPlaylist: async value => value, ...(confirmDropExternal === undefined ? {} : { confirmDropExternal }) });
    expect(await save()).toMatchObject({ status: "has_external_items", resolvableCount: 3, externalItems: [{ occurrenceId: "2" }] });
    expect(await save(true)).toMatchObject({ status: "saved", playlist: { name: "Mix", trackIds: ["local-a", "local-a", "local-b"] }, droppedExternalCount: 1 });
  });

  it.each(["queue", "coordinator"] as const)("reconciles external %s changes without overwriting them", async change => {
    const { provider, manager, targetId, playable, input } = await setup();
    await manager.addToQueue({ ...await input(), items: [playable[0]!] });
    const old = await input();
    provider.simulateExternalChange(targetId, change === "coordinator" ? { type: change, value: 42 } : { type: change });
    const result = await manager.addToQueue({ ...old, items: [playable[1]!] });
    const queue = await provider.getQueue(targetId);
    expect(result).toMatchObject({ status: "conflict", reconciledQueue: { items: [{ trackId: "sim-track-0" }] } });
    expect(queue.ok && queue.value.items).toHaveLength(1);
  });

  it.each(["append", "play-next"] as const)("does not retry after timeout during %s", async mode => {
    const { provider, manager, playable, input } = await setup();
    let attempts = 0;
    const original = provider.execute.bind(provider);
    provider.execute = async command => { attempts++; return original(command); };
    const request = await input();
    provider.injectFault("timeout");
    const result = mode === "append"
      ? await manager.addToQueue({ ...request, items: [playable[0]!] })
      : await manager.playNext({ ...request, items: [playable[0]!], whenNoCurrent: "play_now" });
    expect(result.status).toBe("unknown");
    expect(attempts).toBe(1);
  });

  it("groups contiguous album tracks and remains flat for non-contiguous albums", () => {
    const items = [{ album: "a", n: 1 }, { album: "a", n: 2 }, { album: "b", n: 3 }];
    expect(groupQueueDisplay(items, item => item.album)).toMatchObject([{ type: "album", albumId: "a", items: items.slice(0, 2) }, { type: "album", albumId: "b" }]);
    expect(groupQueueDisplay([items[0]!, items[2]!, items[1]!], item => item.album)).toEqual([items[0], items[2], items[1]].map(item => ({ type: "item", item })));
  });
});
