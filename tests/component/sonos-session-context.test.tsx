import React from "react";
import { act, render, waitFor } from "@testing-library/react-native";
import { AppState, Text } from "react-native";
import { SonosSessionProvider, useOptionalSonosActions, useOptionalSonosSelector, useSonosSession } from "../../src/application/sonos-session-context";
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

async function setup() {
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
    const currentSession = useSonosSession();
    React.useEffect(() => { session = currentSession; }, [currentSession]);
    return <Harness />;
  }
  const view = await render(<SonosSessionProvider autoConnect={false} discover={discover} createProvider={createProvider} loadConnection={loadConnection} saveConnection={saveConnection}><Capture /></SonosSessionProvider>);
  return { view, provider, discover, saveConnection, loadConnection, createProvider, get session() { return session!; } };
}

describe("SonosSessionProvider", () => {
  it("isolates selector and action consumers from playback position ticks", async () => {
    const previousAppState = AppState.currentState;
    jest.useFakeTimers();
    Object.defineProperty(AppState, "currentState", { configurable: true, value: "active" });
    const app = await setup();
    const selectedRender = jest.fn();
    const actionRender = jest.fn();
    function Consumers() {
      useOptionalSonosSelector(snapshot => snapshot.status, "disconnected");
      selectedRender();
      useOptionalSonosActions();
      actionRender();
      return null;
    }
    await app.view.rerender(<SonosSessionProvider autoConnect={false} discover={app.discover} createProvider={() => app.provider} loadConnection={app.loadConnection} saveConnection={app.saveConnection}><Consumers /></SonosSessionProvider>);
    await act(() => app.session.connect());
    const selectedBeforeTick = selectedRender.mock.calls.length;
    const actionsBeforeTick = actionRender.mock.calls.length;
    await act(async () => { await jest.advanceTimersByTimeAsync(3000); });
    expect(selectedRender).toHaveBeenCalledTimes(selectedBeforeTick);
    expect(actionRender).toHaveBeenCalledTimes(actionsBeforeTick);
    await app.view.unmount();
    jest.useRealTimers();
    Object.defineProperty(AppState, "currentState", { configurable: true, value: previousAppState });
  });

  it("automatically connects on mount by default", async () => {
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
    let session: ReturnType<typeof useSonosSession> | undefined;
    function CaptureAutoConnect() {
      const currentSession = useSonosSession();
      React.useEffect(() => { session = currentSession; }, [currentSession]);
      return <Harness />;
    }
    const view = await render(<SonosSessionProvider discover={discover} createProvider={() => provider} loadConnection={() => ({ selectedHost: null, selectedRoomName: null, knownHosts: [] })} saveConnection={jest.fn()}><CaptureAutoConnect /></SonosSessionProvider>);
    await waitFor(() => expect(session?.status).toBe("connected"));
    expect(discover).toHaveBeenCalledTimes(1);
    expect(session?.activeRoom).toEqual(room);
    expect(session?.playbackState).toEqual(state);
    await view.unmount();
  });

  it("handles an automatic connection failure without an unhandled rejection", async () => {
    let session: ReturnType<typeof useSonosSession> | undefined;
    function CaptureAutoConnect() {
      const currentSession = useSonosSession();
      React.useEffect(() => { session = currentSession; }, [currentSession]);
      return <Harness />;
    }
    const discover = jest.fn(async () => { throw new Error("offline"); });
    const view = await render(<SonosSessionProvider discover={discover} createProvider={() => { throw new Error("unreachable"); }} loadConnection={() => ({ selectedHost: null, selectedRoomName: null, knownHosts: [] })} saveConnection={jest.fn()}><CaptureAutoConnect /></SonosSessionProvider>);
    await waitFor(() => expect(session?.status).toBe("error"));
    expect(session?.error).toBe("offline");
    expect(discover).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it("starts disconnected", async () => {
    const { view } = await setup();
    expect(view.getByText("disconnected|-|0|-|-")).toBeTruthy();
  });

  it("connects and exposes the selected room and authoritative playback data", async () => {
    const app = await setup();
    await act(() => app.session.connect());
    expect(app.session.status).toBe("connected");
    expect(app.session.activeRoom).toEqual(room);
    expect(app.session.targets).toEqual(targets);
    expect(app.session.playbackState).toEqual(state);
    expect(app.session.queue).toEqual(queue);
  });

  it("persists the selected room host rather than the discovery seed host", async () => {
    const otherRoom = { ...room, host: "192.168.1.3" };
    const app = await setup();
    app.discover.mockResolvedValue({ seedHost: room.host, topology: { groups: [], visibleRooms: [otherRoom] } });

    await act(() => app.session.connect());

    expect(app.saveConnection).toHaveBeenCalledWith({
      selectedHost: otherRoom.host,
      selectedRoomName: otherRoom.name,
      knownHosts: [otherRoom.host, room.host],
    });
  });

  it("executes commands and refreshes playback data", async () => {
    const app = await setup();
    await act(() => app.session.connect());
    await act(() => app.session.executeCommand({ type: "pause", commandId: "cmd", targetId: room.uuid, expectedCoordinatorId: room.uuid }));
    expect(app.provider.execute).toHaveBeenCalledTimes(1);
    expect(app.provider.getState).toHaveBeenCalledTimes(2);
    expect(app.provider.getQueue).toHaveBeenCalledTimes(1);
  });

  it("executes overlapping commands separately in order", async () => {
    const app = await setup();
    await act(() => app.session.connect());
    let release!: () => void;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    jest.mocked(app.provider.execute).mockImplementationOnce(async () => { await blocked; return ok({ accepted: true }); });
    const base = { targetId: room.uuid, expectedCoordinatorId: room.uuid };
    await act(async () => {
      const first = app.session.executeCommand({ ...base, type: "next", commandId: "next" });
      const second = app.session.executeCommand({ ...base, type: "pause", commandId: "pause" });
      release();
      await Promise.all([first, second]);
    });
    expect(jest.mocked(app.provider.execute).mock.calls.map(([command]) => command.type)).toEqual(["next", "pause"]);
  });

  it("does not reconnect when discovery finishes after disconnect", async () => {
    const app = await setup();
    let release!: (value: { seedHost: string; topology: typeof topology }) => void;
    app.discover.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    await act(async () => {
      const connecting = app.session.connect();
      app.session.disconnect();
      release({ seedHost: room.host, topology });
      await connecting;
    });
    expect(app.session.status).toBe("disconnected");
    expect(app.session.provider).toBeNull();
    expect(app.saveConnection).not.toHaveBeenCalled();
  });

  it("does not run queued commands after disconnect", async () => {
    const app = await setup();
    await act(() => app.session.connect());
    let release!: () => void;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    jest.mocked(app.provider.execute).mockImplementationOnce(async () => { await blocked; return ok({ accepted: true }); });
    const base = { targetId: room.uuid, expectedCoordinatorId: room.uuid };
    await act(async () => {
      const first = app.session.executeCommand({ ...base, type: "next", commandId: "next" });
      const second = app.session.executeCommand({ ...base, type: "pause", commandId: "pause" });
      const settled = Promise.allSettled([first, second]);
      app.session.disconnect();
      release();
      await settled;
    });
    expect(app.provider.execute).toHaveBeenCalledTimes(1);
    expect(app.session.status).toBe("disconnected");
    expect(app.session.playbackState).toBeNull();
  });

  it("refreshes on foreground only while connected", async () => {
    const addListener = jest.spyOn(AppState, "addEventListener");
    let listener: ((state: string) => void) | undefined;
    addListener.mockImplementation(((_event: string, callback: (state: string) => void) => {
      listener = callback;
      return { remove: jest.fn() };
    }) as typeof AppState.addEventListener);
    const app = await setup();
    await act(() => app.session.connect());
    await act(async () => listener?.("active"));
    await waitFor(() => expect(app.provider.getState).toHaveBeenCalledTimes(2));
    await act(() => app.session.disconnect());
    await act(async () => listener?.("active"));
    expect(app.provider.getState).toHaveBeenCalledTimes(2);
    addListener.mockRestore();
  });

  it("disconnects and clears session data", async () => {
    const app = await setup();
    await act(() => app.session.connect());
    await act(() => app.session.disconnect());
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
    const app = await setup();
    await act(() => app.session.connect());
    await act(async () => { await jest.advanceTimersByTimeAsync(3000); });
    expect(app.provider.getState).toHaveBeenCalledTimes(2);
    expect(app.session.busy).toBe(false);
    await act(() => listener?.("background"));
    await act(async () => { await jest.advanceTimersByTimeAsync(3000); });
    expect(app.provider.getState).toHaveBeenCalledTimes(2);
    await app.view.unmount();
    addListener.mockRestore();
    jest.useRealTimers();
  });

  it("does not let a delayed poll overwrite a newer command snapshot", async () => {
    jest.useFakeTimers();
    Object.defineProperty(AppState, "currentState", { configurable: true, value: "active" });
    const app = await setup();
    await act(() => app.session.connect());
    let release!: (value: ReturnType<typeof ok<typeof state>>) => void;
    jest.mocked(app.provider.getState).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    await act(async () => { await jest.advanceTimersByTimeAsync(3000); });
    jest.mocked(app.provider.getState).mockResolvedValueOnce(ok({ ...state, status: "paused" }));
    await act(() => app.session.executeCommand({ type: "pause", commandId: "pause", targetId: room.uuid, expectedCoordinatorId: room.uuid }));
    await act(async () => { release(ok(state)); });
    expect(app.session.playbackState?.status).toBe("paused");
    await app.view.unmount();
    jest.useRealTimers();
  });

  it("backs off after a failed poll and resumes normal polling after recovery", async () => {
    jest.useFakeTimers();
    Object.defineProperty(AppState, "currentState", { configurable: true, value: "active" });
    const app = await setup();
    await act(() => app.session.connect());
    jest.mocked(app.provider.getState).mockResolvedValueOnce({ ok: false, code: "SONOS_UNAVAILABLE", message: "offline", retryable: true });
    await act(async () => { await jest.advanceTimersByTimeAsync(3000); });
    expect(app.provider.getState).toHaveBeenCalledTimes(2);
    await act(async () => { await jest.advanceTimersByTimeAsync(3000); });
    expect(app.provider.getState).toHaveBeenCalledTimes(2);
    await act(async () => { await jest.advanceTimersByTimeAsync(3000); });
    expect(app.provider.getState).toHaveBeenCalledTimes(3);
    await act(async () => { await jest.advanceTimersByTimeAsync(3000); });
    expect(app.provider.getState).toHaveBeenCalledTimes(4);
    await app.view.unmount();
    jest.useRealTimers();
  });

  it("advances playback position while playing and clamps it to duration", async () => {
    jest.useFakeTimers();
    Object.defineProperty(AppState, "currentState", { configurable: true, value: "active" });
    const app = await setup();
    app.provider.getState = jest.fn(async () => ok({ ...state, positionSeconds: 4, durationSeconds: 5 }));
    await act(() => app.session.connect());
    await act(async () => { await jest.advanceTimersByTimeAsync(1000); });
    await act(async () => { await jest.advanceTimersByTimeAsync(1000); });
    expect(app.session.playbackState?.positionSeconds).toBe(5);
    await app.view.unmount();
    jest.useRealTimers();
  });

  it("preserves the connected session and playback state after a transient poll failure", async () => {
    jest.useFakeTimers();
    Object.defineProperty(AppState, "currentState", { configurable: true, value: "active" });
    const app = await setup();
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
