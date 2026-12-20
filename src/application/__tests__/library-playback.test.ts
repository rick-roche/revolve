import { describe, expect, it, vi } from "vitest";
import { prepareLibraryPlayback, prepareLibraryMixPlayback } from "../library-playback";
import type { AlbumSession } from "../album-session";

describe("cached library playback", () => {
  it("resolves every cached mix track and preserves its order", async () => {
    const preparePlayTracks = vi.fn(async () => ({ rooms: ["Kitchen"], play: vi.fn() }));
    const getPlaybackSource = vi.fn((_albumId: string, trackId: string) => ({
      albumKey: `sonos:album:${encodeURIComponent("A:ALBUM/a")}`,
      trackKey: `sonos:track:${encodeURIComponent(`A:ALBUM/a/${trackId}`)}`,
    }));
    await prepareLibraryMixPlayback(
      [{ albumId: "a", id: "two" }, { albumId: "a", id: "one" }],
      getPlaybackSource, { preparePlayTracks },
    );
    expect(preparePlayTracks).toHaveBeenCalledWith([
      { albumId: "A:ALBUM/a", trackId: "two" },
      { albumId: "A:ALBUM/a", trackId: "one" },
    ]);
  });
  it("resolves Sonos source IDs and prepares a selected track without issuing playback", async () => {
    const play = vi.fn(async () => {});
    const preparePlayAlbum = vi.fn(async () => ({ rooms: ["Kitchen"], play }));
    const session: AlbumSession = {
      listAlbums: vi.fn(async cursor => cursor === null
        ? { albums: [{ id: "A:ALBUM/other", title: "Other", artist: "Artist" }], nextCursor: "20" }
        : { albums: [{ id: "A:ALBUM/A&B", title: "Album", artist: "Artist" }], nextCursor: null }),
      getAlbum: vi.fn(async () => ({ id: "A:ALBUM/A&B", title: "Album", artist: "Artist", tracks: [{ id: "track/1", title: "Track", disc: 1, position: 1 }] })),
      getState: vi.fn(), preparePlayAlbum, appendAlbum: vi.fn(), control: vi.fn(),
    };
    const source = { albumKey: `sonos:album:${encodeURIComponent("A:ALBUM/A&B")}`, trackKey: `sonos:track:${encodeURIComponent("A:ALBUM/A&B/track/1")}` };
    const prepared = await prepareLibraryPlayback("sonos", source, session);
    expect(preparePlayAlbum).toHaveBeenCalledWith("A:ALBUM/A&B", "track/1");
    expect(prepared.rooms).toEqual(["Kitchen"]);
    expect(play).not.toHaveBeenCalled();
    await prepared.play();
    expect(play).toHaveBeenCalledOnce();
  });

  it("rejects a track source belonging to another album before playback", async () => {
    const session = { preparePlayAlbum: vi.fn() } as unknown as AlbumSession;
    await expect(prepareLibraryPlayback("sonos", {
      albumKey: `sonos:album:${encodeURIComponent("A:ALBUM/a")}`,
      trackKey: `sonos:track:${encodeURIComponent("A:ALBUM/b/track")}`,
    }, session)).rejects.toThrow(/track/i);
    expect(session.preparePlayAlbum).not.toHaveBeenCalled();
  });
});
