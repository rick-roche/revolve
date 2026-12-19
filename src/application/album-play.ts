import { z } from "zod";
import { ResultSchema } from "../contracts/common";
import { PlaybackCommandSchema, type Target } from "../contracts/providers";
import type { SimulatorProvider } from "../providers/simulator/simulator-provider";
import { preflightAlbumPlay, type OrderedAlbumForPlay } from "./album-play-preflight";
import { readPlaybackStatus, type PlaybackStatus } from "./playback-status";

type Outcome = { status: "confirmed" | "failed" | "unknown"; message: string };
const locks = new WeakMap<SimulatorProvider, Set<string>>();
const failure = (message: string): Outcome => ({ status: "failed", message });
const unknown = (message: string): Outcome => ({ status: "unknown", message });
const executeResult = ResultSchema(z.object({ accepted: z.boolean() }));
const hasValidGroup = (target: Target, roomId: string) =>
  target.id === roomId && target.roomIds.includes(roomId) &&
  target.roomIds.includes(target.coordinatorId);

/** Replaces an album only after verifying the caller's confirmed room observation. */
export async function playAlbumNow(input: {
  provider: SimulatorProvider;
  album: OrderedAlbumForPlay;
  availability: Parameters<typeof preflightAlbumPlay>[1];
  targetId: string;
  observed: Extract<PlaybackStatus, { kind: "confirmed" }>;
  startTrackId?: string;
  signal?: AbortSignal;
  commandId: string;
}): Promise<Outcome> {
  const { provider, targetId, observed } = input;
  if (!hasValidGroup(observed.target, targetId) ||
    observed.state.targetId !== observed.target.coordinatorId ||
    observed.queue.targetId !== observed.target.coordinatorId) {
    return failure("A confirmed observation of the selected room is required.");
  }
  const roomLocks = locks.get(provider) ?? new Set<string>();
  locks.set(provider, roomLocks);
  const coordinatorId = observed.target.coordinatorId;
  if (roomLocks.has(coordinatorId)) return failure("A command is already running for this room.");
  roomLocks.add(coordinatorId);
  const read = () => readPlaybackStatus(provider, targetId).catch(() => undefined);
  try {
    const plan = preflightAlbumPlay(input.album, input.availability, input.startTrackId);
    if (!plan.ok) return failure(plan.reason);
    const fresh = await read();
    if (fresh?.kind !== "confirmed") return failure("Could not verify room playback before replacing the queue.");
    if (!hasValidGroup(fresh.target, targetId) ||
      fresh.target.coordinatorId !== coordinatorId ||
      fresh.target.roomIds.length !== observed.target.roomIds.length ||
      fresh.target.roomIds.some(id => !observed.target.roomIds.includes(id)) ||
      fresh.queue.revision !== observed.queue.revision) return failure("Playback or room topology changed since it was observed.");
    const { source, status, trackId } = fresh.state;
    const idle = source === "unknown" && status === "stopped" && fresh.queue.items.length === 0;
    if (!idle && (source !== "local" || !["playing", "paused", "stopped"].includes(status))) {
      return failure("External, unknown, or unavailable playback cannot be replaced.");
    }
    if (fresh.queue.items.some(item => item.trackId === undefined)) return failure("An unknown queue cannot be replaced in this slice.");
    const command = PlaybackCommandSchema.safeParse({
      type: "replaceQueueAndPlay", commandId: input.commandId, targetId: coordinatorId,
      expectedCoordinatorId: coordinatorId, expectedRoomIds: fresh.target.roomIds, expectedPlayback: { source, status, trackId },
      expectedQueueRevision: fresh.queue.revision, items: plan.items,
    });
    if (!command.success) return failure("Invalid playback command.");
    if (input.signal?.aborted) return failure("Playback was cancelled before replacing the queue.");
    const response = executeResult.safeParse(await provider.execute(command.data).catch(() => undefined));
    if (response.success && !response.data.ok) {
      const { code, message, outcomeUnknown } = response.data;
      if (!outcomeUnknown && !["COMMAND_OUTCOME_UNKNOWN", "PARTIAL_FAILURE", "SYNC_INCOMPLETE", "SONOS_UNAVAILABLE"].includes(code)) {
        return failure(message);
      }
    }

    const reconciled = await read();
    if (!response.success || !response.data.ok || !response.data.value.accepted ||
      reconciled?.kind !== "confirmed" || !hasValidGroup(reconciled.target, targetId) ||
      reconciled.target.coordinatorId !== coordinatorId) {
      return unknown("Could not confirm the command outcome. Refresh playback before acting again.");
    }
    const { queue, state } = reconciled;
    if (queue.revision === fresh.queue.revision || queue.items.length !== plan.items.length ||
      !plan.items.every((item, index) => item.trackId === queue.items[index]?.trackId) ||
      queue.items[0]?.occurrenceId !== queue.currentOccurrenceId ||
      state.status !== "playing" || state.source !== "local" || state.trackId !== plan.startTrackId) {
      return unknown("Playback did not match the requested album. Refresh playback before acting again.");
    }
    return { status: "confirmed", message: "Album is playing in the selected room." };
  } finally {
    roomLocks.delete(coordinatorId);
  }
}
