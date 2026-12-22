import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAlbumSession, createDemoAlbumSession, type AlbumSession } from "../album-session";

async function playAlbum(session: AlbumSession, id: string, trackId?: string) {
  const prepared = await session.preparePlayAlbum(id, trackId);
  await prepared.play();
}

describe("createAlbumSession", () => {
  it("accepts any valid IPv4 speaker host and rejects invalid addresses", () => {
    expect(() => createAlbumSession("192.168.2.193", offline().fetchFn)).not.toThrow();
    expect(() => createAlbumSession("999.168.2.193", offline().fetchFn)).toThrow(/valid IPv4/);
  });

  it("browses album details in speaker order and decodes escaped XML fields", async () => {
    const speaker = offline();
    const session = createAlbumSession("192.168.1.193", speaker.fetchFn);
    expect(await session.listAlbums(null)).toEqual({
      albums: [{ id: "A:ALBUM/A&B", title: "A & B", artist: "The Artist" }],
      nextCursor: null,
    });
    expect((await session.getAlbum("A:ALBUM/A&B")).tracks).toEqual([
      { id: "t2", title: "Second on disc one", disc: 1, position: 2 },
      { id: "t1", title: "First on disc two", disc: 2, position: 1 },
    ]);
  });

  it("shows repeated album IDs once when their title and artist match", async () => {
    const speaker = offline();
    speaker.albumEntries = album + album.replace("</container>", "<upnp:albumArtURI>/art/2</upnp:albumArtURI></container>");
    const session = createAlbumSession(host, speaker.fetchFn);
    expect(await session.listAlbums(null)).toEqual({
      albums: [{ id: "A:ALBUM/A&B", title: "A & B", artist: "The Artist" }],
      nextCursor: null,
    });
    expect((await session.getAlbum("A:ALBUM/A&B")).tracks).toHaveLength(2);
  });

  it("rejects repeated album IDs with conflicting metadata", async () => {
    const speaker = offline();
    speaker.albumEntries = album + album.replace("The Artist", "Another Artist");
    await expect(createAlbumSession(host, speaker.fetchFn).listAlbums(null)).rejects.toThrow(/ambiguous album/i);
  });

  it("reads player state, including the Sonos PlayMode field", async () => {
    const session = createAlbumSession("192.168.1.193", offline().fetchFn);
    expect(await session.getState()).toEqual({
      status: "stopped", title: "Current track", queueCount: 4, playMode: "SHUFFLE_NOREPEAT",
    });
  });

  it("reports valid position and duration from the current Sonos track", async () => {
    const speaker = offline();
    speaker.positionInfo = "<RelTime>0:01:12</RelTime><TrackDuration>0:03:45</TrackDuration>";
    const state = await createAlbumSession(host, speaker.fetchFn).getState();
    expect(state).toMatchObject({ positionSeconds: 72, durationSeconds: 225 });
  });

  it("allows reading state when the room becomes grouped", async () => {
    const speaker = offline();
    const session = createAlbumSession("192.168.1.193", speaker.fetchFn);
    await session.listAlbums(null);
    speaker.grouped = true;
    await expect(session.getState()).resolves.toMatchObject({ status: "stopped" });
    expect(speaker.actions).toEqual(["Browse", "GetZoneGroupState", "GetTransportInfo", "GetTransportSettings", "Browse", "GetPositionInfo"]);
  });

  it("resumes, pauses, and stops the existing queue without changing it or its mode", async () => {
    const speaker = offline();
    const session = createAlbumSession(host, speaker.fetchFn);
    for (const [command, status] of [["play", "playing"], ["pause", "paused"], ["stop", "stopped"]] as const) {
      await session.control(command);
      expect(await session.getState()).toMatchObject({ status, queueCount: 4, playMode: "SHUFFLE_NOREPEAT" });
    }
    expect(speaker.writes).toEqual(["Play", "Pause", "Stop"]);
    expect(speaker.queue).toEqual(["old1", "old2", "old3", "old4"]);
  });

  it("replaces the full queue in Browse order, normalizes mode after selecting it, and plays the requested track", async () => {
    const speaker = offline();
    const session = createAlbumSession(host, speaker.fetchFn);
    await session.listAlbums(null);
    await playAlbum(session, "A:ALBUM/A&B", "t1");
    expect(speaker.queue).toEqual(["t2", "t1"]);
    expect(speaker.writes).toEqual([
      "RemoveAllTracksFromQueue", "AddURIToQueue", "AddURIToQueue",
      "SetAVTransportURI", "SetPlayMode", "Seek", "Play",
    ]);
    expect(speaker.selected).toBe(2);
    expect(await session.getState()).toMatchObject({ status: "playing", queueCount: 2, playMode: "NORMAL" });
  });

  it("allows paused transport while preparing playback, but aborts if another controller starts playback", async () => {
    const speaker = offline();
    const session = createAlbumSession(host, speaker.fetchFn);
    await session.listAlbums(null);
    speaker.pausedAfterQueueSelection = true;
    await expect(playAlbum(session, "A:ALBUM/A&B")).resolves.toBeUndefined();
    expect(speaker.status).toBe("PLAYING");

    const playingSpeaker = offline();
    const playingSession = createAlbumSession(host, playingSpeaker.fetchFn);
    await playingSession.listAlbums(null);
    playingSpeaker.playingAfterSeek = true;
    await expect(playAlbum(playingSession, "A:ALBUM/A&B")).rejects.toThrow(/unconfirmed after Seek/i);
    expect(playingSpeaker.writes).not.toContain("Play");
  });

  it("replaces the queue with explicitly selected tracks in mix order", async () => {
    const speaker = offline();
    const session = createAlbumSession(host, speaker.fetchFn);
    const prepared = await session.preparePlayTracks([
      { albumId: "A:ALBUM/A&B", trackId: "t1" },
      { albumId: "A:ALBUM/A&B", trackId: "t2" },
    ]);
    expect(speaker.writes).toEqual([]);
    await prepared.play();
    expect(speaker.queue).toEqual(["t1", "t2"]);
    expect(speaker.status).toBe("PLAYING");
  });

  it("does not alter the queue if a mix track has disappeared", async () => {
    const speaker = offline();
    const session = createAlbumSession(host, speaker.fetchFn);
    const prepared = await session.preparePlayTracks([{ albumId: "A:ALBUM/A&B", trackId: "missing" }]);
    await expect(prepared.play()).rejects.toThrow(/no longer available/i);
    expect(speaker.writes).toEqual([]);
  });

  it("does not alter the queue if it changes while a mix confirmation is open", async () => {
    const speaker = offline();
    const session = createAlbumSession(host, speaker.fetchFn);
    const prepared = await session.preparePlayTracks([{ albumId: "A:ALBUM/A&B", trackId: "t1" }]);
    speaker.update += 1;
    await expect(prepared.play()).rejects.toThrow(/queue changed/i);
    expect(speaker.writes).toEqual([]);
  });

  it("can replace a stopped existing queue larger than the resulting queue limit", async () => {
    const speaker = offline();
    speaker.queue = Array.from({ length: 7561 }, (_, index) => `old${index}`);
    const session = createAlbumSession(host, speaker.fetchFn);
    await session.listAlbums(null);
    await playAlbum(session, "A:ALBUM/A&B");
    expect(speaker.queue).toEqual(["t2", "t1"]);
  });

  it("does not append when the resulting queue would exceed the editing limit", async () => {
    const speaker = offline();
    speaker.queue = Array.from({ length: 501 }, (_, index) => `old${index}`);
    const session = createAlbumSession(host, speaker.fetchFn);
    await session.listAlbums(null);
    await expect(session.appendAlbum("A:ALBUM/A&B")).rejects.toThrow(/queue editing limit/i);
    expect(speaker.writes).toEqual([]);
  });

  it("does not change a queue that exceeds the bounded inspection limit", async () => {
    const speaker = offline();
    speaker.queue = Array.from({ length: 10_001 }, (_, index) => `old${index}`);
    const session = createAlbumSession(host, speaker.fetchFn);
    await session.listAlbums(null);
    await expect(playAlbum(session, "A:ALBUM/A&B")).rejects.toThrow(/limit/i);
    expect(speaker.writes).toEqual([]);
  });

  it("appends after existing entries without changing the source or mode", async () => {
    const speaker = offline();
    const session = createAlbumSession(host, speaker.fetchFn);
    await session.listAlbums(null);
    await session.appendAlbum("A:ALBUM/A&B");
    expect(speaker.queue).toEqual(["old1", "old2", "old3", "old4", "t2", "t1"]);
    expect(speaker.writes).toEqual(["AddURIToQueue", "AddURIToQueue"]);
  });

  it("does not seek or play when Sonos fails to turn shuffle off", async () => {
    const speaker = offline();
    speaker.ignorePlayModeWrite = true;
    const session = createAlbumSession(host, speaker.fetchFn);
    await session.listAlbums(null);
    await expect(playAlbum(session, "A:ALBUM/A&B")).rejects.toThrow(/unconfirmed after SetPlayMode/i);
    expect(speaker.mode).toBe("SHUFFLE_NOREPEAT");
    expect(speaker.writes.slice(-1)).toEqual(["SetPlayMode"]);
  });

  it("does not use queue Play when the speaker is stopped on a different source", async () => {
    const speaker = offline();
    speaker.source = "x-rincon-mp3radio://example.test/stream";
    await expect(createAlbumSession(host, speaker.fetchFn).control("play")).rejects.toThrow(/queue source/i);
    expect(speaker.writes).toEqual([]);
  });

  it.each(["wrong position", "wrong URI", "lost reply"] as const)(
    "halts an append after %s without another write or restoration",
    async failure => {
      const speaker = offline();
      speaker.addFailure = failure;
      const session = createAlbumSession(host, speaker.fetchFn);
      await session.listAlbums(null);
      await expect(session.appendAlbum("A:ALBUM/A&B")).rejects.toThrow(/unconfirmed/i);
      expect(speaker.writes).toEqual(["AddURIToQueue"]);
    },
  );

  it.each(["PLAYING", "PAUSED_PLAYBACK"])("prepares without writes, then replaces a %s queue on confirmation", async status => {
    const speaker = offline();
    speaker.status = status;
    const session = createAlbumSession(host, speaker.fetchFn);
    await session.listAlbums(null);
    const prepared = await session.preparePlayAlbum("A:ALBUM/A&B");
    expect(prepared.rooms).toEqual(["Living Room"]);
    expect(speaker.writes).toEqual([]);
    await prepared.play();
    expect(speaker.writes).toEqual([
      "Stop", "RemoveAllTracksFromQueue", "AddURIToQueue",
      "SetAVTransportURI", "SetPlayMode", "Seek", "Play", "AddURIToQueue",
    ]);
    expect(speaker.queue).toEqual(["t2", "t1"]);
    expect(speaker.status).toBe("PLAYING");
  });

  it.each(["queue", "source", "group"])("leaves playback alone if the %s changed while confirmation was open", async changed => {
    const speaker = offline();
    speaker.status = "PLAYING";
    const session = createAlbumSession(host, speaker.fetchFn);
    await session.listAlbums(null);
    const prepared = await session.preparePlayAlbum("A:ALBUM/A&B");
    if (changed === "queue") speaker.update += 1;
    if (changed === "source") speaker.source = "x-rincon-mp3radio://example.test/stream";
    if (changed === "group") speaker.grouped = true;
    await expect(prepared.play()).rejects.toThrow(/changed/i);
    expect(speaker.writes).toEqual([]);
    expect(speaker.status).toBe("PLAYING");
  });

  it("does not clear the queue when the Stop response is lost", async () => {
    const speaker = offline();
    speaker.status = "PLAYING";
    speaker.loseStopReply = true;
    const session = createAlbumSession(host, speaker.fetchFn);
    await session.listAlbums(null);
    const prepared = await session.preparePlayAlbum("A:ALBUM/A&B");
    await expect(prepared.play()).rejects.toThrow(/unconfirmed after Stop/i);
    expect(speaker.writes).toEqual(["Stop"]);
    expect(speaker.queue).toEqual(["old1", "old2", "old3", "old4"]);
  });

  it.each([
    { action: "RemoveAllTracksFromQueue", writes: ["Stop", "RemoveAllTracksFromQueue"], queue: [] },
    { action: "AddURIToQueue", writes: ["Stop", "RemoveAllTracksFromQueue", "AddURIToQueue"], queue: ["t2"] },
  ])("does not start playback or continue editing if $action is unconfirmed", async ({ action, writes, queue }) => {
    const speaker = offline();
    speaker.status = "PLAYING";
    speaker.loseClearReply = action === "RemoveAllTracksFromQueue";
    if (action === "AddURIToQueue") speaker.addFailure = "lost reply";
    const session = createAlbumSession(host, speaker.fetchFn);
    await session.listAlbums(null);
    const prepared = await session.preparePlayAlbum("A:ALBUM/A&B");

    await expect(prepared.play()).rejects.toThrow(`unconfirmed after ${action}`);
    expect(speaker.writes).toEqual(writes);
    expect(speaker.queue).toEqual(queue);
    expect(speaker.status).toBe("STOPPED");
  });

  it("will not append to a queue while transport is active", async () => {
    const speaker = offline();
    speaker.status = "PLAYING";
    const session = createAlbumSession(host, speaker.fetchFn);
    await session.listAlbums(null);
    await expect(session.appendAlbum("A:ALBUM/A&B")).rejects.toThrow(/stopped/i);
    expect(speaker.writes).toEqual([]);
  });

  it("plays catalogue resources with Sonos empty-authority CIFS URIs without rewriting them", async () => {
    const speaker = offline();
    speaker.emptyAuthority = true;
    const session = createAlbumSession(host, speaker.fetchFn);
    await session.listAlbums(null);
    await playAlbum(session, "A:ALBUM/A&B");
    expect(speaker.writes).toContain("Play");
  });

  it("browses directly on a grouped member without topology calls and routes playback/queue to the group coordinator", async () => {
    const memberHost = "192.168.1.194";
    const calls: { host: string; action: string; queue?: boolean }[] = [];
    const speaker = offline();
    const routedFetch: typeof speaker.fetchFn = async (url, init) => {
      const targetHost = new URL(url).hostname;
      const [, action] = new Headers(init?.headers).get("SOAPAction")!.slice(1, -1).split("#");
      calls.push({ host: targetHost, action: action!, ...(String(init?.body).includes("<ObjectID>Q:0</ObjectID>") ? { queue: true } : {}) });
      if (action === "GetZoneGroupState") {
        const payload = `<ZoneGroupState>${escape(
          `<ZoneGroups><ZoneGroup Coordinator="${uuid}" ID="${uuid}:1"><ZoneGroupMember UUID="${uuid}" Location="http://${host}:1400/xml/device_description.xml" ZoneName="Living Room"/><ZoneGroupMember UUID="RINCON_MEMBER" Location="http://${memberHost}:1400/xml/device_description.xml" ZoneName="Kitchen"/></ZoneGroup></ZoneGroups>`,
        )}</ZoneGroupState>`;
        return new Response(`<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:GetZoneGroupStateResponse xmlns:u="urn:schemas-upnp-org:service:ZoneGroupTopology:1">${payload}</u:GetZoneGroupStateResponse></s:Body></s:Envelope>`);
      }
      return speaker.fetchFn(url.replace(memberHost, host), init);
    };

    const session = createAlbumSession(memberHost, routedFetch);
    await session.listAlbums(null);
    expect(calls).toEqual([{ host: memberHost, action: "Browse" }]);

    calls.length = 0;
    await session.control("play");
    expect(calls[0]).toEqual({ host: memberHost, action: "GetZoneGroupState" });
    expect(calls.slice(1).every(c => c.host === host)).toBe(true);
    expect(calls.some(c => c.action === "Play" && c.host === host)).toBe(true);

    calls.length = 0;
    speaker.status = "STOPPED";
    const prepared = await session.preparePlayAlbum("A:ALBUM/A&B");
    expect(prepared.rooms).toEqual(["Living Room", "Kitchen"]);
    await prepared.play();
    const queueReads = calls.filter(call => call.queue);
    expect(queueReads.length).toBeGreaterThan(0);
    expect(queueReads.every(call => call.host === host)).toBe(true);
  });
});

