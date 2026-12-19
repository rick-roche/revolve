import { describe, expect, it, vi } from "vitest";
import { prepareLibraryPlayback } from "../library-playback";
import type { AlbumSession } from "../album-session";

describe("cached library playback", () => {
  it("resolves Sonos source IDs and prepares a selected track without issuing playback", async () => {
    const playAlbum = vi.fn(async () => {});
    const session: AlbumSession = {
      listAlbums: vi.fn(async cursor => cursor === null
        ? { albums: [{ id: "A:ALBUM/other", title: "Other", artist: "Artist" }], nextCursor: "20" }
        : { albums: [{ id: "A:ALBUM/A&B", title: "Album", artist: "Artist" }], nextCursor: null }),
      getAlbum: vi.fn(async () => ({ id: "A:ALBUM/A&B", title: "Album", artist: "Artist", tracks: [{ id: "track/1", title: "Track", disc: 1, position: 1 }] })),
      getState: vi.fn(), playAlbum, appendAlbum: vi.fn(), control: vi.fn(),
    };
    const source = { albumKey: `sonos:album:${encodeURIComponent("A:ALBUM/A&B")}`, trackKey: `sonos:track:${encodeURIComponent("A:ALBUM/A&B/track/1")}` };
    const prepared = await prepareLibraryPlayback("sonos", source, session);
    expect(playAlbum).not.toHaveBeenCalled();
    await prepared.play();
    expect(playAlbum).toHaveBeenCalledWith("A:ALBUM/A&B", "track/1");
  });

  it("rejects a track source belonging to another album before playback", async () => {
    const session = { playAlbum: vi.fn() } as unknown as AlbumSession;
    await expect(prepareLibraryPlayback("sonos", {
      albumKey: `sonos:album:${encodeURIComponent("A:ALBUM/a")}`,
      trackKey: `sonos:track:${encodeURIComponent("A:ALBUM/b/track")}`,
    }, session)).rejects.toThrow(/track/i);
    expect(session.playAlbum).not.toHaveBeenCalled();
  });
});
