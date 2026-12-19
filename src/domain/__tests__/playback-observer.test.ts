import { describe, expect, it } from "vitest";
import { createForegroundPlaybackObserver } from "../playback-observer";

describe("foreground playback observer", () => {
  it("requires explicit matching room attribution and counts confirmed elapsed playback once", () => {
    const observer = createForegroundPlaybackObserver({ attributedTargetId: null });
    const sample = (targetId: string, observedAtMs: number) => ({ targetId, status: "playing" as const, source: "local" as const, trackId: "t", occurrenceId: "o", durationSeconds: 60, observedAtMs });
    expect(observer.observe(sample("room", 0)).qualified).toBe(false);
    observer.setAttributedTarget("room");
    expect(observer.observe(sample("other", 100_000)).qualified).toBe(false);
    observer.observe(sample("room", 0));
    expect(observer.observe(sample("room", 30_000))).toMatchObject({ qualified: true, trackId: "t" });
    expect(observer.observe(sample("room", 60_000)).qualified).toBe(false);
  });
  it("excludes pauses, seeks, short and unknown duration, and qualifies new instances", () => {
    const observer = createForegroundPlaybackObserver({ attributedTargetId: "room" });
    const s = (at: number, status: "playing" | "paused" = "playing", durationSeconds = 600, occurrenceId = "o", positionSeconds = at / 1000) => ({ targetId: "room", status, source: "local" as const, trackId: "t", occurrenceId, durationSeconds, positionSeconds, observedAtMs: at });
    observer.observe(s(0));
    observer.observe(s(120_000, "paused"));
    observer.observe(s(300_000));
    expect(observer.observe(s(420_000)).qualified).toBe(false);
    for (let at = 450_000; at < 660_000; at += 30_000) observer.observe(s(at));
    expect(observer.observe(s(660_000)).qualified).toBe(true);
    observer.observe(s(670_000, "playing", 30, "short"));
    expect(observer.observe(s(800_000, "playing", 30, "short")).qualified).toBe(false);
    observer.observe(s(0, "playing", NaN, "unknown"));
    expect(observer.observe(s(500_000, "playing", NaN, "unknown")).qualified).toBe(false);
    observer.observe(s(0, "playing", 60, "new"));
    expect(observer.observe(s(30_000, "playing", 60, "new")).qualified).toBe(true);
  });
});
