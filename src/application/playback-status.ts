import {
  PlaybackStateSchema,
  QueueSnapshotSchema,
  TargetSchema,
  type PlaybackProvider,
  type PlaybackState,
  type QueueSnapshot,
  type Target,
} from "../contracts/providers";

type PlaybackReader = Pick<PlaybackProvider, "listTargets" | "getState" | "getQueue">;

export type PlaybackStatus = { targets: Target[] } & (
  | { kind: "choose-room" | "room-missing" | "unavailable" }
  | { kind: "confirmed"; target: Target; state: PlaybackState; queue: QueueSnapshot }
);

/** Re-read topology before reading the explicitly selected room's coordinator. */
export async function readPlaybackStatus(provider: PlaybackReader, roomId: string | null): Promise<PlaybackStatus> {
  const topology = await provider.listTargets();
  if (!topology.ok) return { kind: "unavailable", targets: [] };
  const parsed = TargetSchema.array().safeParse(topology.value);
  if (!parsed.success) return { kind: "unavailable", targets: [] };
  const targets = parsed.data;
  if (!roomId) return { kind: "choose-room", targets };

  const target = targets.find(({ id }) => id === roomId);
  if (!target) return { kind: "room-missing", targets };
  const coordinator = targets.find(({ id }) => id === target.coordinatorId);
  if (!coordinator || coordinator.coordinatorId !== coordinator.id) return { kind: "unavailable", targets };

  const [stateResult, queueResult] = await Promise.all([
    provider.getState(coordinator.id),
    provider.getQueue(coordinator.id),
  ]);
  if (!stateResult.ok || !queueResult.ok) return { kind: "unavailable", targets };
  const state = PlaybackStateSchema.safeParse(stateResult.value);
  const queue = QueueSnapshotSchema.safeParse(queueResult.value);
  if (!state.success || !queue.success || state.data.targetId !== coordinator.id || queue.data.targetId !== coordinator.id) {
    return { kind: "unavailable", targets };
  }
  return { kind: "confirmed", targets, target, state: state.data, queue: queue.data };
}