const host = "192.168.1.193";
const uuid = "RINCON_00112233445501400";
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const didl = (entries: string) => `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">${entries}</DIDL-Lite>`;
const album = `<container id="A:ALBUM/A&amp;B"><dc:title>A &amp; B</dc:title><upnp:artist>The Artist</upnp:artist></container>`;
const resource = (file: string) => `x-file-cifs://library/${file}.flac`;
const track = (id: string, title: string, disc: number, position: number, file = id) =>
  `<item id="${id}"><dc:title>${title}</dc:title><upnp:originalDiscNumber>${disc}</upnp:originalDiscNumber><upnp:originalTrackNumber>${position}</upnp:originalTrackNumber><res>${resource(file)}</res></item>`;
const browse = (entries: string, count: number, total = count, update = 10) =>
  `<Result>${escape(didl(entries))}</Result><NumberReturned>${count}</NumberReturned><TotalMatches>${total}</TotalMatches><UpdateID>${update}</UpdateID>`;

function offline() {
  const speaker = {
    grouped: false,
    albumEntries: album,
    emptyAuthority: false,
    actions: [] as string[],
    writes: [] as string[],
    queue: ["old1", "old2", "old3", "old4"],
    update: 10,
    selected: 1,
    mode: "SHUFFLE_NOREPEAT",
    ignorePlayModeWrite: false,
    source: `x-rincon-queue:${uuid}#0`,
    status: "STOPPED",
    positionInfo: "",
    loseStopReply: false,
    loseClearReply: false,
    addFailure: undefined as "wrong position" | "wrong URI" | "lost reply" | undefined,
    pausedAfterQueueSelection: false,
    playingAfterSeek: false,
    async fetchFn(url: string, init?: RequestInit) {
      expect(new URL(url).host).toBe(`${host}:1400`);
      expect(init?.redirect).toBe("error");
      const [service, action] = new Headers(init?.headers).get("SOAPAction")!.slice(1, -1).split("#");
      speaker.actions.push(action!);
      const body = String(init?.body);
      const value = (key: string) => body.match(new RegExp(`<${key}>([^<]*)</${key}>`))?.[1];
      let payload: string;
      switch (action) {
        case "GetZoneGroupState":
          payload = `<ZoneGroupState>${escape(`<ZoneGroups><ZoneGroup Coordinator="${uuid}"><ZoneGroupMember UUID="${uuid}" ZoneName="Living Room" Location="http://${host}:1400/xml/device_description.xml"/>${speaker.grouped ? '<ZoneGroupMember UUID="other" ZoneName="Kitchen" Location="http://192.168.1.194:1400/xml/device_description.xml"/>' : ""}</ZoneGroup></ZoneGroups>`)}</ZoneGroupState>`;
          break;
        case "Browse": {
          if (body.includes("<ObjectID>A:ALBUM</ObjectID>")) payload = browse(speaker.albumEntries, (speaker.albumEntries.match(/<container /g) ?? []).length);
          else if (body.includes("<ObjectID>A:ALBUM/A&amp;B</ObjectID>")) {
            payload = browse(track("t2", "Second on disc one", 1, 2) + track("t1", "First on disc two", 2, 1), 2);
          } else if (body.includes("<ObjectID>Q:0</ObjectID>")) {
            const start = Number(value("StartingIndex"));
            const page = speaker.queue.slice(start, start + Number(value("RequestedCount")));
            payload = browse(page.map((file, index) => track(`Q:0/${start + index + 1}`, "Current track", 1, 1, file)).join(""),
              page.length, speaker.queue.length, speaker.update);
          } else throw new Error("Unexpected browse object");
          break;
        }
        case "GetTransportInfo":
          payload = `<CurrentTransportState>${speaker.status}</CurrentTransportState><CurrentTransportStatus>OK</CurrentTransportStatus>`;
          break;
        case "GetTransportSettings":
          payload = `<PlayMode>${speaker.mode}</PlayMode><RecQualityMode>NOT_IMPLEMENTED</RecQualityMode>`;
          break;
        case "GetPositionInfo":
          payload = `<Track>${speaker.selected}</Track><TrackMetaData>${escape(didl(track("Q:0/1", "Current track", 1, 1)))}</TrackMetaData><TrackURI>${resource(speaker.queue[speaker.selected - 1] ?? "")}</TrackURI>${speaker.positionInfo}`;
          break;
        case "GetMediaInfo":
          payload = `<CurrentURI>${speaker.source}</CurrentURI>`;
          break;
        case "RemoveAllTracksFromQueue":
          expect(speaker.status).toBe("STOPPED");
          speaker.writes.push(action);
          speaker.queue = [];
          speaker.update += 1;
          if (speaker.loseClearReply) throw new Error("connection lost after clearing");
          payload = "";
          break;
        case "AddURIToQueue": {
          expect(["STOPPED", "PLAYING"]).toContain(speaker.status);
          speaker.writes.push(action);
          const next = speaker.queue.length + 1;
          expect(value("DesiredFirstTrackNumberEnqueued")).toBe(String(next));
          expect(value("EnqueueAsNext")).toBe("0");
          const uri = value("EnqueuedURI")!;
          expect(value("EnqueuedURIMetaData")).toContain(escape(`<res>${uri}</res>`));
          speaker.queue.push(speaker.addFailure === "wrong URI" ? "wrong" : uri.split("/").at(-1)!.replace(/\.flac$/, ""));
          speaker.update += 1;
          if (speaker.addFailure === "lost reply") throw new Error("connection lost after write");
          payload = `<FirstTrackNumberEnqueued>${speaker.addFailure === "wrong position" ? 1 : next}</FirstTrackNumberEnqueued><NumTracksAdded>1</NumTracksAdded><NewQueueLength>${next}</NewQueueLength>`;
          break;
        }
        case "SetAVTransportURI":
          speaker.writes.push(action);
          expect(value("CurrentURI")).toBe(`x-rincon-queue:${uuid}#0`);
          speaker.source = value("CurrentURI")!;
          speaker.mode = "SHUFFLE_NOREPEAT";
          if (speaker.pausedAfterQueueSelection) speaker.status = "PAUSED_PLAYBACK";
          payload = "";
          break;
        case "SetPlayMode":
          speaker.writes.push(action);
          if (!speaker.ignorePlayModeWrite) speaker.mode = value("NewPlayMode")!;
          payload = "";
          break;
        case "Seek":
          speaker.writes.push(action);
          expect(value("Unit")).toBe("TRACK_NR");
          speaker.selected = Number(value("Target"));
          if (speaker.playingAfterSeek) speaker.status = "PLAYING";
          payload = "";
          break;
        case "Play":
        case "Pause":
        case "Stop":
          speaker.writes.push(action);
          speaker.status = { Play: "PLAYING", Pause: "PAUSED_PLAYBACK", Stop: "STOPPED" }[action];
          if (action === "Stop" && speaker.loseStopReply) throw new Error("connection lost after stop");
          payload = "";
          break;
        default: throw new Error(`Unexpected action ${action}`);
      }
      if (speaker.emptyAuthority) payload = payload.replaceAll("x-file-cifs://library/", "x-file-cifs:///");
      return new Response(`<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:${action}Response xmlns:u="${service}">${payload}</u:${action}Response></s:Body></s:Envelope>`);
    },
  };
  return speaker;
}

