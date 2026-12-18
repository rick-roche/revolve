import { describe, expect, it, vi } from "vitest";

import { SimulatorProvider } from "../../providers/simulator/simulator-provider";
import { createNowPlayingModel, performNowPlayingAction } from "../now-playing";
import { readPlaybackStatus } from "../playback-status";

const simulator = () => new SimulatorProvider({ random: { next: () => 0.37 }, count: 40 });

describe("simulator Now Playing", () => {
  it("derives controls from fresh confirmed playback and reconciles the command readback", async () => {
    const provider = simulator();
    const targetId = "sim-room-0";
    const trackId = provider.catalogue.tracks[0]!.sourceKey;
    const playable = await provider.resolvePlayable([trackId]);
    if (!playable.ok || !playable.value[0]!.available) throw new Error("track unavailable");
    const empty = await provider.getQueue(targetId);
    if (!empty.ok) throw new Error("queue unavailable");
    await provider.execute({
      type: "replaceQueueAndPlay", commandId: "seed", targetId, expectedCoordinatorId: targetId,
      expectedQueueRevision: empty.value.revision, items: [playable.value[0]!.item],
    });

    const model = createNowPlayingModel(await readPlaybackStatus(provider, targetId), targetId);
    expect(model).toMatchObject({
      kind: "available", trackTitle: provider.catalogue.tracks[0]!.title,
      controls: { pause: { enabled: true }, seekForward: { enabled: true }, volumeUp: { enabled: true } },
    });
    const result = await performNowPlayingAction(provider, targetId, "pause", () => "pause-1");
    expect(result).toMatchObject({ kind: "confirmed", state: { status: "paused" } });
  });

  it("does not dispatch when the fresh observation is unknown", async () => {
    const provider = simulator();
    const execute = vi.spyOn(provider, "execute");
    provider.simulateDisconnect();

    expect(await performNowPlayingAction(provider, "sim-room-0", "play", () => "play-1"))
      .toMatchObject({ kind: "unknown" });
    expect(execute).not.toHaveBeenCalled();
  });

  it("returns unknown when an accepted pause has a mismatching readback", async () => {
    const provider = simulator();
    await seed(provider, 1);
    const getState = vi.spyOn(provider, "getState");
    const original = getState.getMockImplementation()!;
    getState.mockImplementation(async target => {
      const state = await original(target);
      return state.ok ? { ...state, value: { ...state.value, status: "playing" } } : state;
    });

    expect(await performNowPlayingAction(provider, "sim-room-0", "pause", () => "pause-wrong"))
      .toMatchObject({ kind: "unknown" });
  });

  it("does not dispatch an action whose signal was already aborted", async () => {
    const provider = simulator();
    await seed(provider, 1);
    const execute = vi.spyOn(provider, "execute");
    const controller = new AbortController();
    controller.abort();

    expect(await performNowPlayingAction(provider, "sim-room-0", "pause", () => "pause-cancelled", controller.signal))
      .toMatchObject({ kind: "unknown" });
    expect(execute).not.toHaveBeenCalled();
  });

  it("does not pause or retry if the room becomes grouped immediately before dispatch", async () => {
    const provider = simulator();
    await seed(provider, 1);
    const targetId = "sim-room-0";
    const execute = provider.execute.bind(provider);
    const control = vi.spyOn(provider, "execute").mockImplementationOnce(async command => {
      expect(await execute({
        type: "setGroup", commandId: "group-race", targetId,
        expectedCoordinatorId: targetId, roomIds: ["sim-room-1"],
      })).toMatchObject({ ok: true });
      return execute(command);
    });

    expect(await performNowPlayingAction(provider, targetId, "pause", () => "pause-race"))
      .toMatchObject({ kind: "unknown" });
    expect(await provider.getState(targetId)).toMatchObject({ ok: true, value: { status: "playing" } });
    expect(control).toHaveBeenCalledTimes(1);
  });

  it("exposes bounded volume down and up controls", async () => {
    const provider = simulator();
    await seed(provider, 1);
    expect(createNowPlayingModel(await readPlaybackStatus(provider, "sim-room-0"), "sim-room-0"))
      .toMatchObject({ kind: "available", controls: { volumeDown: { enabled: true }, volumeUp: { enabled: true } } });
  });

  it.each(["play", "pause", "seekForward"] as const)(
    "does not confirm %s when readback belongs to another track occurrence",
    async action => {
      const provider = simulator();
      await seed(provider, 2);
      if (action === "play") {
        expect(await performNowPlayingAction(provider, "sim-room-0", "pause", () => "setup-pause"))
          .toMatchObject({ kind: "confirmed" });
      }
      const execute = vi.spyOn(provider, "execute");
      const getState = vi.spyOn(provider, "getState");
      const original = getState.getMockImplementation()!;
      getState.mockImplementationOnce(original).mockImplementationOnce(async target => {
        const state = await original(target);
        return state.ok ? { ...state, value: { ...state.value, trackId: "different-track" } } : state;
      });

      expect(await performNowPlayingAction(provider, "sim-room-0", action, () => `wrong-${action}`))
        .toMatchObject({ kind: "unknown" });
      expect(execute).toHaveBeenCalledTimes(1);
    },
  );

  it("uses advertised capabilities for both model eligibility and dispatch", async () => {
    const provider = simulator();
    await seed(provider, 1);
    const original = provider.listTargets.bind(provider);
    const listTargets = vi.spyOn(provider, "listTargets");
    listTargets.mockImplementation(async () => {
      const result = await original();
      return result.ok ? {
        ...result,
        value: result.value.map(target => target.id === "sim-room-0"
          ? { ...target, capabilities: { ...target.capabilities, pause: { status: "unsupported" as const } } }
          : target),
      } : result;
    });

    expect(createNowPlayingModel(await readPlaybackStatus(provider, "sim-room-0"), "sim-room-0"))
      .toMatchObject({ kind: "available", controls: { pause: { enabled: false } } });
    const execute = vi.spyOn(provider, "execute");
    expect(await performNowPlayingAction(provider, "sim-room-0", "pause", () => "unsupported-pause"))
      .toMatchObject({ kind: "unknown" });
    expect(execute).not.toHaveBeenCalled();
  });
});

async function seed(provider: SimulatorProvider, count: number): Promise<void> {
  const targetId = "sim-room-0";
  const tracks = provider.catalogue.tracks.slice(0, count);
  const playable = await provider.resolvePlayable(tracks.map(track => track.sourceKey));
  const queue = await provider.getQueue(targetId);
  if (!playable.ok || !queue.ok || playable.value.some(item => !item.available)) throw new Error("seed unavailable");
  await provider.execute({
    type: "replaceQueueAndPlay", commandId: "seed", targetId, expectedCoordinatorId: targetId,
    expectedQueueRevision: queue.value.revision,
    items: playable.value.flatMap(item => item.available ? [item.item] : []),
  });
}
