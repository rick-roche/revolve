import { describe, expect, it } from "vitest";
import { preflightAlbumPlay } from "../album-play-preflight";

const album = {
  id: "album-1",
  complete: true,
  orderVerified: true,
  tracks: [
    { trackId: "track-1", disc: 1, position: 1 },
    { trackId: "track-2", disc: 1, position: 2 },
    { trackId: "track-3", disc: 2, position: 1 },
  ],
};
const available = album.tracks.map(({ trackId, ...position }) => ({
  available: true as const,
  item: { trackId, providerRef: `ref-${trackId}`, ...position },
}));

describe("preflightAlbumPlay", () => {
  it("plans the verified ordered suffix without changing its order", () => {
    expect(preflightAlbumPlay(album, available, "track-2")).toEqual({
      ok: true,
      items: available.slice(1).map(item => item.item),
      startTrackId: "track-2",
    });
  });

  it("rejects incomplete or ambiguous albums and missing selections", () => {
    expect(preflightAlbumPlay({ ...album, complete: false }, available).ok).toBe(false);
    expect(preflightAlbumPlay({ ...album, tracks: [] }, []).ok).toBe(false);
    expect(preflightAlbumPlay({ ...album, tracks: [album.tracks[0]!, album.tracks[0]!] }, available).ok).toBe(false);
    expect(preflightAlbumPlay(album, available, "missing").ok).toBe(false);
  });

  it("rejects over-limit, unavailable, or mismatched availability before yielding a plan", () => {
    const tooMany = Array.from({ length: 251 }, (_, i) => ({ trackId: `t${i}`, disc: 1, position: i + 1 }));
    expect(preflightAlbumPlay({ ...album, tracks: tooMany }, tooMany.map(({ trackId }) => ({
      available: true as const, item: { trackId, providerRef: `ref-${trackId}` },
    }))).ok).toBe(false);
    expect(preflightAlbumPlay(album, [{ ...available[0], available: false, trackId: "track-1", reason: "missing" }, ...available.slice(1)]).ok).toBe(false);
    expect(preflightAlbumPlay(album, [{ ...available[0]!, item: { ...available[0]!.item, trackId: "other" } }, ...available.slice(1)]).ok).toBe(false);
    expect(preflightAlbumPlay(album, available.slice(0, 2)).ok).toBe(false);
  });

  it("rejects a provider response that marks an album track unavailable even when a duplicate says available", () => {
    const unavailable = { available: false as const, trackId: "track-1", reason: "missing" };
    expect(preflightAlbumPlay(album, [unavailable, ...available]).ok).toBe(false);
    expect(preflightAlbumPlay(album, [...available, unavailable]).ok).toBe(false);
  });

  it("rejects malformed or duplicate provider responses", () => {
    expect(preflightAlbumPlay(album, [...available, { available: true, item: { trackId: "track-4", providerRef: "ref" } }]).ok).toBe(false);
    expect(preflightAlbumPlay(album, [available[0]!, available[0]!, available[2]!]).ok).toBe(false);
    expect(preflightAlbumPlay(album, [{ available: true, item: { trackId: "track-1", providerRef: "" } }, ...available.slice(1)]).ok).toBe(false);
  });

  it("rejects playable references whose reported disc or position disagrees with the verified album", () => {
    expect(preflightAlbumPlay(album, [{ ...available[0]!, item: { ...available[0]!.item, disc: 2 } }, ...available.slice(1)]).ok).toBe(false);
    expect(preflightAlbumPlay(album, [{ ...available[0]!, item: { ...available[0]!.item, position: 2 } }, ...available.slice(1)]).ok).toBe(false);
  });
});
