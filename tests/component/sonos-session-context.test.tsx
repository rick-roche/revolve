import React from "react";
import { act, render, waitFor } from "@testing-library/react-native";
import { AppState, Text } from "react-native";
import { SonosSessionProvider, useSonosSession } from "../../src/application/sonos-session-context";
import type { PlaybackProvider } from "../../src/contracts/providers";
jest.mock("../../src/application/sonos-connection-store", () => ({
  loadSavedSonosConnection: jest.fn(),
  saveSonosConnection: jest.fn(),
}));

const room = { uuid: "room-1", name: "Living Room", host: "192.168.1.2", groupId: "group-1", isCoordinator: true, hasBondedSatellites: false };
const topology = { groups: [], visibleRooms: [room] };
const targets = [{ id: room.uuid, name: room.name, coordinatorId: room.uuid, roomIds: [room.uuid], capabilities: {} }];
const state = { targetId: room.uuid, status: "playing" as const, observedAt: "2026-01-01T00:00:00.000Z", source: "local" as const };
const queue = { targetId: room.uuid, revision: "1", items: [], observedAt: "2026-01-01T00:00:00.000Z" };
const ok = <T,>(value: T) => ({ ok: true as const, value });

function Harness() {
  const session = useSonosSession();
  return <Text>{session.status}|{session.activeRoom?.name ?? "-"}|{session.targets.length}|{session.playbackState?.status ?? "-"}|{session.queue?.revision ?? "-"}</Text>;
}

function setup() {
  const provider: PlaybackProvider = {
    getCapabilities: jest.fn(async () => ok({})),
    reconnect: jest.fn(async () => ok(undefined)),
    listTargets: jest.fn(async () => ok(targets)),
    getState: jest.fn(async () => ok(state)),
    getQueue: jest.fn(async () => ok(queue)),
    execute: jest.fn(async () => ok({ accepted: true })),
    observe: jest.fn(() => (async function* () {})()),
  };
  const discover = jest.fn(async () => ({ seedHost: room.host, topology }));
  const saveConnection = jest.fn();
  const loadConnection = jest.fn(() => ({ selectedHost: null, selectedRoomName: null, knownHosts: [] }));
  const createProvider = jest.fn(() => provider);
  let session: ReturnType<typeof useSonosSession> | undefined;
  function Capture() {
    session = useSonosSession();
    return <Harness />;
  }
  const view = render(<SonosSessionProvider discover={discover} createProvider={createProvider} loadConnection={loadConnection} saveConnection={saveConnection}><Capture /></SonosSessionProvider>);
  return { view, provider, discover, saveConnection, loadConnection, createProvider, get session() { return session!; } };
}

