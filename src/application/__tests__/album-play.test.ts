import { describe, expect, it } from "vitest";
import { createSeededRandom } from "../../domain/random";
import { SimulatorProvider } from "../../providers/simulator/simulator-provider";
import { readPlaybackStatus } from "../playback-status";
import { playAlbumNow } from "../album-play";

const album = {
  id: "album",
  complete: true,
  orderVerified: true,
  tracks: ["sim-track-0", "sim-track-1", "sim-track-2"].map((trackId, index) => ({
    trackId, disc: 1, position: index + 1,
  })),
};
const make = () => new SimulatorProvider({ count: 10, random: createSeededRandom(17) });
const availability = async (provider: SimulatorProvider) => {
  const result = await provider.resolvePlayable(album.tracks.map(track => track.trackId));
  if (!result.ok) throw new Error("availability unavailable");
  return result.value;
};
const observed = async (provider: SimulatorProvider, roomId = "sim-room-0") => {
  const status = await readPlaybackStatus(provider, roomId);
  if (status.kind !== "confirmed") throw new Error("observation unavailable");
  return status;
};
let commandSequence = 0;
const play = async (
  provider: SimulatorProvider,
  snapshot: Awaited<ReturnType<typeof observed>>,
  overrides: Pick<Parameters<typeof playAlbumNow>[0], "startTrackId" | "signal"> = {},
) =>
  playAlbumNow({
    provider, album, availability: await availability(provider), targetId: "sim-room-0",
    observed: snapshot, commandId: `cmd-${++commandSequence}`, ...overrides,
  });

