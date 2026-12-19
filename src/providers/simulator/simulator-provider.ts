import type { Result, SeededRandom } from "../../contracts/common";
import type { MusicLibraryProvider, PlaybackCommand, PlaybackEvent, PlaybackProvider, PlaybackState, QueueSnapshot, Target } from "../../contracts/providers";
import { generateCatalogue } from "./fixtures";

const ok = <T,>(value: T): Result<T> => ({ ok: true, value });
const err = (code: "PERMISSION_DENIED" | "SONOS_UNAVAILABLE" | "ROOM_NOT_FOUND" | "TARGET_CHANGED" | "QUEUE_CONFLICT" | "ITEM_UNAVAILABLE" | "SYNC_INCOMPLETE", message: string) => ({ ok: false as const, code, message, retryable: code === "SONOS_UNAVAILABLE" });
type Fault = "timeout" | "permission" | "incomplete-page" | "unavailable";

/** In-memory simulator only. It never connects to LAN devices or emits audio. */
export class SimulatorProvider implements MusicLibraryProvider, PlaybackProvider {
  readonly catalogue;
  private faults = new Set<Fault>();
  private online = true;
  private readonly targets: Target[];
  private readonly queues = new Map<string, QueueSnapshot>();
  private readonly states = new Map<string, PlaybackState>();
  private listeners = new Set<(event: PlaybackEvent) => void>();
  private occurrence = 0;
  private incompleteSnapshots = new Set<string>();
  private readonly volumes = new Map<string, number>();
  private readonly muted = new Map<string, boolean>();
  private readonly repeat = new Map<string, "off" | "one" | "all">();
  private readonly shuffle = new Map<string, boolean>();
  private waiters = new Set<() => void>();
  constructor(options: { random: SeededRandom; count?: number } ) {
    this.catalogue = generateCatalogue(options);
    this.targets = ["Living Room", "Kitchen", "Study", "Bedroom"].map((name, i) => ({ id: `sim-room-${i}`, name, coordinatorId: `sim-room-${i}`, roomIds: [`sim-room-${i}`], capabilities: Object.fromEntries(["play", "pause", "seek", "skip", "volume"].map(capability => [capability, { status: "supported" as const }])) }));
    this.targets.forEach(target => {
      this.queues.set(target.id, { targetId: target.id, revision: "0", items: [], observedAt: new Date(0).toISOString() });
      this.volumes.set(target.id, 35);
      this.states.set(target.id, { targetId: target.id, status: "stopped", observedAt: new Date(0).toISOString(), source: "unknown", volume: 35 });
    });
  }
  injectFault(fault: Fault): void { this.faults.add(fault); }
  simulateDisconnect(): void { this.online = false; }
  simulateReconnect(): void { this.online = true; this.emit({ type: "playback" }); }
  simulateExternalChange(targetId: string, change: { type: "skip" | "volume" | "queue" | "coordinator"; value?: number }): void {
    const queue = this.queues.get(targetId);
    if (!queue) return;
    if (change.type === "skip" && queue.items.length) this.queues.set(targetId, { ...queue, currentOccurrenceId: queue.items[1]?.occurrenceId ?? queue.items[0]!.occurrenceId });
    if (change.type === "queue") this.queues.set(targetId, { ...queue, revision: String(Number(queue.revision) + 1) });
    if (change.type === "skip") this.states.set(targetId, { ...this.states.get(targetId)!, status: "playing", source: "external" });
    if (change.type === "volume" && change.value !== undefined) {
      const volume = Math.max(0, Math.min(100, change.value));
      this.volumes.set(targetId, volume);
      this.states.set(targetId, { ...this.states.get(targetId)!, volume });
    }
    if (change.type === "coordinator" && change.value !== undefined) {
      const group = this.targets.find(t => t.id === targetId)?.roomIds ?? [targetId];
      for (const id of group) {
        const target = this.targets.find(t => t.id === id);
        if (target) target.coordinatorId = String(change.value);
      }
    }
    this.emit({ type: change.type === "queue" ? "queue" : change.type === "coordinator" ? "topology" : "playback", targetId });
  }
  private emit(event: PlaybackEvent): void {
    for (const listener of this.listeners) listener(event);
    for (const wake of this.waiters) wake();
    this.waiters.clear();
  }
  private failure<T>(): Result<T> | null {
    if (this.faults.delete("permission")) return err("PERMISSION_DENIED", "Simulator permission denied");
    if (!this.online || this.faults.delete("unavailable")) return err("SONOS_UNAVAILABLE", "Simulator unavailable");
    return null;
  }
  async getCapabilities(targetId?: string) {
    return targetId && !this.targets.some(t => t.id === targetId)
      ? err("ROOM_NOT_FOUND", "Unknown target")
      : ok({ catalogue: { status: "supported" as const }, playback: { status: "supported" as const } });
  }
  async connect() { return ok({ householdId: "sim-household" }); }
  async getSnapshot() { return ok({ token: "sim-snapshot-1" }); }
  async fetchPage(token: string, cursor: string | null, limit: number) {
    if (token !== "sim-snapshot-1" || !Number.isSafeInteger(limit) || limit <= 0) return err("SYNC_INCOMPLETE", "Invalid snapshot token or page size");
    if (this.faults.delete("incomplete-page")) {
      this.incompleteSnapshots.add(token);
      return ok({ items: [], nextCursor: null, total: this.catalogue.tracks.length - 1 });
    }
    const offset = cursor ? Number(cursor) : 0;
    if (!Number.isSafeInteger(offset) || offset < 0) return err("SYNC_INCOMPLETE", "Invalid cursor");
    const items = this.catalogue.tracks.slice(offset, offset + limit);
    const next = offset + items.length;
    return ok({ items, nextCursor: next < this.catalogue.tracks.length ? String(next) : null, total: this.catalogue.tracks.length });
  }
  async validateCatalogue(token: string) { return token === "sim-snapshot-1" && !this.incompleteSnapshots.has(token) ? ok({ complete: true }) : err("SYNC_INCOMPLETE", "Catalogue snapshot incomplete"); }
  async resolvePlayable(ids: readonly string[]) {
    return ok(ids.map(trackId => {
      const track = this.catalogue.tracks.find(item => item.sourceKey === trackId);
      return track ? { available: true as const, item: { trackId, providerRef: track.playableRef, disc: track.discNumber, position: track.trackNumber } } : { available: false as const, trackId, reason: "Unknown synthetic track" };
    }));
  }
  async reconnect() { this.online = true; return ok(undefined); }
  async listTargets() { const failure = this.failure<Target[]>(); return failure ?? ok(this.targets); }
  async getState(targetId: string) { const failure = this.failure<PlaybackState>(); return failure ?? (this.states.has(targetId) ? ok(this.states.get(targetId)!) : err("ROOM_NOT_FOUND", "Unknown target")); }
  async getQueue(targetId: string) { const failure = this.failure<QueueSnapshot>(); return failure ?? (this.queues.has(targetId) ? ok(this.queues.get(targetId)!) : err("ROOM_NOT_FOUND", "Unknown target")); }
  async execute(command: PlaybackCommand): Promise<Result<{ accepted: boolean }>> {
    if (this.faults.delete("timeout")) return err("SONOS_UNAVAILABLE", "Simulator command timed out");
    const failure = this.failure<{ accepted: boolean }>();
    if (failure) return failure;
    const target = this.targets.find(t => t.id === command.targetId);
    if (!target) return err("ROOM_NOT_FOUND", "Unknown target");
    if (target.coordinatorId !== command.expectedCoordinatorId) return err("TARGET_CHANGED", "Target coordinator changed");
    if (command.type === "replaceQueueAndPlay") {
      const { expectedRoomIds, expectedPlayback } = command;
      if (expectedRoomIds && (target.roomIds.length !== expectedRoomIds.length ||
        target.roomIds.some(id => !expectedRoomIds.includes(id)))) {
        return err("TARGET_CHANGED", "Target room membership changed");
      }
      const state = this.states.get(target.id);
      if (expectedPlayback && (state?.source !== expectedPlayback.source ||
        state.status !== expectedPlayback.status || state.trackId !== expectedPlayback.trackId)) {
        return err("QUEUE_CONFLICT", "Playback changed before queue replacement");
      }
    }
    if ("expectedRoomIds" in command && command.expectedRoomIds &&
        (target.roomIds.length !== command.expectedRoomIds.length ||
         target.roomIds.some(id => !command.expectedRoomIds!.includes(id)))) return err("TARGET_CHANGED", "Target room membership changed");
    if ("expectedPlayback" in command && command.expectedPlayback) {
      const state = this.states.get(target.id);
      if (state?.source !== command.expectedPlayback.source || state.status !== command.expectedPlayback.status ||
          state.trackId !== command.expectedPlayback.trackId) return err("QUEUE_CONFLICT", "Playback changed");
    }
    if ("expectedQueueRevision" in command && command.expectedQueueRevision !== undefined &&
        command.expectedQueueRevision !== this.queues.get(target.id)?.revision) return err("QUEUE_CONFLICT", "Queue changed");
    if ("expectedOccurrenceId" in command && command.expectedOccurrenceId !== undefined &&
        command.expectedOccurrenceId !== this.queues.get(target.id)?.currentOccurrenceId) return err("QUEUE_CONFLICT", "Queue occurrence changed");
    if (command.type === "seek" && command.expectedPositionSeconds !== undefined &&
        command.expectedPositionSeconds !== this.states.get(target.id)?.positionSeconds) return err("QUEUE_CONFLICT", "Seek position changed");
    if (command.type === "setVolume" && command.expectedVolume !== undefined &&
        command.expectedVolume !== this.states.get(target.id)?.volume) return err("QUEUE_CONFLICT", "Volume changed");
    const old = this.queues.get(target.id)!;
    if ("expectedQueueRevision" in command && command.expectedQueueRevision !== old.revision) return err("QUEUE_CONFLICT", "Stale queue revision");
    const bump = (items = old.items, currentOccurrenceId = old.currentOccurrenceId) => this.queues.set(target.id, { targetId: target.id, revision: String(Number(old.revision) + 1), items, ...(currentOccurrenceId ? { currentOccurrenceId } : {}), observedAt: new Date().toISOString() });
    if (command.type === "replaceQueueAndPlay" || command.type === "appendQueue" || command.type === "playNext") {
      const added = command.items.map(item => ({ occurrenceId: `sim-occurrence-${++this.occurrence}`, trackId: item.trackId, title: this.catalogue.tracks.find(t => t.sourceKey === item.trackId)?.title ?? item.trackId }));
      const currentIndex = old.items.findIndex(item => item.occurrenceId === old.currentOccurrenceId);
      const insertionIndex = old.currentOccurrenceId === undefined ? 0 : currentIndex < 0 ? old.items.length : currentIndex + 1;
      const items = command.type === "replaceQueueAndPlay" ? added : command.type === "playNext" ? [...old.items.slice(0, insertionIndex), ...added, ...old.items.slice(insertionIndex)] : [...old.items, ...added];
      bump(items, command.type === "replaceQueueAndPlay" ? added[0]?.occurrenceId : old.currentOccurrenceId);
      if (command.type === "replaceQueueAndPlay") this.states.set(target.id, { ...this.states.get(target.id)!, status: "playing", source: "local", trackId: added[0]?.trackId, title: added[0]?.title, positionSeconds: 0, durationSeconds: this.catalogue.tracks.find(track => track.sourceKey === added[0]?.trackId)?.durationSeconds });
    } else if (command.type === "clearQueue") bump([]);
    else if (command.type === "removeQueueItem") bump(old.items.filter(item => item.occurrenceId !== command.occurrenceId));
    else if (command.type === "reorderQueueItem") {
      const items = [...old.items], index = items.findIndex(item => item.occurrenceId === command.occurrenceId);
      if (index < 0 || command.toIndex >= items.length) return err("QUEUE_CONFLICT", "Queue occurrence/index not found");
      const [item] = items.splice(index, 1); items.splice(command.toIndex, 0, item!); bump(items);
    } else if (command.type === "play" || command.type === "pause" || command.type === "stop") {
      this.states.set(target.id, { ...this.states.get(target.id)!, status: command.type === "play" ? "playing" : command.type === "pause" ? "paused" : "stopped", source: "local" });
    } else if (command.type === "next" || command.type === "previous") {
      const queue = this.queues.get(target.id)!;
      const index = queue.items.findIndex(item => item.occurrenceId === queue.currentOccurrenceId);
      const nextIndex = command.type === "next" ? Math.min(queue.items.length - 1, index + 1) : Math.max(0, index - 1);
      const current = queue.items[nextIndex];
      if (current) {
        this.queues.set(target.id, { ...queue, currentOccurrenceId: current.occurrenceId });
        this.states.set(target.id, { ...this.states.get(target.id)!, status: "playing", source: "local", trackId: current.trackId, title: current.title, positionSeconds: 0, durationSeconds: this.catalogue.tracks.find(track => track.sourceKey === current.trackId)?.durationSeconds });
      }
    } else if (command.type === "seek") {
      this.states.set(target.id, { ...this.states.get(target.id)!, positionSeconds: command.seconds, source: "local" });
    } else if (command.type === "setVolume") {
      this.volumes.set(target.id, command.volume);
      this.states.set(target.id, { ...this.states.get(target.id)!, volume: command.volume });
    }
    else if (command.type === "setMute") this.muted.set(target.id, command.muted);
    else if (command.type === "setRepeat") this.repeat.set(target.id, command.mode);
    else if (command.type === "setShuffle") this.shuffle.set(target.id, command.enabled);
    else if (command.type === "setGroup") {
      const roomIds = command.roomIds;
      if (roomIds.some(id => !this.targets.some(t => t.id === id))) return err("ROOM_NOT_FOUND", "Unknown group room");
      const group = [...new Set([command.targetId, ...roomIds])];
      this.targets.forEach(t => {
        if (group.includes(t.id)) { t.coordinatorId = command.targetId; t.roomIds = group; }
        else if (t.coordinatorId === command.targetId) { t.coordinatorId = t.id; t.roomIds = [t.id]; }
      });
      this.emit({ type: "topology", targetId: command.targetId });
    }
    if (command.type === "setGroup") return ok({ accepted: true });
    if ("expectedQueueRevision" in command) this.emit({ type: "queue", targetId: target.id, revision: this.queues.get(target.id)!.revision });
    else this.emit({ type: "playback", targetId: target.id });
    return ok({ accepted: true });
  }
  async *observe(signal: AbortSignal): AsyncIterable<PlaybackEvent> {
    const events: PlaybackEvent[] = [];
    const listener = (event: PlaybackEvent) => events.push(event);
    this.listeners.add(listener);
    try { while (!signal.aborted) { const event = events.shift(); if (event) yield event; else await new Promise<void>(resolve => { const wake = () => { signal.removeEventListener("abort", wake); this.waiters.delete(wake); resolve(); }; this.waiters.add(wake); signal.addEventListener("abort", wake, { once: true }); if (events.length) wake(); }); } }
    finally { this.listeners.delete(listener); }
  }
}
