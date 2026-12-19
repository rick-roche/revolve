export type PlaybackSample = {
  targetId: string;
  status: "playing" | "paused" | "stopped" | "transitioning" | "unavailable" | "reconnecting" | "unknown";
  source: "local" | "external" | "tv" | "unknown";
  trackId?: string;
  occurrenceId?: string;
  durationSeconds?: number;
  positionSeconds?: number;
  observedAtMs: number;
};
type QualifiedPlay = { qualified: true; trackId: string; startedAtIso: string; instanceKey: string };
export function createForegroundPlaybackObserver({ attributedTargetId }: { attributedTargetId: string | null }) {
  let target = attributedTargetId;
  let previous: PlaybackSample | undefined;
  let accumulatedMs = 0;
  const qualified = new Set<string>();
  return {
    setAttributedTarget(targetId: string | null) { target = targetId; previous = undefined; accumulatedMs = 0; },
    observe(sample: PlaybackSample): QualifiedPlay | { qualified: false } {
      if (sample.targetId !== target || !target || sample.source !== "local") { previous = undefined; accumulatedMs = 0; return { qualified: false }; }
      const instanceKey = `${sample.trackId ?? ""}:${sample.occurrenceId ?? ""}`;
      const same = previous?.status === "playing" && sample.status === "playing" &&
        previous.trackId === sample.trackId && previous.occurrenceId === sample.occurrenceId;
      if (same) {
        const delta = sample.observedAtMs - previous!.observedAtMs;
        const positionDelta = sample.positionSeconds !== undefined && previous!.positionSeconds !== undefined
          ? sample.positionSeconds - previous!.positionSeconds : delta / 1000;
        if (delta > 0 && delta <= 30_000 && Math.abs(positionDelta - delta / 1000) <= 5) accumulatedMs += delta;
        else if (positionDelta < -5 || positionDelta > delta / 1000 + 5 || delta > 30_000) accumulatedMs = 0;
      } else accumulatedMs = 0;
      if (sample.status !== "playing") accumulatedMs = 0;
      previous = sample;
      const duration = sample.durationSeconds;
      if (sample.status === "playing" && sample.trackId && Number.isFinite(duration) && duration! > 30 &&
        accumulatedMs >= Math.min(duration! / 2, 240) * 1000 && !qualified.has(instanceKey)) {
        qualified.add(instanceKey);
        const startedAtIso = new Date(sample.observedAtMs - accumulatedMs).toISOString();
        return { qualified: true, trackId: sample.trackId, startedAtIso, instanceKey };
      }
      return { qualified: false };
    },
  };
}
