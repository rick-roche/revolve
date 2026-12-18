import { describe, expect, it, vi } from "vitest";

import { SimulatorProvider } from "../../providers/simulator/simulator-provider";
import { readPlaybackStatus } from "../playback-status";

const simulator = () => new SimulatorProvider({ random: { next: () => 0.37 }, count: 40 });

describe("readPlaybackStatus", () => {
  it("lists rooms without automatically selecting one or changing playback", async () => {
    const provider = simulator();
    const getState = vi.spyOn(provider, "getState");
    const getQueue = vi.spyOn(provider, "getQueue");
    const execute = vi.spyOn(provider, "execute");
    const result = await readPlaybackStatus(provider, null);

    expect(result.kind).toBe("choose-room");
    expect(result.targets.map(({ name }) => name)).toContain("Kitchen");
    expect(getState).not.toHaveBeenCalled();
    expect(getQueue).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it("reads the current coordinator and queue again after an external change", async () => {
    const provider = simulator();
    const room = "sim-room-1";
    await provider.execute({
      type: "setGroup",
      commandId: "group",
      targetId: "sim-room-0",
      expectedCoordinatorId: "sim-room-0",
      roomIds: [room],
    });
    const coordinator = "sim-room-0";
    const before = await readPlaybackStatus(provider, room);
    provider.simulateExternalChange(coordinator, { type: "queue" });
    const after = await readPlaybackStatus(provider, room);

    expect(before).toMatchObject({
      kind: "confirmed",
      target: { id: room, coordinatorId: coordinator },
      state: { targetId: coordinator, status: "stopped" },
      queue: { revision: "0" },
    });
    expect(after).toMatchObject({ kind: "confirmed", queue: { revision: "1" } });
  });

  it("reports a missing room or offline provider without switching targets", async () => {
    const provider = simulator();
    const getState = vi.spyOn(provider, "getState");
    expect(await readPlaybackStatus(provider, "missing")).toMatchObject({ kind: "room-missing" });
    provider.simulateDisconnect();
    expect(await readPlaybackStatus(provider, "sim-room-1")).toMatchObject({ kind: "unavailable" });
    expect(getState).not.toHaveBeenCalled();
    provider.simulateReconnect();
    expect(await readPlaybackStatus(provider, "sim-room-1")).toMatchObject({
      kind: "confirmed",
      target: { id: "sim-room-1" },
    });
  });

  it("does not present a different room's queue as confirmed", async () => {
    const provider = simulator();
    const otherQueue = await provider.getQueue("sim-room-0");
    vi.spyOn(provider, "getQueue").mockResolvedValueOnce(otherQueue);

    expect(await readPlaybackStatus(provider, "sim-room-1")).toMatchObject({ kind: "unavailable" });
  });
});