describe("SonosSessionProvider", () => {
  it("starts disconnected", () => {
    const { view } = setup();
    expect(view.getByText("disconnected|-|0|-|-")).toBeTruthy();
  });

  it("connects and exposes the selected room and authoritative playback data", async () => {
    const app = setup();
    await act(() => app.session.connect());
    expect(app.session.status).toBe("connected");
    expect(app.session.activeRoom).toEqual(room);
    expect(app.session.targets).toEqual(targets);
    expect(app.session.playbackState).toEqual(state);
    expect(app.session.queue).toEqual(queue);
  });

  it("persists the selected room host rather than the discovery seed host", async () => {
    const otherRoom = { ...room, host: "192.168.1.3" };
    const app = setup();
    app.discover.mockResolvedValue({ seedHost: room.host, topology: { groups: [], visibleRooms: [otherRoom] } });

    await act(() => app.session.connect());

    expect(app.saveConnection).toHaveBeenCalledWith({
      selectedHost: otherRoom.host,
      selectedRoomName: otherRoom.name,
      knownHosts: [otherRoom.host, room.host],
    });
  });

  it("executes commands and refreshes playback data", async () => {
    const app = setup();
    await act(() => app.session.connect());
    await act(() => app.session.executeCommand({ type: "pause", commandId: "cmd", targetId: room.uuid, expectedCoordinatorId: room.uuid }));
    expect(app.provider.execute).toHaveBeenCalledTimes(1);
    expect(app.provider.getState).toHaveBeenCalledTimes(2);
    expect(app.provider.getQueue).toHaveBeenCalledTimes(2);
  });

  it("refreshes on foreground only while connected", async () => {
    const addListener = jest.spyOn(AppState, "addEventListener");
    let listener: ((state: string) => void) | undefined;
    addListener.mockImplementation(((_event: string, callback: (state: string) => void) => {
      listener = callback;
      return { remove: jest.fn() };
    }) as typeof AppState.addEventListener);
    const app = setup();
    await act(() => app.session.connect());
    await act(async () => listener?.("active"));
    await waitFor(() => expect(app.provider.getState).toHaveBeenCalledTimes(2));
    act(() => app.session.disconnect());
    await act(async () => listener?.("active"));
    expect(app.provider.getState).toHaveBeenCalledTimes(2);
    addListener.mockRestore();
  });

  it("disconnects and clears session data", async () => {
    const app = setup();
    await act(() => app.session.connect());
    act(() => app.session.disconnect());
    expect(app.session.status).toBe("disconnected");
    expect(app.session.activeRoom).toBeNull();
    expect(app.session.targets).toEqual([]);
    expect(app.session.playbackState).toBeNull();
    expect(app.session.queue).toBeNull();
  });

  it("quietly polls while foregrounded and stops when backgrounded", async () => {
    jest.useFakeTimers();
    Object.defineProperty(AppState, "currentState", { configurable: true, value: "active" });
    let listener: ((state: string) => void) | undefined;
    const addListener = jest.spyOn(AppState, "addEventListener").mockImplementation(((_event: string, callback: (state: string) => void) => {
      listener = callback;
      return { remove: jest.fn() };
    }) as typeof AppState.addEventListener);
    const app = setup();
    await act(() => app.session.connect());
    await act(async () => { await jest.advanceTimersByTimeAsync(3000); });
    expect(app.provider.getState).toHaveBeenCalledTimes(2);
    expect(app.session.busy).toBe(false);
    act(() => listener?.("background"));
    await act(async () => { await jest.advanceTimersByTimeAsync(3000); });
    expect(app.provider.getState).toHaveBeenCalledTimes(2);
    app.view.unmount();
    addListener.mockRestore();
    jest.useRealTimers();
  });

  it("advances playback position while playing and clamps it to duration", async () => {
    jest.useFakeTimers();
    Object.defineProperty(AppState, "currentState", { configurable: true, value: "active" });
    const app = setup();
    app.provider.getState = jest.fn(async () => ok({ ...state, positionSeconds: 4, durationSeconds: 5 }));
    await act(() => app.session.connect());
    await act(async () => { await jest.advanceTimersByTimeAsync(1000); });
    await act(async () => { await jest.advanceTimersByTimeAsync(1000); });
    expect(app.session.playbackState?.positionSeconds).toBe(5);
    app.view.unmount();
    jest.useRealTimers();
  });

  it("preserves the connected session and playback state after a transient poll failure", async () => {
    jest.useFakeTimers();
    Object.defineProperty(AppState, "currentState", { configurable: true, value: "active" });
    const app = setup();
    app.provider.getState = jest.fn(async () => ok({ ...state, status: "paused" }));
    await act(() => app.session.connect());
    const connectedState = app.session.playbackState;
    app.provider.getState = jest.fn(async () => { throw new Error("temporary network failure"); });

    await act(async () => { await jest.advanceTimersByTimeAsync(10000); });

    expect(app.session.status).toBe("connected");
    expect(app.session.playbackState).toBe(connectedState);
    app.view.unmount();
    jest.useRealTimers();
  });
});
