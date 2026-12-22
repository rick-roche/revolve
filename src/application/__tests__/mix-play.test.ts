import { describe, expect, it } from "vitest";
import { createSeededRandom } from "../../domain/random";
import { planAlbumShuffle, type ShufflePlan } from "../../domain/shuffle";
import { SimulatorProvider } from "../../providers/simulator/simulator-provider";
import { executeMixPlan } from "../mix-play";

const provider = () => new SimulatorProvider({ count: 10, random: createSeededRandom(17) });
const oneTrackPlan = (p: SimulatorProvider, disableNativeShuffle = false): ShufflePlan => ({
  tracks: [{ id: "sim-track-0", albumId: "sim-album-0", primaryArtistId: "a", discNumber: 1, trackNumber: 1, playableRef: "sim-track-0", title: "Track" }],
  totalEligibleCount: 1, queuedCount: 1, remainingEligibleCount: 0, skippedAlbums: [], disableNativeShuffle,
});

describe("executeMixPlan", () => {
  it("does not issue playback commands for an empty plan", async () => {
    const p = provider();
    const execute = p.execute.bind(p);
    let calls = 0;
    p.execute = async command => { calls++; return execute(command); };
    const plan = { ...oneTrackPlan(p), tracks: [], queuedCount: 0 };
    expect(await executeMixPlan({ provider: p, targetId: "sim-room-0", plan, idGenerator: () => "cmd" })).toMatchObject({ status: "empty" });
    expect(calls).toBe(0);
  });

  it("plays the ordered tracks of a complete album with native shuffle disabled", async () => {
    const p = provider();
    const album = p.catalogue.albums[0]!;
    const tracks = p.catalogue.tracks.filter(t => t.albumKey === album.sourceKey).map(t => ({
      id: t.sourceKey, albumId: t.albumKey, primaryArtistId: album.albumArtistKey,
      discNumber: t.discNumber, trackNumber: t.trackNumber, playableRef: t.playableRef, title: t.title,
    }));
    const plan = planAlbumShuffle([{ id: album.sourceKey, title: album.title, tracks, orderVerified: true, playCount: 0, lastPlayedAt: new Date(0), isFavourite: false }], { seed: 1 });
    const outcome = await executeMixPlan({ provider: p, targetId: "sim-room-0", plan, idGenerator: () => crypto.randomUUID() });
    expect(outcome).toMatchObject({ status: "confirmed" });
    const queue = await p.getQueue("sim-room-0");
    expect(queue).toMatchObject({ ok: true, value: { items: tracks.map(t => ({ trackId: t.id })) } });
  });

  it("does not replace playback when the selected target is stale", async () => {
    const p = provider();
    let calls = 0;
    const execute = p.execute.bind(p);
    p.execute = async command => { calls++; return execute(command); };
    const result = await executeMixPlan({ provider: p, targetId: "missing", plan: oneTrackPlan(p), idGenerator: () => "cmd" });
    expect(result.status).toBe("failed");
    expect(calls).toBe(0);
  });

  it("rejects a queue containing tracks whose identity is unknown", async () => {
    const p = provider();
    const getQueue = p.getQueue.bind(p);
    p.getQueue = async targetId => {
      const result = await getQueue(targetId);
      if (!result.ok) return result;
      return { ...result, value: { ...result.value, items: [{ occurrenceId: "unknown", title: "Unknown" }] } };
    };
    let calls = 0;
    const execute = p.execute.bind(p);
    p.execute = async command => { calls++; return execute(command); };

    const result = await executeMixPlan({ provider: p, targetId: "sim-room-0", plan: oneTrackPlan(p), idGenerator: () => "cmd" });

    expect(result).toMatchObject({ status: "failed", message: "Queue contains unknown tracks." });
    expect(calls).toBe(0);
  });

  it("does not replace externally sourced playback", async () => {
    const p = provider();
    const getState = p.getState.bind(p);
    p.getState = async targetId => {
      const result = await getState(targetId);
      return result.ok ? { ...result, value: { ...result.value, source: "external" } } : result;
    };

    const result = await executeMixPlan({ provider: p, targetId: "sim-room-0", plan: oneTrackPlan(p), idGenerator: () => "cmd" });

    expect(result).toMatchObject({ status: "failed", message: "External or unavailable playback cannot be replaced." });
  });

  it("disables supported native shuffle before replacing the queue", async () => {
    const p = provider();
    const listTargets = p.listTargets.bind(p);
    p.listTargets = async () => {
      const result = await listTargets();
      return result.ok ? {
        ...result,
        value: result.value.map(target => ({
          ...target,
          capabilities: { ...target.capabilities, shuffle: { status: "supported" } },
        })),
      } : result;
    };
    const commands: string[] = [];
    const execute = p.execute.bind(p);
    p.execute = async command => {
      commands.push(command.type);
      return execute(command);
    };

    const result = await executeMixPlan({
      provider: p,
      targetId: "sim-room-0",
      plan: { ...oneTrackPlan(p, true), tracks: [{ ...oneTrackPlan(p).tracks[0]!, playableRef: "sim-track-0" }] },
      idGenerator: () => crypto.randomUUID(),
    });

    expect(result.status).toBe("confirmed");
    expect(commands).toEqual(["setShuffle", "replaceQueueAndPlay"]);
  });
});