describe("createDemoAlbumSession", () => {
  beforeEach(() => vi.stubGlobal("__DEV__", true));
  afterEach(() => vi.unstubAllGlobals());

  it("browses albums, returns tracks in disc/position order, and starts from a selected track", async () => {
    const session = createDemoAlbumSession();
    const page = await session.listAlbums(null);
    expect(page.albums.length).toBeGreaterThan(0);
    const album = await session.getAlbum(page.albums[0]!.id);
    expect(album.tracks).toEqual([...album.tracks].sort((a, b) => a.disc - b.disc || a.position - b.position));

    await playAlbum(session, album.id, album.tracks[1]!.id);
    expect(await session.getState()).toMatchObject({ status: "playing", title: album.tracks[1]!.title, queueCount: album.tracks.length });
  });

  it("appends without interrupting playback and rejects a track outside the selected album", async () => {
    const session = createDemoAlbumSession();
    const page = await session.listAlbums(null);
    const first = await session.getAlbum(page.albums[0]!.id);
    const second = await session.getAlbum(page.albums[1]!.id);
    await playAlbum(session, first.id);
    await session.appendAlbum(second.id);
    expect(await session.getState()).toMatchObject({ status: "playing", title: first.tracks[0]!.title, queueCount: first.tracks.length + second.tracks.length });
    await expect(playAlbum(session, first.id, second.tracks[0]!.id)).rejects.toThrow(/not in this album/);
  });

  it("validates pagination cursors and exposes transport controls", async () => {
    const session = createDemoAlbumSession();
    await expect(session.listAlbums("bad")).rejects.toThrow(/cursor/);
    const albums = await session.listAlbums(null);
    const album = await session.getAlbum(albums.albums[0]!.id);
    await session.appendAlbum(album.id);
    await session.control("play");
    expect((await session.getState()).status).toBe("playing");
    await session.control("pause");
    expect((await session.getState()).status).toBe("paused");
    await session.control("stop");
    expect((await session.getState()).status).toBe("stopped");
  });
});
