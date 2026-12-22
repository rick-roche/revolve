import type { PlaybackCommand, PlaybackProvider, PlaybackState, QueueSnapshot, Target } from "../contracts/providers";
import { loadSavedSonosConnection, saveSonosConnection } from "./sonos-connection-store";
import type { SavedSonosConnection } from "./sonos-connection-store";
import { discoverSonosHousehold } from "./sonos-discovery";
import { createSonosPlaybackProvider } from "../providers/sonos/sonos-playback-provider";
import type { SonosFetch } from "../providers/sonos/upnp-soap";
import type { SonosMember, SonosTopology } from "../providers/sonos/upnp-topology";
import { setActiveLibraryMode } from "../navigation/active-library-mode";

export interface SonosSessionSnapshot {
  status: "disconnected" | "connecting" | "connected" | "error";
  error: string | null;
  busy: boolean;
  topology: SonosTopology | null;
  activeRoom: SonosMember | null;
  targets: Target[];
  playbackState: PlaybackState | null;
  queue: QueueSnapshot | null;
  provider: PlaybackProvider | null;
}
export interface SonosSessionCoordinatorOptions {
  fetch?: SonosFetch;
  discover?: typeof discoverSonosHousehold;
  createProvider?: typeof createSonosPlaybackProvider;
  loadConnection?: () => SavedSonosConnection;
  saveConnection?: (connection: SavedSonosConnection) => void;
  onLibraryModeChange?: typeof setActiveLibraryMode;
  pollIntervalMs?: number;
  maxPollBackoffMs?: number;
  tickIntervalMs?: number;
}
export interface SonosSessionCoordinator {
  getSnapshot(): SonosSessionSnapshot;
  subscribe(listener: () => void): () => void;
  connect(manualHost?: string): Promise<void>;
  disconnect(): void;
  selectRoom(uuid: string): Promise<void>;
  refresh(): Promise<void>;
  executeCommand(command: PlaybackCommand): Promise<void>;
  setForeground(active: boolean): void;
  dispose(): void;
}
const defaultFetch = fetch as unknown as SonosFetch;
const failureText = (cause: unknown) => cause instanceof Error ? cause.message : "Sonos session operation failed.";
const initial = (): SonosSessionSnapshot => ({ status: "disconnected", error: null, busy: false, topology: null, activeRoom: null, targets: [], playbackState: null, queue: null, provider: null });

