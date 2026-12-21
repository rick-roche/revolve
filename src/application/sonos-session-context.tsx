import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import type { PlaybackCommand, PlaybackProvider, PlaybackState, QueueSnapshot, Target } from "../contracts/providers";
import type { SavedSonosConnection } from "./sonos-connection-store";
import { loadSavedSonosConnection, saveSonosConnection } from "./sonos-connection-store";
import { discoverSonosHousehold } from "./sonos-discovery";
import type { SonosTopology, SonosMember } from "../providers/sonos/upnp-topology";
import { createSonosPlaybackProvider } from "../providers/sonos/sonos-playback-provider";
import type { SonosFetch } from "../providers/sonos/upnp-soap";
import { setActiveLibraryMode } from "../navigation/active-library-mode";

export interface SonosSession {
  status: "disconnected" | "connecting" | "connected" | "error";
  error: string | null;
  busy: boolean;
  topology: SonosTopology | null;
  targets: Target[];
  activeRoom: SonosMember | null;
  playbackState: PlaybackState | null;
  queue: QueueSnapshot | null;
  provider: PlaybackProvider | null;
  connect(manualHost?: string): Promise<void>;
  disconnect(): void;
  selectRoom(roomUuid: string): Promise<void>;
  refresh(): Promise<void>;
  executeCommand(command: PlaybackCommand): Promise<void>;
}

type Dependencies = {
  discover?: typeof discoverSonosHousehold;
  createProvider?: typeof createSonosPlaybackProvider;
  fetchFn?: SonosFetch;
  loadConnection?: () => SavedSonosConnection;
  saveConnection?: (connection: SavedSonosConnection) => void;
};

const Context = createContext<SonosSession | null>(null);
const defaultFetch = fetch as unknown as SonosFetch;
const errorText = (error: unknown) => error instanceof Error ? error.message : "Sonos session operation failed.";

