import { z } from "zod";
import { ResultSchema } from "../contracts/common";
import { PlaybackCommandSchema, type PlaybackState, type Target } from "../contracts/providers";
import type { SimulatorProvider } from "../providers/simulator/simulator-provider";
import { readPlaybackStatus, type PlaybackStatus } from "./playback-status";

type Action = "play" | "pause" | "next" | "previous" | "seekForward" | "volumeUp" | "volumeDown";
type Outcome = { kind: "confirmed"; state: PlaybackState } | { kind: "unknown"; message: string };
type StatusWithTarget = Extract<PlaybackStatus, { kind: "confirmed" }>;
const acceptedResult = ResultSchema(z.object({ accepted: z.boolean() }));
const solo = (target: Target, id: string) => target.id === id && target.coordinatorId === id &&
  target.roomIds.length === 1 && target.roomIds[0] === id;
const locks = new WeakMap<SimulatorProvider, Set<string>>();

function eligibility(status: StatusWithTarget, action: Action): { enabled: boolean; reason: string } {
  const { target, state, queue } = status;
  const capability = action === "play" ? "play" : action === "pause" ? "pause"
    : action === "seekForward" ? "seek" : action.startsWith("volume") ? "volume" : "skip";
  const supported = target.capabilities[capability]?.status === "supported";
  const currentIndex = queue.items.findIndex(item => item.occurrenceId === queue.currentOccurrenceId);
  const current = queue.items[currentIndex];
  const validTrack = state.source === "local" && !!current && current.trackId === state.trackId &&
    ["playing", "paused"].includes(state.status);
  const enabled = supported && (action.startsWith("volume")
    ? state.volume !== undefined && (action === "volumeUp" ? state.volume < 100 : state.volume > 0)
    : validTrack && (action === "play" ? state.status === "paused"
      : action === "pause" ? state.status === "playing"
      : action === "next" ? currentIndex >= 0 && currentIndex < queue.items.length - 1
      : action === "previous" ? currentIndex > 0
      : state.positionSeconds !== undefined && state.durationSeconds !== undefined && state.positionSeconds < state.durationSeconds));
  const reason = !supported ? `${capability} is not supported.`
    : action.startsWith("volume") && state.volume === undefined ? "Volume is unavailable."
    : !action.startsWith("volume") && !validTrack ? "Confirmed local queue playback is required."
    : action === "play" ? "Playback must be paused."
    : action === "pause" ? "Playback must be playing."
    : action === "next" ? "No next track."
    : action === "previous" ? "No previous track."
    : action === "seekForward" ? "Seek position is unavailable."
    : action === "volumeUp" ? "Volume is at maximum." : "Volume is at minimum.";
  return { enabled, reason };
}

export function createNowPlayingModel(status: PlaybackStatus | null, roomId: string | null) {
  if (!roomId || status?.kind !== "confirmed" || !solo(status.target, roomId)) {
    return { kind: "unknown" as const, message: "A confirmed solo-room playback observation is required." };
  }
  const { state, queue } = status;
  const current = queue.items.find(item => item.occurrenceId === queue.currentOccurrenceId);
  if ((!current || current.trackId !== state.trackId || state.source !== "local" ||
      !["playing", "paused"].includes(state.status)) && state.volume === undefined) {
    return { kind: "unknown" as const, message: "Playback state is unavailable or does not match the queue." };
  }
  const validTrack = !!current && current.trackId === state.trackId && state.source === "local" &&
    ["playing", "paused"].includes(state.status);
  return {
    kind: "available" as const, target: status.target, trackTitle: validTrack ? state.title ?? current.title : undefined, state, queue,
    controls: {
      play: eligibility(status, "play"),
      pause: eligibility(status, "pause"),
      next: eligibility(status, "next"),
      previous: eligibility(status, "previous"),
      seekForward: eligibility(status, "seekForward"),
      volumeUp: eligibility(status, "volumeUp"),
      volumeDown: eligibility(status, "volumeDown"),
    },
  };
}

