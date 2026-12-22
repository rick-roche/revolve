import React, { createContext, useContext, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import type { PlaybackCommand, PlaybackProvider, PlaybackState, QueueSnapshot, Target } from "../contracts/providers";
import type { SavedSonosConnection } from "./sonos-connection-store";
import { loadSavedSonosConnection, saveSonosConnection } from "./sonos-connection-store";
import { discoverSonosHousehold } from "./sonos-discovery";
import type { SonosMember, SonosTopology } from "../providers/sonos/upnp-topology";
import { createSonosPlaybackProvider } from "../providers/sonos/sonos-playback-provider";
import type { SonosFetch } from "../providers/sonos/upnp-soap";
import { createSonosSessionCoordinator } from "./sonos-session-coordinator";
import type { SonosSessionSnapshot } from "./sonos-session-coordinator";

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
type Dependencies = { autoConnect?: boolean; discover?: typeof discoverSonosHousehold; createProvider?: typeof createSonosPlaybackProvider; fetchFn?: SonosFetch; loadConnection?: () => SavedSonosConnection; saveConnection?: (connection: SavedSonosConnection) => void };
const Context = createContext<SonosSession | null>(null);
const CoordinatorContext = createContext<ReturnType<typeof createSonosSessionCoordinator> | null>(null);
const defaultFetch = fetch as unknown as SonosFetch;
export function SonosSessionProvider({ children, autoConnect = true, discover, createProvider, fetchFn = defaultFetch, loadConnection, saveConnection: persist }: React.PropsWithChildren<Dependencies>) {
  const coordinatorRef = useRef<ReturnType<typeof createSonosSessionCoordinator> | null>(null);
  if (!coordinatorRef.current) coordinatorRef.current = createSonosSessionCoordinator({ ...(discover ? { discover } : {}), ...(createProvider ? { createProvider } : {}), fetch: fetchFn, loadConnection: loadConnection ?? loadSavedSonosConnection, saveConnection: persist ?? saveSonosConnection });
  const coordinator = coordinatorRef.current;
  const snapshot = useSyncExternalStore(coordinator.subscribe, coordinator.getSnapshot, coordinator.getSnapshot);
  useEffect(() => {
    coordinator.setForeground(AppState.currentState === "active");
    const subscription = AppState.addEventListener("change", state => coordinator.setForeground(state === "active"));
    if (autoConnect) void coordinator.connect().catch(() => undefined);
    return () => { subscription?.remove(); coordinator.dispose(); };
  }, [autoConnect, coordinator]);
  const session = useMemo<SonosSession>(() => ({ ...snapshot, connect: coordinator.connect, disconnect: coordinator.disconnect, selectRoom: coordinator.selectRoom, refresh: coordinator.refresh, executeCommand: coordinator.executeCommand }), [snapshot, coordinator]);
  return <CoordinatorContext.Provider value={coordinator}><Context.Provider value={session}>{children}</Context.Provider></CoordinatorContext.Provider>;
}
export function useSonosSession(): SonosSession {
  const session = useContext(Context);
  if (!session) throw new Error("useSonosSession must be used within SonosSessionProvider.");
  return session;
}
export function useOptionalSonosSession(): SonosSession | null { return useContext(Context); }
export function useOptionalSonosActions(): Pick<SonosSession, "connect" | "disconnect" | "selectRoom" | "refresh" | "executeCommand"> | null {
  const coordinator = useContext(CoordinatorContext);
  return useMemo(() => coordinator ? ({
    connect: coordinator.connect,
    disconnect: coordinator.disconnect,
    selectRoom: coordinator.selectRoom,
    refresh: coordinator.refresh,
    executeCommand: coordinator.executeCommand,
  }) : null, [coordinator]);
}
const noopSubscribe = () => () => {};
export function useOptionalSonosSelector<T>(selector: (snapshot: SonosSessionSnapshot) => T, fallback: T): T {
  const coordinator = useContext(CoordinatorContext);
  const getSelected = useMemo(() => coordinator ? () => selector(coordinator.getSnapshot()) : () => fallback, [coordinator, selector, fallback]);
  return useSyncExternalStore(coordinator?.subscribe ?? noopSubscribe, getSelected, getSelected);
}
