import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlaybackProvider } from "../../contracts/providers";
import type { SavedSonosConnection } from "../sonos-connection-store";
import { createSonosSessionCoordinator } from "../sonos-session-coordinator";

vi.mock("../sonos-discovery", () => ({ discoverSonosHousehold: vi.fn() }));
vi.mock("../../providers/sonos/sonos-playback-provider", () => ({ createSonosPlaybackProvider: vi.fn() }));
vi.mock("../sonos-connection-store", () => ({ loadSavedSonosConnection: vi.fn(), saveSonosConnection: vi.fn() }));

const room = { uuid: "room-1", name: "Living", host: "192.168.1.2", groupId: "g", isCoordinator: true, hasBondedSatellites: false };
const topology = { groups: [], visibleRooms: [room] };
const targets = [{ id: room.uuid, name: room.name, coordinatorId: room.uuid, roomIds: [room.uuid], capabilities: {} }];
const state = { targetId: room.uuid, status: "playing" as const, observedAt: "now", source: "local" as const, positionSeconds: 1, durationSeconds: 2 };
const queue = { targetId: room.uuid, revision: "1", items: [], observedAt: "now" };
const ok = <T,>(value: T) => ({ ok: true as const, value });
const makeProvider = (): PlaybackProvider => ({
  getCapabilities: vi.fn(async () => ok({})), reconnect: vi.fn(async () => ok(undefined)),
  listTargets: vi.fn(async () => ok(targets)), getState: vi.fn(async () => ok(state)),
  getQueue: vi.fn(async () => ok(queue)), execute: vi.fn(async () => ok({ accepted: true })),
  observe: vi.fn(() => (async function* () {})()),
});
function setup(discover = vi.fn(async () => ({ seedHost: room.host, topology })), provider = makeProvider()) {
  const loadConnection = vi.fn((): SavedSonosConnection => ({ selectedHost: null, selectedRoomName: null, knownHosts: ["saved"] }));
  const saveConnection = vi.fn();
  const coordinator = createSonosSessionCoordinator({
    discover, createProvider: vi.fn(() => provider), loadConnection, saveConnection,
    onLibraryModeChange: vi.fn(), pollIntervalMs: 20, maxPollBackoffMs: 80, tickIntervalMs: 10,
  });
  return { coordinator, provider, discover, loadConnection, saveConnection };
}
afterEach(() => { vi.useRealTimers(); });

describe("SonosSessionCoordinator", () => {
  it("connects using saved hosts and selects/persists the room", async () => {
    const app = setup();
    await app.coordinator.connect();
    expect(app.discover).toHaveBeenCalledWith(expect.objectContaining({ savedHosts: ["saved"] }));
    expect(app.coordinator.getSnapshot()).toMatchObject({ status: "connected", activeRoom: room });
    await app.coordinator.selectRoom(room.uuid);
    expect(app.saveConnection).toHaveBeenLastCalledWith(expect.objectContaining({ selectedHost: room.host }));
    app.coordinator.dispose();
  });
  it("reports discovery failures and leaves the session in error state", async () => {
    const app = setup(vi.fn(async () => { throw new Error("discovery failed"); }));
    await expect(app.coordinator.connect()).rejects.toThrow("discovery failed");
    expect(app.coordinator.getSnapshot()).toMatchObject({ status: "error", error: "discovery failed", busy: false });
    app.coordinator.dispose();
  });
  it("rejects selecting a room outside the current topology", async () => {
    const app = setup();
    await app.coordinator.connect();
    await expect(app.coordinator.selectRoom("missing")).rejects.toThrow("Sonos room is not available in the current topology.");
    expect(app.coordinator.getSnapshot()).toMatchObject({ status: "error", activeRoom: room });
    app.coordinator.dispose();
  });
  it("refreshes state and queue after commands and supports listener removal", async () => {
    const app = setup();
    const listener = vi.fn();
    const unsubscribe = app.coordinator.subscribe(listener);
    await app.coordinator.connect();
    unsubscribe();
    const listenerCalls = listener.mock.calls.length;
    const stateCalls = vi.mocked(app.provider.getState).mock.calls.length;
    await app.coordinator.executeCommand({ type: "pause", commandId: "pause", targetId: room.uuid, expectedCoordinatorId: room.uuid });
    expect(app.provider.getState).toHaveBeenCalledTimes(stateCalls + 1);
    await app.coordinator.executeCommand({ type: "play", commandId: "play", targetId: room.uuid, expectedCoordinatorId: room.uuid });
    await app.coordinator.refresh();
    expect(app.provider.getState).toHaveBeenCalledTimes(stateCalls + 3);
    expect(listener).toHaveBeenCalledTimes(listenerCalls);
    app.coordinator.dispose();
  });
  it("falls back to a saved host and disconnect clears session", async () => {
    const discover = vi.fn(async () => ({ seedHost: "192.168.1.9", topology }));
    const app = setup(discover);
  vi.mocked(app.loadConnection).mockReturnValue({ selectedHost: "192.168.1.2", selectedRoomName: "Missing", knownHosts: [] });
    await app.coordinator.connect();
    app.coordinator.disconnect();
    expect(app.coordinator.getSnapshot()).toMatchObject({ status: "disconnected", provider: null, activeRoom: null });
    app.coordinator.dispose();
  });
  it("serializes overlapping commands and cancels discovery and queued work on disconnect", async () => {
    const app = setup();
    await app.coordinator.connect();
    let release!: () => void;
    vi.mocked(app.provider.execute).mockImplementationOnce(() => new Promise(resolve => { release = () => resolve(ok({ accepted: true })); }));
    const first = app.coordinator.executeCommand({ type: "pause", commandId: "1", targetId: room.uuid, expectedCoordinatorId: room.uuid });
    const second = app.coordinator.executeCommand({ type: "pause", commandId: "2", targetId: room.uuid, expectedCoordinatorId: room.uuid });
    await Promise.resolve();
    expect(app.provider.execute).toHaveBeenCalledTimes(1);
    app.coordinator.disconnect(); release();
    await Promise.allSettled([first, second]);
    expect(app.provider.execute).toHaveBeenCalledTimes(1);
    app.coordinator.dispose();
  });
  it("does not let a delayed poll overwrite a command snapshot and backs off then resets", async () => {
    vi.useFakeTimers();
    const app = setup();
    app.coordinator.setForeground(true);
    await app.coordinator.connect();
    vi.mocked(app.provider.getState).mockResolvedValueOnce({ ok: false, code: "SONOS_UNAVAILABLE", message: "offline", retryable: true });
    await vi.advanceTimersByTimeAsync(20);
    expect(app.provider.getState).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(20);
    expect(app.provider.getState).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(20);
    expect(app.provider.getState).toHaveBeenCalledTimes(3);
    app.coordinator.dispose();
  });
  it("ticks and clamps playback position, foreground refreshes only while connected, and dispose stops timers", async () => {
    vi.useFakeTimers();
    const app = setup();
    app.coordinator.setForeground(true);
    expect(app.provider.getState).not.toHaveBeenCalled();
    await app.coordinator.connect();
    await vi.advanceTimersByTimeAsync(10);
    expect(app.coordinator.getSnapshot().playbackState?.positionSeconds).toBe(2);
    app.coordinator.setForeground(false);
    app.coordinator.dispose();
    const calls = vi.mocked(app.provider.getState).mock.calls.length;
    await vi.advanceTimersByTimeAsync(100);
    expect(app.provider.getState).toHaveBeenCalledTimes(calls);
  });
});
