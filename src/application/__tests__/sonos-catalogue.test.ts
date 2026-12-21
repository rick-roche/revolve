import { describe, expect, it } from "vitest";
import { createSonosCatalogueSource } from "../sonos-catalogue";
import { personalSonosHost } from "../../providers/sonos/upnp-albums";

const didl = (entries: string) => `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/">${entries}</DIDL-Lite>`;
const container = (id: string, title: string, extra = "") => `<container id="${id}"><dc:title>${title}</dc:title>${extra}</container>`;
const response = (result: string, returned: number, total = returned, updateId = 9) =>
  `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:BrowseResponse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1"><Result>${result.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</Result><NumberReturned>${returned}</NumberReturned><TotalMatches>${total}</TotalMatches><UpdateID>${updateId}</UpdateID></u:BrowseResponse></s:Body></s:Envelope>`;
const topology = `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:GetZoneGroupStateResponse xmlns:u="urn:schemas-upnp-org:service:ZoneGroupTopology:1"><ZoneGroupState>&lt;ZoneGroups&gt;&lt;ZoneGroup Coordinator="RINCON_0123456789AB01400"&gt;&lt;ZoneGroupMember UUID="RINCON_0123456789AB01400" Location="http://${personalSonosHost}:1400/xml/device_description.xml"/&gt;&lt;/ZoneGroup&gt;&lt;/ZoneGroups&gt;</ZoneGroupState></u:GetZoneGroupStateResponse></s:Body></s:Envelope>`;

describe("Sonos catalogue source mapping", () => {
  it("maps a complete read-only snapshot into the catalogue source page", async () => {
    const data: Record<string, string> = {
      "A:ALBUM:0": response(didl(
        container("A:ALBUM/a", "Record A", "<r:albumArtist>  Same Artist </r:albumArtist><upnp:albumArtURI>/getaa?id=7</upnp:albumArtURI>") +
        container("A:ALBUM/b", "Record B", '<r:albumArtist>same artist</r:albumArtist><dc:date>2003</dc:date>'),
      ), 2),
      "A:ALBUM/a:0": response(didl(
        '<item id="track/a"><dc:title>First</dc:title><upnp:artist>Same Artist</upnp:artist><res>x-file-cifs://nas/music/first.flac</res></item>' +
        '<item id="track/b"><dc:title>Second</dc:title><upnp:originalTrackNumber>8</upnp:originalTrackNumber><res>x-file-cifs://nas/music/second.flac</res></item>',
      ), 2),
      "A:ALBUM/b:0": response(didl('<item id="track/c"><dc:title>Third</dc:title><res>x-file-cifs://nas/music/third.flac</res></item>'), 1),
    };
    const actions: string[] = [];
    const objects: string[] = [];
    const fetchFn = async (_url: string, init: { body: string }) => {
      const action = init.body.match(/<u:([A-Za-z]+)(?:\s|>)/)?.[1];
      if (!action) throw new Error("Missing SOAP action");
      actions.push(action);
      if (action === "GetZoneGroupState") return { ok: true, status: 200, text: async () => topology };
      const id = init.body.match(/<ObjectID>(.*?)<\/ObjectID>/)?.[1];
      if (id) objects.push(id);
      const index = init.body.match(/<StartingIndex>(\d+)<\/StartingIndex>/)?.[1];
      const xml = data[`${id}:${index}`];
      if (!xml) throw new Error(`Missing fixture ${id}:${index}`);
      return { ok: true, status: 200, text: async () => xml };
    };

    const page = await createSonosCatalogueSource(personalSonosHost, fetchFn).fetchPage(null);

    expect(page.nextCursor).toBeNull();
    expect(page.counts).toEqual({ artists: 1, genres: 0, albums: 2, tracks: 3 });
    expect(page.snapshot.artists).toEqual([{ sourceKey: "sonos:artist:same%20artist", name: "Same Artist" }]);
    expect(page.snapshot.genres).toEqual([]);
    expect(createSonosCatalogueSource(personalSonosHost, fetchFn).genreCoverage).toBe("unverified");
    expect(objects).not.toContain("A:GENRE");
    expect(objects).not.toContain("A:GENRE/g");
    expect(page.snapshot.albums).toEqual([
       { sourceKey: "sonos:album:A%3AALBUM%2Fa", title: "Record A", albumArtistKey: "sonos:artist:same%20artist", artworkUri: "/getaa?id=7" },
      { sourceKey: "sonos:album:A%3AALBUM%2Fb", title: "Record B", albumArtistKey: "sonos:artist:same%20artist", releaseYear: 2003 },
    ]);
    expect(page.snapshot.tracks).toEqual([
       { sourceKey: "sonos:track:A%3AALBUM%2Fa%2Ftrack%2Fa", albumKey: "sonos:album:A%3AALBUM%2Fa", title: "First", sourceOrder: 0, artistKeys: ["sonos:artist:same%20artist"], playableRef: "x-file-cifs://nas/music/first.flac" },
       { sourceKey: "sonos:track:A%3AALBUM%2Fa%2Ftrack%2Fb", albumKey: "sonos:album:A%3AALBUM%2Fa", title: "Second", sourceOrder: 1, trackNumber: 8, playableRef: "x-file-cifs://nas/music/second.flac" },
       { sourceKey: "sonos:track:A%3AALBUM%2Fb%2Ftrack%2Fc", albumKey: "sonos:album:A%3AALBUM%2Fb", title: "Third", sourceOrder: 0, playableRef: "x-file-cifs://nas/music/third.flac" },
    ]);
    expect(actions).not.toContain("SetAVTransportURI");
    expect(actions).not.toContain("AddURIToQueue");
    expect(actions.every(action => action === "Browse" || action === "GetZoneGroupState")).toBe(true);
  });
});
