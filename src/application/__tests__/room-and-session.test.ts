import { describe, expect, it } from "vitest";
import { NodeSqliteDatabase } from "../../database/node-driver";
import { migrate } from "../../database/migrations";
import { createListeningSessionsStore } from "../../database/listening-sessions";
import { SimulatorProvider } from "../../providers/simulator/simulator-provider";
import { createRoomManager, describePlaybackSource } from "../room-manager";

const random = { next: () => 0.5 };
let ids = 0;
const idGenerator = () => `test-${++ids}`;

describe("room manager", () => {
  it("observes only, reports missing rooms, and groups with interruption confirmation", async () => {
    const provider = new SimulatorProvider({ random });
    const manager = createRoomManager({ provider, idGenerator });
    const initial = await manager.selectRoom("sim-room-0");
    expect(initial.status).toBe("observed");
    expect((await manager.selectRoom("missing")).status).toBe("missing_room");
    await provider.execute({ type: "play", targetId: "sim-room-1", commandId: "play", expectedCoordinatorId: "sim-room-1" });
    expect(await manager.groupRooms({ anchorTargetId: "sim-room-0", memberRoomIds: ["sim-room-1"], confirmedInterrupt: false })).toEqual({
      status: "requires_confirmation", anchorName: "Living Room", interruptedRoomNames: ["Kitchen"],
    });
    expect((await manager.groupRooms({ anchorTargetId: "sim-room-0", memberRoomIds: ["sim-room-1"], confirmedInterrupt: true })).status).toBe("confirmed");
    expect((await manager.ungroupRoom({ anchorTargetId: "sim-room-0", roomIdToRemove: "sim-room-1" })).status).toBe("confirmed");
    const targets = await provider.listTargets();
    expect(targets.ok && targets.value.find(target => target.id === "sim-room-1")?.roomIds).toEqual(["sim-room-1"]);
  });

  it("sets clamped volume and mute for room targets and describes non-local sources honestly", async () => {
    const provider = new SimulatorProvider({ random });
    const manager = createRoomManager({ provider, idGenerator });
    expect((await manager.setVolume({ targetId: "sim-room-0", volume: -4 })).status).toBe("confirmed");
    expect((await manager.setVolume({ targetId: "sim-room-0", volume: 140 })).state?.volume).toBe(100);
    expect((await manager.setMute({ targetId: "sim-room-0", muted: true })).status).toBe("confirmed");
    const observed = await provider.getState("sim-room-0");
    if (!observed.ok) throw new Error(observed.message);
    const state = observed.value;
    expect(describePlaybackSource({ ...state, source: "external" })).toEqual({ label: "External source", isNonLocal: true });
    expect(describePlaybackSource({ ...state, source: "tv" })).toEqual({ label: "TV audio", isNonLocal: true });
  });
});

describe("listening session reconciliation", () => {
  it("persists sessions and relinquishes album order on changed queue or external playback", async () => {
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const directory = await mkdtemp(join(tmpdir(), "revolve-session-"));
    const db = new NodeSqliteDatabase(join(directory, "sessions.sqlite"));
    migrate(db);
    const deps = { clock: { now: () => new Date("2026-01-01T00:00:00.000Z") }, idGenerator };
    const store = createListeningSessionsStore(db, deps);
    const queue = { targetId: "room", revision: "1", items: [{ occurrenceId: "o1", trackId: "t1", title: "Song" }], observedAt: "2026-01-01T00:00:00.000Z" };
    store.startSession({ targetId: "room", queue, albumOrderGuaranteed: true });
    const state = { targetId: "room", status: "playing" as const, observedAt: queue.observedAt, source: "local" as const };
    expect(store.reconcileSession("room", { ...queue, items: [{ ...queue.items[0]!, title: "Changed" }] }, state)?.albumOrderGuaranteed).toBe(true);
    expect(store.reconcileSession("room", { ...queue, items: [{ ...queue.items[0]!, trackId: "other" }] }, state)).toMatchObject({ status: "modified", albumOrderGuaranteed: false });
    store.startSession({ targetId: "room", queue, albumOrderGuaranteed: true });
    db.close();
    const reopened = new NodeSqliteDatabase(join(directory, "sessions.sqlite"));
    migrate(reopened);
    const restored = createListeningSessionsStore(reopened, deps);
    expect(restored.getActiveSession("room")?.expectedQueueFingerprint).toBe("o1:t1");
    expect(restored.reconcileSession("room", queue, { ...state, source: "tv" })).toMatchObject({ status: "external", albumOrderGuaranteed: false });
    reopened.close();
    await rm(directory, { recursive: true, force: true });
  });
});