describe("playAlbumNow", () => {
  it("replaces with the selected track suffix and confirms exact local playback", async () => {
    const provider = make();
    const result = await play(provider, await observed(provider), { startTrackId: "sim-track-1" });
    expect(result.status).toBe("confirmed");
    const queue = await provider.getQueue("sim-room-0");
    expect(queue.ok && queue.value.items.map(item => item.trackId)).toEqual(["sim-track-1", "sim-track-2"]);
  });

  it("plays an album on the coordinator for a selected grouped room", async () => {
    const provider = make();
    await provider.execute({
      type: "setGroup",
      commandId: "group",
      targetId: "sim-room-0",
      expectedCoordinatorId: "sim-room-0",
      roomIds: ["sim-room-1"],
    });
    const snapshot = await observed(provider, "sim-room-1");

    const result = await playAlbumNow({
      provider,
      album,
      availability: await availability(provider),
      targetId: "sim-room-1",
      observed: snapshot,
      commandId: `cmd-${++commandSequence}`,
    });

    expect(result.status).toBe("confirmed");
    const queue = await provider.getQueue("sim-room-0");
    expect(queue.ok && queue.value.items.map(item => item.trackId)).toEqual(album.tracks.map(track => track.trackId));
  });

  it("rejects a stale caller-observed queue revision without sending", async () => {
    const provider = make();
    const snapshot = await observed(provider);
    provider.simulateExternalChange("sim-room-0", { type: "queue" });
    const execute = provider.execute.bind(provider);
    let attempts = 0;
    provider.execute = async command => { attempts++; return execute(command); };
    expect((await play(provider, snapshot)).status).toBe("failed");
    expect(attempts).toBe(0);
  });

  it("does not dispatch when the caller cancels during the fresh playback read", async () => {
    const provider = make();
    const snapshot = await observed(provider);
    const lifecycle = new AbortController();
    const getQueue = provider.getQueue.bind(provider);
    provider.getQueue = async targetId => {
      lifecycle.abort();
      return getQueue(targetId);
    };
    expect((await play(provider, snapshot, { signal: lifecycle.signal })).status).toBe("failed");
    expect((await observed(provider)).queue).toEqual(snapshot.queue);
  });

  it("rejects a solo-to-group topology race synchronously at execute", async () => {
    const provider = make();
    const snapshot = await observed(provider);
    const baseExecute = provider.execute.bind(provider);
    let injected = false;
    provider.execute = async command => {
      if (!injected) {
        injected = true;
        await baseExecute({ type: "setGroup", commandId: "group", targetId: "sim-room-0", expectedCoordinatorId: "sim-room-0", roomIds: ["sim-room-1"] });
      }
      return baseExecute(command);
    };
    expect((await play(provider, snapshot)).status).toBe("failed");
    const queue = await provider.getQueue("sim-room-0");
    expect(queue.ok && queue.value.items).toHaveLength(0);
  });

  it("does not overlap album replacements for the same provider room", async () => {
    const provider = make();
    const snapshot = await observed(provider);
    const execute = provider.execute.bind(provider);
    let release!: () => void;
    let started!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const begun = new Promise<void>(resolve => { started = resolve; });
    provider.execute = async command => { started(); await gate; return execute(command); };
    const first = play(provider, snapshot);
    await begun;
    const second = await play(provider, snapshot);
    release();
    expect(second.status).toBe("failed");
    expect((await first).status).toBe("confirmed");
  });

  it("keeps single flight scoped to each provider instance", async () => {
    const firstProvider = make();
    const secondProvider = make();
    const snapshot = await observed(firstProvider);
    const otherSnapshot = await observed(secondProvider);
    const execute = firstProvider.execute.bind(firstProvider);
    let release!: () => void;
    let started!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const begun = new Promise<void>(resolve => { started = resolve; });
    firstProvider.execute = async command => { started(); await gate; return execute(command); };
    const first = play(firstProvider, snapshot);
    await begun;
    const second = await play(secondProvider, otherSnapshot);
    release();
    expect(second.status).toBe("confirmed");
    expect((await first).status).toBe("confirmed");
  });

  it("rejects observed external playback without changing the queue", async () => {
    const provider = make();
    expect((await play(provider, await observed(provider))).status).toBe("confirmed");
    provider.simulateExternalChange("sim-room-0", { type: "skip" });
    const snapshot = await observed(provider);
    expect((await play(provider, snapshot)).status).toBe("failed");
    expect((await observed(provider)).queue).toEqual(snapshot.queue);
  });

  it("preserves external playback that starts between refresh and replacement", async () => {
    const provider = make();
    expect((await play(provider, await observed(provider))).status).toBe("confirmed");
    const snapshot = await observed(provider);
    const execute = provider.execute.bind(provider);
    provider.execute = async command => {
      provider.simulateExternalChange("sim-room-0", { type: "skip" });
      return execute(command);
    };
    expect((await play(provider, snapshot, { startTrackId: "sim-track-1" })).status).toBe("failed");
    expect((await observed(provider)).state.source).toBe("external");
  });

  it("returns unknown when a readback throws after dispatch", async () => {
    const provider = make();
    const snapshot = await observed(provider);
    const execute = provider.execute.bind(provider);
    provider.execute = async command => {
      const result = await execute(command);
      provider.getQueue = async () => { throw new Error("readback unavailable"); };
      return result;
    };
    expect((await play(provider, snapshot)).status).toBe("unknown");
  });

  it("returns unknown for an explicit uncertain command result without retrying", async () => {
    const provider = make();
    const snapshot = await observed(provider);
    let attempts = 0;
    provider.execute = async () => {
      attempts++;
      return { ok: false, code: "COMMAND_OUTCOME_UNKNOWN", message: "lost response", retryable: true };
    };
    expect((await play(provider, snapshot)).status).toBe("unknown");
    expect(attempts).toBe(1);
  });

  it("treats a thrown command with a completed mutation as unknown after reconciliation", async () => {
    const provider = make();
    const snapshot = await observed(provider);
    const execute = provider.execute.bind(provider);
    provider.execute = async command => { await execute(command); throw new Error("lost response"); };
    expect((await play(provider, snapshot)).status).toBe("unknown");
  });

  it("treats a partial queue result as unknown", async () => {
    const provider = make();
    const snapshot = await observed(provider);
    const execute = provider.execute.bind(provider);
    provider.execute = async command => {
      if (command.type === "replaceQueueAndPlay") {
        const partial = { ...command, items: command.items.slice(0, 1) };
        await execute(partial);
        return { ok: false, code: "SYNC_INCOMPLETE", message: "partial", retryable: false };
      }
      return execute(command);
    };
    expect((await play(provider, snapshot)).status).toBe("unknown");
  });

  it("does not confirm an accepted command if its queue reads back in a different order", async () => {
    const provider = make();
    const snapshot = await observed(provider);
    const execute = provider.execute.bind(provider);
    provider.execute = command => command.type === "replaceQueueAndPlay"
      ? execute({ ...command, items: [...command.items].reverse() })
      : execute(command);
    expect((await play(provider, snapshot)).status).toBe("unknown");
  });
});
