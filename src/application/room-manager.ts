import { PlaybackCommandSchema, type PlaybackProvider, type PlaybackState, type Target } from "../contracts/providers";

export function describePlaybackSource(state: PlaybackState): { label: "Local library" | "External source" | "TV audio" | "Unknown source"; isNonLocal: boolean } {
  switch (state.source) {
    case "local": return { label: "Local library", isNonLocal: false };
    case "external": return { label: "External source", isNonLocal: true };
    case "tv": return { label: "TV audio", isNonLocal: true };
    default: return { label: "Unknown source", isNonLocal: true };
  }
}

export function createRoomManager({ provider, idGenerator }: { provider: PlaybackProvider; idGenerator: () => string }) {
  const targets = async () => {
    const result = await provider.listTargets();
    return result.ok ? result.value : null;
  };
  const find = (all: Target[], id: string) => all.find(target => target.id === id);
  const send = async (target: Target, type: "setGroup" | "setVolume" | "setMute", fields: Record<string, unknown>) => {
    const command = PlaybackCommandSchema.safeParse({ type, commandId: idGenerator(), targetId: target.id, expectedCoordinatorId: target.coordinatorId, ...fields });
    if (!command.success) return false;
    const result = await provider.execute(command.data);
    return result.ok && result.value.accepted;
  };
  return {
    async selectRoom(targetId: string) {
      const all = await targets(), target = all && find(all, targetId);
      if (!target) return { status: "missing_room" as const, message: "Selected room is no longer available." };
      const [state, queue] = await Promise.all([provider.getState(targetId), provider.getQueue(targetId)]);
      if (!state.ok || !queue.ok) return { status: "missing_room" as const, message: !state.ok ? state.message : !queue.ok ? queue.message : "Room unavailable." };
      return { status: "observed" as const, target, state: state.value, queue: queue.value, sourceInfo: describePlaybackSource(state.value) };
    },
    async groupRooms(input: { anchorTargetId: string; memberRoomIds: string[]; confirmedInterrupt: boolean }) {
      const all = await targets(), anchor = all && find(all, input.anchorTargetId);
      if (!anchor) return { status: "missing_room" as const };
      const added = [...new Set(input.memberRoomIds)].filter(id => !anchor.roomIds.includes(id));
      const interruptedRoomNames: string[] = [];
      for (const id of added) {
        const member = find(all, id);
        if (!member) return { status: "missing_room" as const };
        const state = await provider.getState(id);
        if (!state.ok) return { status: "failed" as const, message: state.message };
        if (state.value.status === "playing" && member.coordinatorId !== anchor.coordinatorId) interruptedRoomNames.push(member.name);
      }
      if (interruptedRoomNames.length && !input.confirmedInterrupt) return { status: "requires_confirmation" as const, anchorName: anchor.name, interruptedRoomNames };
      const roomIds = [...new Set([...anchor.roomIds, ...input.memberRoomIds])];
      if (!await send(anchor, "setGroup", { roomIds })) return { status: "failed" as const, message: "Grouping command failed." };
      const refreshed = await targets(), target = refreshed && find(refreshed, anchor.id);
      return target ? { status: "confirmed" as const, target } : { status: "failed" as const, message: "Could not confirm room grouping." };
    },
    async ungroupRoom(input: { anchorTargetId: string; roomIdToRemove: string }) {
      const all = await targets(), anchor = all && find(all, input.anchorTargetId);
      if (!anchor || !anchor.roomIds.includes(input.roomIdToRemove)) return { status: "missing_room" as const };
      if (!await send(anchor, "setGroup", { roomIds: anchor.roomIds.filter(id => id !== input.roomIdToRemove) })) return { status: "failed" as const, message: "Ungroup command failed." };
      const refreshed = await targets();
      return refreshed ? { status: "confirmed" as const, targets: refreshed } : { status: "failed" as const, message: "Could not confirm room grouping." };
    },
    async setVolume(input: { targetId: string; volume: number }) {
      const all = await targets(), target = all && find(all, input.targetId);
      if (!target) return { status: "missing_room" as const };
      if (!Number.isFinite(input.volume)) return { status: "failed" as const, message: "Volume must be finite." };
      const volume = Math.max(0, Math.min(100, input.volume));
      if (!await send(target, "setVolume", { volume })) return { status: "failed" as const, message: "Volume command failed." };
      const state = await provider.getState(target.id);
      return state.ok ? { status: "confirmed" as const, state: state.value } : { status: "failed" as const, message: state.message };
    },
    async setMute(input: { targetId: string; muted: boolean }) {
      const all = await targets(), target = all && find(all, input.targetId);
      if (!target) return { status: "missing_room" as const };
      if (!await send(target, "setMute", { muted: input.muted })) return { status: "failed" as const, message: "Mute command failed." };
      return { status: "confirmed" as const };
    },
  };
}
