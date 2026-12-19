import { PlaybackCommandSchema, type PlaybackProvider } from "../contracts/providers";
import type { ShufflePlan } from "../domain/shuffle";
import { readPlaybackStatus } from "./playback-status";

type Outcome = { status: "confirmed" | "failed" | "empty"; plan: ShufflePlan; message?: string };

/** Revalidates the selected target and queue immediately before replacing playback. */
export async function executeMixPlan(input: {
  provider: PlaybackProvider;
  targetId: string;
  plan: ShufflePlan;
  idGenerator: () => string;
}): Promise<Outcome> {
  const { provider, targetId, plan } = input;
  if (!plan.tracks.length) return { status: "empty", plan };
  const status = await readPlaybackStatus(provider, targetId);
  if (status.kind !== "confirmed" || status.target.id !== targetId || status.target.coordinatorId !== targetId) {
    return { status: "failed", plan, message: "Selected target is missing or changed." };
  }
  if (status.state.source !== "unknown" && (status.state.source !== "local" || !["playing", "paused", "stopped"].includes(status.state.status))) {
    return { status: "failed", plan, message: "External or unavailable playback cannot be replaced." };
  }
  if (status.queue.items.some(item => item.trackId === undefined)) return { status: "failed", plan, message: "Queue contains unknown tracks." };
  if (plan.disableNativeShuffle && status.target.capabilities.shuffle?.status === "supported") {
    const shuffle = await provider.execute({ type: "setShuffle", commandId: input.idGenerator(), targetId, expectedCoordinatorId: targetId, enabled: false });
    if (!shuffle.ok) return { status: "failed", plan, message: shuffle.message };
  }
  const command = PlaybackCommandSchema.safeParse({
    type: "replaceQueueAndPlay", commandId: input.idGenerator(), targetId, expectedCoordinatorId: targetId,
    expectedQueueRevision: status.queue.revision, expectedRoomIds: status.target.roomIds,
    expectedPlayback: { source: status.state.source, status: status.state.status, ...(status.state.trackId ? { trackId: status.state.trackId } : {}) },
    items: plan.tracks.map(track => ({ trackId: track.id, providerRef: track.playableRef, ...(track.discNumber ? { disc: track.discNumber } : {}), ...(track.trackNumber ? { position: track.trackNumber } : {}) })),
  });
  if (!command.success) return { status: "failed", plan, message: "Mix plan contains invalid playable tracks." };
  const response = await provider.execute(command.data);
  return response.ok && response.value.accepted ? { status: "confirmed", plan } : { status: "failed", plan, message: response.ok ? "Playback command was not accepted." : response.message };
}