export async function performNowPlayingAction(
  provider: SimulatorProvider, roomId: string, action: Action, commandId: () => string, signal?: AbortSignal,
): Promise<Outcome> {
  const roomLocks = locks.get(provider) ?? new Set<string>();
  locks.set(provider, roomLocks);
  if (roomLocks.has(roomId)) return { kind: "unknown", message: "A control is already running." };
  roomLocks.add(roomId);
  const read = () => readPlaybackStatus(provider, roomId).catch(() => undefined);
  try {
    const observed = await read();
    if (signal?.aborted) return { kind: "unknown", message: "Control cancelled." };
    if (observed?.kind !== "confirmed" || !solo(observed.target, roomId)) return { kind: "unknown", message: "Room playback is unavailable." };
    const { state, queue } = observed;
    const currentIndex = queue.items.findIndex(item => item.occurrenceId === queue.currentOccurrenceId);
    const allowed = eligibility(observed, action);
    if (!allowed.enabled) return { kind: "unknown", message: allowed.reason };
    let fields: Record<string, unknown>;
    if (action === "play" || action === "pause") fields = { type: action };
    else if (action === "next" || action === "previous") {
      const index = currentIndex + (action === "next" ? 1 : -1);
      if (index < 0 || index >= queue.items.length || !queue.items[index]?.trackId) return { kind: "unknown", message: "No confirmed adjacent track." };
      fields = { type: action };
    } else if (action === "seekForward") {
      if (state.positionSeconds === undefined || state.durationSeconds === undefined) return { kind: "unknown", message: "Seek position is unavailable." };
      fields = { type: "seek", seconds: Math.min(state.durationSeconds, state.positionSeconds + 10) };
    } else {
      if (state.volume === undefined) return { kind: "unknown", message: "Volume is unavailable." };
      const delta = action === "volumeUp" ? 5 : -5;
      const volume = Math.max(0, Math.min(100, state.volume + delta));
      if (volume === state.volume) return { kind: "unknown", message: "Volume is already at its limit." };
      fields = { type: "setVolume", volume };
    }
    const parsed = PlaybackCommandSchema.safeParse({
      ...fields, commandId: commandId(), targetId: roomId, expectedCoordinatorId: roomId,
      ...(fields.type === "next" || fields.type === "previous" || fields.type === "seek" ||
          fields.type === "play" || fields.type === "pause" || fields.type === "setVolume"
        ? { expectedRoomIds: [roomId], expectedQueueRevision: queue.revision,
            expectedOccurrenceId: queue.currentOccurrenceId,
            expectedPlayback: { source: state.source, status: state.status, trackId: state.trackId },
            ...(fields.type === "seek" ? { expectedPositionSeconds: state.positionSeconds } : {}),
            ...(fields.type === "setVolume" ? { expectedVolume: state.volume } : {}) } : {}),
    });
    if (!parsed.success) return { kind: "unknown", message: "Invalid control command." };
    if (signal?.aborted) return { kind: "unknown", message: "Control cancelled." };
    const response = acceptedResult.safeParse(await provider.execute(parsed.data).catch(() => undefined));
    if (signal?.aborted || !response.success || !response.data.ok || !response.data.value.accepted) {
      return { kind: "unknown", message: "Could not confirm the command outcome. Refresh before acting again." };
    }
    const readback = await read();
    if (signal?.aborted || readback?.kind !== "confirmed" || !solo(readback.target, roomId)) {
      return { kind: "unknown", message: "Readback unavailable. Refresh before acting again." };
    }
    const next = readback.state;
    const sameTrackOccurrence = readback.queue.currentOccurrenceId === queue.currentOccurrenceId &&
      readback.queue.items.find(item => item.occurrenceId === readback.queue.currentOccurrenceId)?.trackId === state.trackId &&
      next.trackId === state.trackId;
    const matching = action === "play" ? sameTrackOccurrence && next.status === "playing"
      : action === "pause" ? sameTrackOccurrence && next.status === "paused"
      : action === "next" || action === "previous"
        ? readback.queue.currentOccurrenceId === queue.items[currentIndex + (action === "next" ? 1 : -1)]?.occurrenceId &&
          next.trackId === readback.queue.items.find(item => item.occurrenceId === readback.queue.currentOccurrenceId)?.trackId && next.positionSeconds === 0
      : action === "seekForward" ? sameTrackOccurrence && next.positionSeconds === fields.seconds
      : next.volume === fields.volume;
    return matching ? { kind: "confirmed", state: next } : { kind: "unknown", message: "Readback did not match the requested control. Refresh before acting again." };
  } finally { roomLocks.delete(roomId); }
}
