import { describe, expect, it } from "vitest";
import { createSonosAlbums, personalSonosHost } from "../upnp-albums";

const didl = (entries: string) => `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/">${entries}</DIDL-Lite>`;
const container = (id: string, title: string, extra = "") => `<container id="${id}"><dc:title>${title}</dc:title>${extra}</container>`;
const browseResponse = (result: string, returned: number, total = returned, updateId = 4) =>
  `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:BrowseResponse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1"><Result>${result.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</Result><NumberReturned>${returned}</NumberReturned><TotalMatches>${total}</TotalMatches><UpdateID>${updateId}</UpdateID></u:BrowseResponse></s:Body></s:Envelope>`;
const topology = `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:GetZoneGroupStateResponse xmlns:u="urn:schemas-upnp-org:service:ZoneGroupTopology:1"><ZoneGroupState>&lt;ZoneGroups&gt;&lt;ZoneGroup Coordinator="RINCON_0123456789AB01400"&gt;&lt;ZoneGroupMember UUID="RINCON_0123456789AB01400" Location="http://${personalSonosHost}:1400/xml/device_description.xml"/&gt;&lt;/ZoneGroup&gt;&lt;/ZoneGroups&gt;</ZoneGroupState></u:GetZoneGroupStateResponse></s:Body></s:Envelope>`;

function fixtureFetch(overrides: Record<string, string> = {}) {
  return async (_url: string, init: { body: string }) => {
    const body = init.body;
    if (body.includes("<u:GetZoneGroupState")) return { ok: true, status: 200, text: async () => topology };
    const match = body.match(/<ObjectID>(.*?)<\/ObjectID>.*?<StartingIndex>(\d+)<\/StartingIndex>/s);
    if (!match) throw new Error("Unexpected synthetic request");
    const id = match[1]!;
    const response = overrides[`${id}:${match[2]}`];
    if (!response) throw new Error(`Missing synthetic response for ${id}`);
    return { ok: true, status: 200, text: async () => response };
  };
}

