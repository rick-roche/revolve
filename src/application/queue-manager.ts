import { PlaybackCommandSchema, type PlaybackProvider, type QueueSnapshot, type Target } from "../contracts/providers";

type Input = { targetId: string; expectedCoordinatorId: string; expectedQueueRevision: string };
type Outcome = { status: "confirmed" | "failed"; queue?: QueueSnapshot; message: string } |
  { status: "conflict"; code: "QUEUE_CONFLICT" | "TARGET_CHANGED"; reconciledQueue?: QueueSnapshot; message: string } |
  { status: "unknown"; reconciledQueue?: QueueSnapshot; message: string };
const locks = new WeakMap<PlaybackProvider, Map<string, Promise<void>>>();

export function createQueueManager({ provider, idGenerator }: { provider: PlaybackProvider; idGenerator: () => string }) {
  const serialize = async <T>(coordinator: string, operation: () => Promise<T>): Promise<T> => {
    const queues = locks.get(provider) ?? new Map<string, Promise<void>>();
    locks.set(provider, queues);
    const previous = queues.get(coordinator) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>(resolve => { release = resolve; });
    queues.set(coordinator, current);
    await previous;
    try { return await operation(); } finally { release(); if (queues.get(coordinator) === current) queues.delete(coordinator); }
  };
  const run = (input: Input, type: string, fields: Record<string, unknown> = {}): Promise<Outcome> =>
    serialize(input.expectedCoordinatorId, async () => {
      const targets = await provider.listTargets();
      if (!targets.ok) return { status: "failed", message: targets.message };
      const target = targets.value.find(item => item.id === input.targetId);
      if (!target) return { status: "failed", message: "Selected target is no longer available." };
      if (target.coordinatorId !== input.expectedCoordinatorId) {
        const reconciled = await provider.getQueue(input.targetId).catch(() => undefined);
        return { status: "conflict", code: "TARGET_CHANGED", ...(reconciled?.ok ? { reconciledQueue: reconciled.value } : {}), message: "Target coordinator changed." };
      }
      const actual = await provider.getQueue(input.targetId);
      if (!actual.ok) return { status: "failed", message: actual.message };
      if (actual.value.revision !== input.expectedQueueRevision) return { status: "conflict", code: "QUEUE_CONFLICT", reconciledQueue: actual.value, message: "Queue changed since it was observed." };
      const command = PlaybackCommandSchema.safeParse({ type, commandId: idGenerator(), targetId: input.targetId, expectedCoordinatorId: input.expectedCoordinatorId, expectedQueueRevision: actual.value.revision, ...fields });
      if (!command.success) return { status: "failed", message: "Invalid queue command." };
      let response;
      try { response = await provider.execute(command.data); } catch { return unknown(); }
      if (!response.ok) {
        if (response.code === "QUEUE_CONFLICT" || response.code === "TARGET_CHANGED") {
          const reconciled = await provider.getQueue(input.targetId).catch(() => undefined);
          return { status: "conflict", code: response.code, ...(reconciled?.ok ? { reconciledQueue: reconciled.value } : {}), message: response.message };
        }
        if (response.code === "SONOS_UNAVAILABLE" || response.code === "COMMAND_OUTCOME_UNKNOWN") return unknown();
        return { status: "failed", message: response.message };
      }
      const confirmed = await provider.getQueue(input.targetId);
      return confirmed.ok ? { status: "confirmed", queue: confirmed.value, message: "Queue updated." } : unknown();
      async function unknown(): Promise<Outcome> {
        const reconciled = await provider.getQueue(input.targetId).catch(() => undefined);
        return { status: "unknown", ...(reconciled?.ok ? { reconciledQueue: reconciled.value } : {}), message: "Command outcome is unknown; refresh the queue before acting again." };
      }
    });
  return {
    addToQueue: (i: Input & { items: unknown[] }) => run(i, "appendQueue", { items: i.items }),
    playNext: async (i: Input & { items: unknown[]; whenNoCurrent?: "append" | "play_now" }): Promise<Outcome | { status: "requires_choice"; targetName: string; message: string }> => {
      const targets = await provider.listTargets();
      const target: Target | undefined = targets.ok ? targets.value.find(t => t.id === i.targetId) : undefined;
      if (!target || target.coordinatorId !== i.expectedCoordinatorId) return run(i, "playNext", { items: i.items });
      const q = await provider.getQueue(i.targetId);
      if (!q.ok) return { status: "failed", message: q.message };
      if (q.value.revision !== i.expectedQueueRevision) return { status: "conflict", code: "QUEUE_CONFLICT", reconciledQueue: q.value, message: "Queue changed since it was observed." };
      if (!q.value.currentOccurrenceId && !i.whenNoCurrent) return { status: "requires_choice", targetName: target.name, message: "Choose whether to append or play immediately." };
      return run(i, !q.value.currentOccurrenceId && i.whenNoCurrent === "append" ? "appendQueue" : !q.value.currentOccurrenceId ? "replaceQueueAndPlay" : "playNext", { items: i.items });
    },
    reorderItem: (i: Input & { occurrenceId: string; toIndex: number }) => run(i, "reorderQueueItem", { occurrenceId: i.occurrenceId, toIndex: i.toIndex }),
    removeItem: (i: Input & { occurrenceId: string }) => run(i, "removeQueueItem", { occurrenceId: i.occurrenceId }),
    clearQueue: async (i: Input & { confirmed: boolean }) => {
      if (!i.confirmed) {
        const targets = await provider.listTargets(), state = await provider.getState(i.targetId);
        return { status: "requires_confirmation" as const, targetName: targets.ok ? targets.value.find(t => t.id === i.targetId)?.name ?? "Selected room" : "Selected room", currentTrackTitle: state.ok ? state.value.title : undefined };
      }
      return run(i, "clearQueue");
    },
  };
}