export function createSonosSessionCoordinator(options: SonosSessionCoordinatorOptions = {}): SonosSessionCoordinator {
  const discover = options.discover ?? discoverSonosHousehold;
  const createProvider = options.createProvider ?? createSonosPlaybackProvider;
  const fetchFn = options.fetch ?? defaultFetch;
  const loadConnection = options.loadConnection ?? loadSavedSonosConnection;
  const saveConnection = options.saveConnection ?? saveSonosConnection;
  const modeChange = options.onLibraryModeChange ?? setActiveLibraryMode;
  const pollInterval = options.pollIntervalMs;
  const maxBackoff = options.maxPollBackoffMs ?? 60000;
  const tickInterval = options.tickIntervalMs ?? 1000;
  let snapshot = initial();
  let generation = 0;
  let observations = 0;
  let operation: Promise<void> | null = null;
  let foreground = false;
  let disposed = false;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let tickTimer: ReturnType<typeof setInterval> | undefined;
  let failures = 0;
  const listeners = new Set<() => void>();
  const publish = (next: SonosSessionSnapshot) => { if (!disposed) { snapshot = next; listeners.forEach(listener => listener()); syncTimers(); } };
  const patch = (partial: Partial<SonosSessionSnapshot>) => publish({ ...snapshot, ...partial });
  const read = async (provider: PlaybackProvider, room: SonosMember, topology?: SonosTopology) => {
    const token = generation;
    const targetId = topology?.groups.find(group => group.members.some(member => member.uuid === room.uuid))?.coordinatorUuid ?? snapshot.topology?.groups.find(group => group.members.some(member => member.uuid === room.uuid))?.coordinatorUuid ?? room.uuid;
    const [targets, state, queue] = await Promise.all([provider.listTargets(), provider.getState(targetId), provider.getQueue(targetId)]);
    if (!targets.ok) throw new Error(targets.message);
    if (!state.ok) throw new Error(state.message);
    if (!queue.ok) throw new Error(queue.message);
    if (disposed || token !== generation) return;
    patch({ targets: targets.value, playbackState: state.value, queue: queue.value, ...(topology ? { topology } : {}) });
  };
  const readState = async (provider: PlaybackProvider, room: SonosMember) => {
    const token = generation;
    const targetId = snapshot.topology?.groups.find(group => group.members.some(member => member.uuid === room.uuid))?.coordinatorUuid ?? room.uuid;
    const state = await provider.getState(targetId);
    if (!state.ok) throw new Error(state.message);
    if (!disposed && token === generation) patch({ playbackState: state.value });
  };
  const guarded = (work: (token: number) => Promise<void>) => {
    observations++;
    const previous = operation;
    const token = generation;
    patch({ busy: true });
    let pending!: Promise<void>;
    pending = (async () => {
      try {
        if (previous) await previous.catch(() => undefined);
        if (disposed || token !== generation) throw new Error("Sonos session changed before the operation could run.");
        await work(token);
      } catch (cause) {
        if (!disposed && token === generation) patch({ error: failureText(cause), status: "error" });
        throw cause;
      } finally {
        if (operation === pending) { operation = null; if (!disposed && token === generation) patch({ busy: false }); }
      }
    })();
    operation = pending;
    return pending;
  };
  const syncTimers = () => {
    const shouldPoll = !disposed && foreground && snapshot.status === "connected";
    if (!shouldPoll) { if (pollTimer) clearTimeout(pollTimer); pollTimer = undefined; failures = 0; }
    else if (!pollTimer) pollTimer = setTimeout(poll, Math.min((pollInterval ?? (snapshot.playbackState?.status === "playing" || snapshot.playbackState?.status === "transitioning" ? 3000 : 10000)) * 2 ** failures, maxBackoff));
    const shouldTick = shouldPoll && snapshot.playbackState?.status === "playing";
    if (!shouldTick) { if (tickTimer) clearInterval(tickTimer); tickTimer = undefined; }
    else if (!tickTimer) tickTimer = setInterval(() => {
      const state = snapshot.playbackState;
      if (!state || state.status !== "playing") return;
      const next = (state.positionSeconds ?? 0) + 1;
      patch({ playbackState: { ...state, positionSeconds: state.durationSeconds != null && state.durationSeconds > 0 ? Math.min(next, state.durationSeconds) : next } });
    }, tickInterval);
  };
  const poll = async () => {
    pollTimer = undefined;
    const active = snapshot;
    if (active.status !== "connected" || !active.provider || !active.activeRoom || operation) { syncTimers(); return; }
    const token = generation; const observation = observations; const provider = active.provider; const room = active.activeRoom;
    try {
      const targetId = active.topology?.groups.find(group => group.members.some(member => member.uuid === room.uuid))?.coordinatorUuid ?? room.uuid;
      const [targets, state, queue] = await Promise.all([provider.listTargets(), provider.getState(targetId), provider.getQueue(targetId)]);
      if (!targets.ok || !state.ok || !queue.ok) failures++;
      else if (!disposed && token === generation && observation === observations && snapshot.status === "connected" && snapshot.provider === provider && snapshot.activeRoom?.uuid === room.uuid) { failures = 0; patch({ targets: targets.value, playbackState: state.value, queue: queue.value }); }
    } catch { failures++; }
    finally { syncTimers(); }
  };
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    connect: manualHost => guarded(async token => {
      patch({ status: "connecting", error: null });
      const saved = loadConnection();
      const result = await discover({ fetchFn, savedHosts: saved.knownHosts, ...(manualHost ? { manualHost } : {}) });
      const room = result.topology.visibleRooms.find(member => member.name === saved.selectedRoomName) ?? result.topology.visibleRooms[0];
      if (!room) throw new Error("No visible Sonos rooms were found.");
      const provider = createProvider({ seedHost: result.seedHost, fetchFn });
      if (disposed || token !== generation) return;
      patch({ topology: result.topology, activeRoom: room, provider });
      saveConnection({ selectedHost: room.host, selectedRoomName: room.name, knownHosts: [...new Set([room.host, result.seedHost, ...saved.knownHosts])] });
      modeChange("sonos");
      await read(provider, room, result.topology);
      if (!disposed && token === generation) patch({ status: "connected" });
    }),
    disconnect() { generation++; observations++; operation = null; patch({ ...initial() }); },
    selectRoom: uuid => guarded(async () => {
      const room = snapshot.topology?.visibleRooms.find(candidate => candidate.uuid === uuid);
      if (!snapshot.provider || !room) throw new Error("Sonos room is not available in the current topology.");
      saveConnection({ ...loadConnection(), selectedHost: room.host, selectedRoomName: room.name });
      patch({ activeRoom: room }); await read(snapshot.provider, room);
    }),
    refresh: () => !snapshot.provider || !snapshot.activeRoom || snapshot.status !== "connected" ? Promise.resolve() : guarded(() => read(snapshot.provider!, snapshot.activeRoom!)),
    executeCommand: command => guarded(async token => {
      const provider = snapshot.provider;
      if (!provider) throw new Error("Connect to Sonos before issuing playback commands.");
      const result = await provider.execute(command);
      if (disposed || token !== generation) throw new Error("Sonos session changed while the command was in progress; its outcome is unknown.");
      if (!result.ok) throw new Error(result.message);
      const room = snapshot.activeRoom;
      if (!room) throw new Error("No active Sonos room is selected.");
      const stateOnly = ["play", "pause", "stop", "next", "previous", "seek", "setVolume", "setMute", "setRepeat", "setShuffle"].includes(command.type);
      if (stateOnly) await readState(provider, room);
      else await read(provider, room);
    }),
    setForeground(active) { const changed = active !== foreground; foreground = active; if (changed && active && snapshot.status === "connected") void this.refresh().catch(() => undefined); syncTimers(); },
    dispose() { if (disposed) return; disposed = true; generation++; observations++; if (pollTimer) clearTimeout(pollTimer); if (tickTimer) clearInterval(tickTimer); pollTimer = undefined; tickTimer = undefined; listeners.clear(); operation = null; },
  };
}
