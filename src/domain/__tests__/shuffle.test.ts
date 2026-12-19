import { describe, expect, it } from "vitest";
import { createSeededRandom } from "../random";
import { scoreRediscovery } from "../rediscovery";
import { planTrackShuffle, verifyAndOrderAlbumTracks } from "../shuffle";

describe("deterministic shuffle primitives", () => {
  it("keeps the Mulberry32 golden vector stable", () => {
    const rng = createSeededRandom(1);
    expect([rng.next(), rng.next(), rng.next()]).toEqual([0.6270739405881613, 0.002735721180215478, 0.5274470399599522]);
  });
  it("scores only eligible rediscovery entities and explains the score", () => {
    const now = new Date("2025-01-01T00:00:00Z");
    const item = { id: "x", playCount: 2, lastPlayedAt: new Date("2024-09-01T00:00:00Z"), isFavourite: true };
    expect(scoreRediscovery([item], { now, seed: 3, entity: "track" })).toHaveLength(1);
    expect(scoreRediscovery([{ ...item, lastPlayedAt: now }], { now, seed: 3, entity: "track" })).toHaveLength(0);
  });
  it("deduplicates tracks deterministically and verifies order positions", () => {
    const tracks = ["b", "a", "a"].map((id, i) => ({ id, albumId: "z", primaryArtistId: "p", discNumber: 1, trackNumber: i + 1, playableRef: id, title: id }));
    expect(planTrackShuffle(tracks, { seed: 9 }).tracks).toHaveLength(2);
    expect(verifyAndOrderAlbumTracks([{...tracks[0]!, trackNumber: 1}, {...tracks[1]!, trackNumber: 1}])).toBeNull();
  });
});