export function inspectQueueForSave(queue: QueueSnapshot, isLocalTrackId: (id: string) => boolean) {
  const localTrackIds: string[] = [], externalItems = [];
  for (const item of queue.items) if (item.trackId && isLocalTrackId(item.trackId)) localTrackIds.push(item.trackId); else externalItems.push(item);
  return { trackIds: localTrackIds, externalItems };
}
export async function saveQueueAsPlaylist<T>({ queue, name, isLocalTrackId, saveStaticPlaylist, confirmDropExternal }: { queue: QueueSnapshot; name: string; isLocalTrackId: (id: string) => boolean; saveStaticPlaylist: (input: { name: string; trackIds: string[] }) => Promise<T>; confirmDropExternal?: boolean }) {
  const { trackIds, externalItems } = inspectQueueForSave(queue, isLocalTrackId);
  if (externalItems.length && !confirmDropExternal) return { status: "has_external_items" as const, resolvableCount: trackIds.length, externalItems };
  const playlist = await saveStaticPlaylist({ name, trackIds });
  return { status: "saved" as const, playlist, droppedExternalCount: externalItems.length };
}
export function groupQueueDisplay<T>(items: readonly T[], getAlbumId: (item: T) => string | undefined) {
  const ids = items.map(getAlbumId);
  const seen = new Set<string>();
  for (let i = 0; i < ids.length;) {
    const id = ids[i];
    if (!id) { i++; continue; }
    let end = i + 1;
    while (end < ids.length && ids[end] === id) end++;
    if (seen.has(id)) return items.map(item => ({ type: "item" as const, item }));
    seen.add(id);
    i = end;
  }
  const result: ({ type: "item"; item: T } | { type: "album"; albumId: string; items: T[] })[] = [];
  for (let i = 0; i < items.length;) {
    const id = ids[i];
    if (!id) { result.push({ type: "item", item: items[i++]! }); continue; }
    let end = i + 1;
    while (end < items.length && ids[end] === id) end++;
    result.push({ type: "album", albumId: id, items: items.slice(i, end) });
    i = end;
  }
  return result;
}