export function SonosSessionProvider({ children, discover = discoverSonosHousehold, createProvider = createSonosPlaybackProvider, fetchFn = defaultFetch, loadConnection = loadSavedSonosConnection, saveConnection: persist = saveSonosConnection }: React.PropsWithChildren<Dependencies>) {
  const [status, setStatus] = useState<SonosSession["status"]>("disconnected");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [topology, setTopology] = useState<SonosTopology | null>(null);
  const [targets, setTargets] = useState<Target[]>([]);
  const [activeRoom, setActiveRoom] = useState<SonosMember | null>(null);
  const [playbackState, setPlaybackState] = useState<PlaybackState | null>(null);
  const [queue, setQueue] = useState<QueueSnapshot | null>(null);
  const [provider, setProvider] = useState<PlaybackProvider | null>(null);
  const [appActive, setAppActive] = useState(AppState.currentState === "active");
  const mounted = useRef(true);
  const generation = useRef(0);
  const operation = useRef<Promise<void> | null>(null);
  const current = useRef({ provider, activeRoom, topology, status });
  current.current = { provider, activeRoom, topology, status };
  const liveState = useRef(playbackState);
  liveState.current = playbackState;
  useEffect(() => () => { mounted.current = false; generation.current++; }, []);

  const guarded = useCallback(async (work: () => Promise<void>) => {
    if (operation.current) return operation.current;
    const token = generation.current;
    setBusy(true);
    const pending = (async () => {
      try { await work(); }
      catch (cause) {
        const message = errorText(cause);
        if (mounted.current && token === generation.current) { setError(message); setStatus("error"); }
        throw cause;
      } finally {
        if (mounted.current && token === generation.current) setBusy(false);
        operation.current = null;
      }
    })();
    operation.current = pending;
    return pending;
  }, []);

  const readActive = useCallback(async (activeProvider: PlaybackProvider, room: SonosMember, nextTopology?: SonosTopology) => {
    const targetId = nextTopology?.groups.find(group => group.members.some(member => member.uuid === room.uuid))?.coordinatorUuid
      ?? current.current.topology?.groups.find(group => group.members.some(member => member.uuid === room.uuid))?.coordinatorUuid
      ?? room.uuid;
    const [targetResult, stateResult, queueResult] = await Promise.all([
      activeProvider.listTargets(), activeProvider.getState(targetId), activeProvider.getQueue(targetId),
    ]);
    if (!targetResult.ok) throw new Error(targetResult.message);
    if (!stateResult.ok) throw new Error(stateResult.message);
    if (!queueResult.ok) throw new Error(queueResult.message);
    if (!mounted.current) return;
    setTargets(targetResult.value);
    setPlaybackState(stateResult.value);
    setQueue(queueResult.value);
    if (nextTopology) setTopology(nextTopology);
  }, []);

  const refresh = useCallback(() => {
    const active = current.current;
    if (!active.provider || !active.activeRoom || active.status !== "connected") return Promise.resolve();
    return guarded(() => readActive(active.provider!, active.activeRoom!));
  }, [guarded, readActive]);

  const connect = useCallback((manualHost?: string) => guarded(async () => {
    if (mounted.current) { setStatus("connecting"); setError(null); }
    const saved = loadConnection();
    const result = await discover({ fetchFn, savedHosts: saved.knownHosts, ...(manualHost ? { manualHost } : {}) });
    const room = result.topology.visibleRooms.find(member => member.name === saved.selectedRoomName)
      ?? result.topology.visibleRooms[0];
    if (!room) throw new Error("No visible Sonos rooms were found.");
    const nextProvider = createProvider({ seedHost: result.seedHost, fetchFn });
    const targetId = result.topology.groups.find(group => group.members.some(member => member.uuid === room.uuid))?.coordinatorUuid ?? room.uuid;
    if (!mounted.current) return;
    setTopology(result.topology);
    setActiveRoom(room);
    setProvider(nextProvider);
    persist({ selectedHost: room.host, selectedRoomName: room.name, knownHosts: [...new Set([room.host, result.seedHost, ...saved.knownHosts])] });
    setActiveLibraryMode("sonos");
    const [targetResult, stateResult, queueResult] = await Promise.all([nextProvider.listTargets(), nextProvider.getState(targetId), nextProvider.getQueue(targetId)]);
    if (!targetResult.ok) throw new Error(targetResult.message);
    if (!stateResult.ok) throw new Error(stateResult.message);
    if (!queueResult.ok) throw new Error(queueResult.message);
    if (!mounted.current) return;
    setTargets(targetResult.value);
    setPlaybackState(stateResult.value);
    setQueue(queueResult.value);
    setStatus("connected");
  }), [createProvider, discover, fetchFn, guarded, loadConnection, persist]);

  const disconnect = useCallback(() => {
    generation.current++;
    operation.current = null;
    setStatus("disconnected"); setError(null); setBusy(false); setTopology(null); setTargets([]);
    setActiveRoom(null); setPlaybackState(null); setQueue(null); setProvider(null);
  }, []);

  const selectRoom = useCallback((roomUuid: string) => guarded(async () => {
    const active = current.current;
    const room = active.topology?.visibleRooms.find(candidate => candidate.uuid === roomUuid);
    if (!active.provider || !room) throw new Error("Sonos room is not available in the current topology.");
    persist({ ...loadConnection(), selectedHost: room.host, selectedRoomName: room.name });
    setActiveRoom(room);
    await readActive(active.provider, room);
  }), [guarded, loadConnection, persist, readActive]);

  const executeCommand = useCallback((command: PlaybackCommand) => guarded(async () => {
    const activeProvider = current.current.provider;
    if (!activeProvider) throw new Error("Connect to Sonos before issuing playback commands.");
    const result = await activeProvider.execute(command);
    if (!result.ok) throw new Error(result.message);
    const room = current.current.activeRoom;
    if (!room) throw new Error("No active Sonos room is selected.");
    await readActive(activeProvider, room);
  }), [guarded, readActive]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", next => {
      setAppActive(next === "active");
      if (next === "active" && current.current.status === "connected") void refresh().catch(() => undefined);
    });
    return () => subscription?.remove();
  }, [refresh]);

  useEffect(() => {
    if (status !== "connected" || !appActive) return;
    const timer = setInterval(() => {
      const active = current.current;
      if (active.status !== "connected" || !active.provider || !active.activeRoom || operation.current) return;
      const token = generation.current;
      const room = active.activeRoom;
      const activeProvider = active.provider;
      void (async () => {
        try {
          const targetId = active.topology?.groups.find(group => group.members.some(member => member.uuid === room.uuid))?.coordinatorUuid ?? room.uuid;
          const [targetResult, stateResult, queueResult] = await Promise.all([
            activeProvider.listTargets(), activeProvider.getState(targetId), activeProvider.getQueue(targetId),
          ]);
          if (!targetResult.ok || !stateResult.ok || !queueResult.ok) return;
          const latest = current.current;
          if (!mounted.current || token !== generation.current || latest.status !== "connected" || latest.provider !== activeProvider || latest.activeRoom?.uuid !== room.uuid) return;
          setTargets(targetResult.value);
          setPlaybackState(stateResult.value);
          setQueue(queueResult.value);
        } catch {
          // A transient background poll failure must not disturb the current session.
        }
      })();
    }, liveState.current?.status === "playing" || liveState.current?.status === "transitioning" ? 3000 : 10000);
    return () => clearInterval(timer);
  }, [status, appActive, playbackState?.status, provider, activeRoom]);

  useEffect(() => {
    if (status !== "connected" || !appActive || playbackState?.status !== "playing") return;
    const timer = setInterval(() => {
      setPlaybackState(previous => {
        if (!previous || previous.status !== "playing") return previous;
        const elapsedSeconds = previous.positionSeconds ?? 0;
        const next = elapsedSeconds + 1;
        return { ...previous, positionSeconds: previous.durationSeconds != null && previous.durationSeconds > 0 ? Math.min(next, previous.durationSeconds) : next };
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [status, appActive, playbackState?.status]);

  return <Context.Provider value={{ status, error, busy, topology, targets, activeRoom, playbackState, queue, provider, connect, disconnect, selectRoom, refresh, executeCommand }}>{children}</Context.Provider>;
}

export function useSonosSession(): SonosSession {
  const session = useContext(Context);
  if (!session) throw new Error("useSonosSession must be used within SonosSessionProvider.");
  return session;
}

export function useOptionalSonosSession(): SonosSession | null {
  return useContext(Context);
}