describe("complete Sonos catalogue acquisition", () => {
  it("confirms each appended queue track with a targeted Browse", async () => {
    const requests: { objectId: string; start: string; count: string; afterInsert: boolean }[] = [];
    let added = false;
    const data = {
      "A:ALBUM:0": browseResponse(didl(container("A:ALBUM/a", "Album")), 1),
      "A:ALBUM/a:0": browseResponse(didl('<item id="a1"><dc:title>Track</dc:title><res>x-file-cifs://nas/music/a</res></item>'), 1),
    };
    const fetchFn = async (url: string, init: { body: string }) => {
      const match = init.body.match(/<ObjectID>(.*?)<\/ObjectID>.*?<StartingIndex>(\d+)<\/StartingIndex>.*?<RequestedCount>(\d+)<\/RequestedCount>/s);
      if (match) {
        requests.push({ objectId: match[1]!, start: match[2]!, count: match[3]!, afterInsert: added });
        const response = data[`${match[1]}:${match[2]}` as keyof typeof data] ??
          (match[1] === "Q:0" && match[3] === "1" && added
            ? browseResponse(didl('<item id="Q:0/1"><res>x-file-cifs://nas/music/a</res></item>'), 1, 1, 5)
            : match[1] === "Q:0" && match[3] === "1"
              ? browseResponse(didl(""), 0, 0, 4)
            : browseResponse(didl(""), 0, 0, 4));
        return { ok: true, status: 200, text: async () => response };
      }
      const action = init.body.match(/<u:(\w+)/)?.[1];
      if (action === "GetZoneGroupState") return { ok: true, status: 200, text: async () => topology };
      if (action === "GetTransportInfo") return { ok: true, status: 200, text: async () =>
        `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:GetTransportInfoResponse xmlns:u="urn:schemas-upnp-org:service:AVTransport:1"><CurrentTransportState>STOPPED</CurrentTransportState><CurrentTransportStatus>OK</CurrentTransportStatus></u:GetTransportInfoResponse></s:Body></s:Envelope>` };
      if (action === "AddURIToQueue") { added = true; return { ok: true, status: 200, text: async () =>
        `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:AddURIToQueueResponse xmlns:u="urn:schemas-upnp-org:service:AVTransport:1"><FirstTrackNumberEnqueued>1</FirstTrackNumberEnqueued><NumTracksAdded>1</NumTracksAdded><NewQueueLength>1</NewQueueLength></u:AddURIToQueueResponse></s:Body></s:Envelope>` };
      }
      throw new Error(`Unexpected synthetic action ${action} at ${url}`);
    };
    const catalogue = createSonosAlbums(personalSonosHost, fetchFn);
    await catalogue.listAlbums(null);
    await catalogue.appendAlbum("A:ALBUM/a");
    expect(requests.filter(request => request.objectId === "Q:0" && Number(request.count) > 1)).toHaveLength(1);
    expect(requests.filter(({ objectId, afterInsert }) => objectId === "Q:0" && afterInsert)
      .map(({ start, count }) => [start, count])).toEqual([["0", "1"]]);
  });

  it("preserves album and track order without publishing unverified genres", async () => {
    const albums = didl(
      container("A:ALBUM/a", "Album A", "<r:albumArtist>Artist A</r:albumArtist><upnp:albumArtURI>http://unsafe.invalid/a</upnp:albumArtURI>") +
      container("A:ALBUM/b", "Album B", "<r:albumArtist>Artist B</r:albumArtist>"),
    );
    const genres = didl(container("A:GENRE/g", "Jazz", "<upnp:class>object.container.genre.musicGenre</upnp:class>"));
    const track = (id: string, title: string, uri: string) =>
      `<item id="${id}"><dc:title>${title}</dc:title><upnp:artist>Track Artist</upnp:artist><res>${uri}</res></item>`;
    const data: Record<string, string> = {
      "A:ALBUM:0": browseResponse(albums, 2),
      "A:ALBUM/a:0": browseResponse(didl(track("a1", "Two", "x-file-cifs://nas/music/2") + track("a2", "One", "x-file-cifs://nas/music/1")), 2),
      "A:ALBUM/b:0": browseResponse(didl(track("b1", "B", "x-file-cifs://nas/music/b")), 1),
      "A:GENRE:0": browseResponse(genres, 1),
      "A:GENRE/g:0": browseResponse(didl(container("A:ALBUM/b", "Album B", "<upnp:class>object.container.album.musicAlbum</upnp:class>")), 1),
    };
    const result = await createSonosAlbums(personalSonosHost, fixtureFetch(data)).getCompleteCatalogue();
    expect(result.albums.map(album => album.id)).toEqual(["A:ALBUM/a", "A:ALBUM/b"]);
    expect(result.albums[0]?.artist).toBe("Artist A");
    expect(result.albums[0]?.tracks.map(track => track.title)).toEqual(["Two", "One"]);
    expect(result.albums[0]?.tracks[0]).toMatchObject({ artist: "Track Artist", uri: "x-file-cifs://nas/music/2" });
    expect(result.albums[0]?.tracks[0]).not.toHaveProperty("disc");
    expect(result.albums[0]?.tracks[0]).not.toHaveProperty("position");
    expect(result.genres).toEqual([]);
    expect(result.albums[0]).not.toHaveProperty("artwork");
    expect(result.albums[1]).not.toHaveProperty("artwork");
  });

  it("extracts a release year from album dates and media folders", async () => {
    const data = {
      "A:ALBUM:0": browseResponse(didl(
        container("A:ALBUM/date", "Dated", "<dc:date>2003-02-01</dc:date>") +
        container("A:ALBUM/path", "Folder"),
      ), 2),
      "A:ALBUM/date:0": browseResponse(didl('<item id="d"><dc:title>Track</dc:title><res>x-file-cifs://host/none/track.flac</res></item>'), 1),
      "A:ALBUM/path:0": browseResponse(didl('<item id="p"><dc:title>Track</dc:title><res>x-file-cifs://host/Album (1998)/1984.flac</res></item>'), 1),
    };
    const result = await createSonosAlbums(personalSonosHost, fixtureFetch(data)).getCompleteCatalogue();
    expect(result.albums.map(album => album.releaseYear)).toEqual([2003, 1998]);
  });

  it("does not browse unverified genre hierarchies", async () => {
    const data = {
      "A:ALBUM:0": browseResponse(didl(container("A:ALBUM/a", "Album")), 1),
      "A:ALBUM/a:0": browseResponse(didl('<item id="a1"><dc:title>Track</dc:title><res>x-file-cifs://nas/music/a</res></item>'), 1),
      "A:GENRE:0": browseResponse(didl(container("A:GENRE/g", "Jazz", "<upnp:class>object.container.genre.musicGenre</upnp:class>")), 1),
      "A:GENRE/g:0": browseResponse(didl(container("A:ALBUM/missing", "Missing", "<upnp:class>object.container.album.musicAlbum</upnp:class>")), 1),
    };
    const calls: string[] = [];
    const fetchFn = async (url: string, init: { body: string }) => {
      const id = init.body.match(/<ObjectID>(.*?)<\/ObjectID>/)?.[1];
      if (id) calls.push(id);
      return fixtureFetch(data)(url, init);
    };
    const result = await createSonosAlbums(personalSonosHost, fetchFn).getCompleteCatalogue();
    expect(result.genres).toEqual([]);
    expect(calls).not.toContain("A:GENRE");
    expect(calls).not.toContain("A:GENRE/g");
  });

  it("imports repeated album IDs once when only their artwork differs", async () => {
    const data = {
      "A:ALBUM:0": browseResponse(didl(
        container("A:ALBUM/a", "Album", "<upnp:albumArtURI>/art/1</upnp:albumArtURI>") +
        container("A:ALBUM/a", "Album", "<upnp:albumArtURI>/art/2</upnp:albumArtURI>"),
      ), 2),
      "A:ALBUM/a:0": browseResponse(didl('<item id="a1"><dc:title>Track</dc:title><res>x-file-cifs://nas/music/a</res></item>'), 1),
    };
    const result = await createSonosAlbums(personalSonosHost, fixtureFetch(data)).getCompleteCatalogue();
    expect(result.albums).toHaveLength(1);
    expect(result.albums[0]?.tracks).toHaveLength(1);
  });

  it("rejects repeated album IDs with conflicting titles", async () => {
    const data = {
      "A:ALBUM:0": browseResponse(didl(
        container("A:ALBUM/a", "First") + container("A:ALBUM/a", "Second"),
      ), 2),
      "A:ALBUM/a:0": browseResponse(didl('<item id="a1"><dc:title>Track</dc:title><res>x-file-cifs://nas/music/a</res></item>'), 1),
    };
    await expect(createSonosAlbums(personalSonosHost, fixtureFetch(data)).getCompleteCatalogue()).rejects.toThrow(/ambiguous album/i);
  });

  it("rejects catalogue pages whose UpdateID changes", async () => {
    const pages = {
      "A:ALBUM:0": browseResponse(didl(container("A:ALBUM/a", "Album")), 1, 2, 4),
      "A:ALBUM:1": browseResponse(didl(container("A:ALBUM/b", "Album B")), 1, 2, 5),
    };
    await expect(createSonosAlbums(personalSonosHost, fixtureFetch(pages)).getCompleteCatalogue()).rejects.toThrow(/changed/i);
  });

  it("accepts x-smb, http local shares, and x-file-cifs paths containing spaces", async () => {
    const albums = didl(container("A:ALBUM/a", "Album A"));
    const track = (id: string, title: string, uri: string) =>
      `<item id="${id}"><dc:title>${title}</dc:title><res>${uri}</res></item>`;
    const data: Record<string, string> = {
      "A:ALBUM:0": browseResponse(albums, 1),
      "A:ALBUM/a:0": browseResponse(
        didl(
          track("t1", "One", "x-file-cifs://nas/music/Artist Name/01 Track.flac") +
          track("t2", "Two", "x-smb://nas/music/02%20Track.flac") +
          track("t3", "Three", "http://192.168.1.10:3400/music/03.flac"),
        ),
        3,
      ),
    };
    const result = await createSonosAlbums(personalSonosHost, fixtureFetch(data)).getCompleteCatalogue();
    expect(result.albums[0]?.tracks.map(t => t.uri)).toEqual([
      "x-file-cifs://nas/music/Artist Name/01 Track.flac",
      "x-smb://nas/music/02%20Track.flac",
      "http://192.168.1.10:3400/music/03.flac",
    ]);
  });

  it("imports a Sonos x-file-cifs resource with an empty authority without rewriting it", async () => {
    const uri = "x-file-cifs:///music/Artist/Track.flac";
    const data = {
      "A:ALBUM:0": browseResponse(didl(container("A:ALBUM/a", "Album")), 1),
      "A:ALBUM/a:0": browseResponse(didl(`<item id="a1"><dc:title>Track</dc:title><res>${uri}</res></item>`), 1),
    };
    const result = await createSonosAlbums(personalSonosHost, fixtureFetch(data)).getCompleteCatalogue();
    expect(result.albums[0]?.tracks[0]?.uri).toBe(uri);
  });

  it("imports a three-slash x-file-cifs URI with a one-character path", async () => {
    const data = {
      "A:ALBUM:0": browseResponse(didl(container("A:ALBUM/a", "Album")), 1),
      "A:ALBUM/a:0": browseResponse(didl('<item id="a1"><dc:title>Track</dc:title><res>x-file-cifs:///a</res></item>'), 1),
    };
    const result = await createSonosAlbums(personalSonosHost, fixtureFetch(data)).getCompleteCatalogue();
    expect(result.albums[0]?.tracks[0]?.uri).toBe("x-file-cifs:///a");
  });

  it("bounds remembered album summaries and refreshes the least-recently-used entry", async () => {
    const entries = Array.from({ length: 520 }, (_, index) =>
      container(`A:ALBUM/${index}`, `Album ${index}`),
    );
    const data: Record<string, string> = {};
    for (let start = 0; start < entries.length; start += 20) {
      const page = entries.slice(start, start + 20);
      data[`A:ALBUM:${start}`] = browseResponse(didl(page.join("")), page.length, entries.length);
    }
    for (let index = 0; index < entries.length; index++) {
      data[`A:ALBUM/${index}:0`] = browseResponse(didl(`<item id="t${index}"><dc:title>Track</dc:title><res>x-file-cifs://nas/${index}</res></item>`), 1);
    }
    const catalogue = createSonosAlbums(personalSonosHost, fixtureFetch(data));
    await catalogue.listAlbums(null);
    for (let start = 20; start < 500; start += 20) await catalogue.listAlbums(String(start));
    await catalogue.getAlbum("A:ALBUM/0");
    await catalogue.listAlbums("500");
    await expect(catalogue.getAlbum("A:ALBUM/20")).rejects.toThrow(/browse the Sonos library/i);
  });

  it("rejects an aborted catalogue read", async () => {
    const data = {
      "A:ALBUM:0": browseResponse(didl(container("A:ALBUM/a", "Album")), 1),
      "A:ALBUM/a:0": browseResponse(didl('<item id="a1"><dc:title>Track</dc:title><res>x-file-cifs://nas/music/a</res></item>'), 1),
    };
    const controller = new AbortController();
    controller.abort();
    await expect(createSonosAlbums(personalSonosHost, fixtureFetch(data)).getCompleteCatalogue(controller.signal)).rejects.toThrow(/cancelled/i);
  });
});
