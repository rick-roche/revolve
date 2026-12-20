import { describe, expect, it, vi } from "vitest";
import { createSonosPlaybackProvider } from "../sonos-playback-provider";
import type { SonosFetch } from "../upnp-soap";

const topology = `<ZoneGroups><ZoneGroup Coordinator="RINCON-ONE" ID="group"><ZoneGroupMember UUID="RINCON-ONE" ZoneName="Kitchen" Location="http://192.168.1.10:1400/xml/device_description.xml"/></ZoneGroup></ZoneGroups>`;
const twoRoomTopology = `<ZoneGroups><ZoneGroup Coordinator="RINCON-ONE" ID="group"><ZoneGroupMember UUID="RINCON-ONE" ZoneName="Kitchen" Location="http://192.168.1.10:1400/xml/device_description.xml"/><ZoneGroupMember UUID="RINCON-TWO" ZoneName="Office" Location="http://192.168.1.11:1400/xml/device_description.xml"/></ZoneGroup></ZoneGroups>`;
const separateRoomsTopology = `<ZoneGroups><ZoneGroup Coordinator="RINCON-ONE" ID="group"><ZoneGroupMember UUID="RINCON-ONE" ZoneName="Kitchen" Location="http://192.168.1.10:1400/xml/device_description.xml"/></ZoneGroup><ZoneGroup Coordinator="RINCON-TWO" ID="other"><ZoneGroupMember UUID="RINCON-TWO" ZoneName="Office" Location="http://192.168.1.11:1400/xml/device_description.xml"/></ZoneGroup></ZoneGroups>`;
const reply = (action: string, fields = "") => `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:${action}Response xmlns:u="urn:schemas-upnp-org:service:AVTransport:1">${fields}</u:${action}Response></s:Body></s:Envelope>`;
const fetchMock = (...responses: string[]) => {
  const fetchFn = vi.fn<SonosFetch>(async (_url, init) => {
    const action = String(init?.headers && (init.headers as Record<string, string>).SOAPAction).split("#")[1]?.replaceAll('"', "");
    const state = responses[0] === "__twoRoomTopology__" ? twoRoomTopology : responses[0] === "__separateRoomsTopology__" ? separateRoomsTopology : topology;
    if (action === "GetZoneGroupState" && responses[0]?.startsWith("__")) responses.shift();
    let body = action === "GetZoneGroupState" ? `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:GetZoneGroupStateResponse xmlns:u="urn:schemas-upnp-org:service:ZoneGroupTopology:1"><ZoneGroupState>${state.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</ZoneGroupState></u:GetZoneGroupStateResponse></s:Body></s:Envelope>` : responses.shift() ?? "";
    if (action !== "GetZoneGroupState" && !body.includes("<s:Envelope")) {
      const responseAction = action ?? "Unknown";
      body = reply(responseAction, body.replace(new RegExp(`^<${responseAction}Response>|</${responseAction}Response>$`, "g"), ""));
    }
    return { ok: true, status: 200, text: async () => body };
  });
  return fetchFn;
};

describe("Sonos PlaybackProvider", () => {
  it("lists groups as targets and resolves rooms to coordinator", async () => {
    const fetchFn = fetchMock();
    const provider = createSonosPlaybackProvider({ seedHost: "192.168.1.10", fetchFn });
    await expect(provider.listTargets()).resolves.toMatchObject({ ok: true, value: [{ id: "RINCON-ONE", name: "Kitchen", roomIds: ["RINCON-ONE"] }] });
  });

  it("surfaces the specific failing playback sub-call", async () => {
    const fetchFn=vi.fn<SonosFetch>(async(_url,init)=>{
      const action=String(init?.headers && (init.headers as Record<string,string>).SOAPAction).split("#")[1]?.replaceAll('"',"") ?? "";
      if(action.includes("GetZoneGroupState")) return {ok:true,status:200,text:async()=>`<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:GetZoneGroupStateResponse xmlns:u="urn:schemas-upnp-org:service:ZoneGroupTopology:1"><ZoneGroupState>${topology.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")}</ZoneGroupState></u:GetZoneGroupStateResponse></s:Body></s:Envelope>`};
      if(action.includes("GetPositionInfo")) throw new Error("device rejected position");
      if(action.includes("GetTransportInfo")) return {ok:true,status:200,text:async()=>"<CurrentTransportState>STOPPED</CurrentTransportState>"};
      const field=action.includes("GetGroupVolume")?"<CurrentVolume>20</CurrentVolume>":"<CurrentMute>0</CurrentMute>";
      return {ok:true,status:200,text:async()=>`<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:${action}Response xmlns:u="urn:schemas-upnp-org:service:GroupRenderingControl:1">${field}</u:${action}Response></s:Body></s:Envelope>`};
    });
    const provider=createSonosPlaybackProvider({seedHost:"192.168.1.10",fetchFn});
    await expect(provider.getState("RINCON-ONE")).resolves.toMatchObject({ok:false,message:"Unable to read Sonos playback state (position: device rejected position)."});
  });

  it("writes DIDL metadata with escaped item fields and plays requested item", async () => {
    const fetchFn = fetchMock(
      "<RemoveAllTracksFromQueueResponse/>",
      "<AddURIToQueueResponse><FirstTrackNumberEnqueued>1</FirstTrackNumberEnqueued><NewQueueLength>1</NewQueueLength></AddURIToQueueResponse>",
      "<SetPlayModeResponse/>", "<PlayResponse/>",
    );
    const provider = createSonosPlaybackProvider({ seedHost: "192.168.1.10", fetchFn });
    const result = await provider.execute({ type: "replaceQueueAndPlay", commandId: "c", targetId: "RINCON-ONE", expectedCoordinatorId: "RINCON-ONE", expectedQueueRevision: "0", items: [{ trackId: "track-1", providerRef: "x-file-cifs://nas/music/a.flac", title: "A & B", artist: "A <B>", album: "C" }] });
    expect(result).toMatchObject({ ok: true, value: { accepted: true } });
    const body = String(fetchFn.mock.calls[2]?.[1]?.body);
    expect(body).toContain("&lt;dc:title&gt;A &amp;amp; B&lt;/dc:title&gt;");
    expect(body).toContain("&lt;upnp:artist&gt;A &amp;lt;B&amp;gt;&lt;/upnp:artist&gt;");
    expect(body).toContain("&lt;upnp:album&gt;C&lt;/upnp:album&gt;");
  });

  it("rejects malformed playable URI without sending a queue request", async () => {
    const fetchFn = fetchMock("<RemoveAllTracksFromQueueResponse/>");
    const provider = createSonosPlaybackProvider({ seedHost: "192.168.1.10", fetchFn });
    await expect(provider.execute({ type: "appendQueue", commandId: "c", targetId: "RINCON-ONE", expectedCoordinatorId: "RINCON-ONE", expectedQueueRevision: "1", items: [{ trackId: "track-1", providerRef: "javascript:alert(1)" }] })).resolves.toMatchObject({ ok: false });
    expect(fetchFn).toHaveBeenCalledTimes(1); // topology only
  });

  it("combines shuffle and repeat settings with the existing play mode", async () => {
    const fetchFn = fetchMock("<CurrentPlayMode>REPEAT_ONE</CurrentPlayMode>", "<SetPlayModeResponse/>");
    const provider = createSonosPlaybackProvider({ seedHost: "192.168.1.10", fetchFn });
    await provider.execute({ type: "setShuffle", commandId: "c", targetId: "RINCON-ONE", expectedCoordinatorId: "RINCON-ONE", enabled: true });
    expect(String(fetchFn.mock.calls[2]?.[1]?.body)).toContain("<NewPlayMode>SHUFFLE_REPEAT_ONE</NewPlayMode>");
  });

  it("stops through AVTransport and lets observation abort cleanly", async () => {
    const fetchFn = fetchMock("<StopResponse/>");
    const provider = createSonosPlaybackProvider({ seedHost: "192.168.1.10", fetchFn });
    await expect(provider.execute({ type: "stop", commandId: "c", targetId: "RINCON-ONE", expectedCoordinatorId: "RINCON-ONE" })).resolves.toMatchObject({ ok: true });
    const controller = new AbortController();
    const iterator = provider.observe(controller.signal)[Symbol.asyncIterator]();
    const pending = iterator.next();
    controller.abort();
    await expect(pending).resolves.toMatchObject({ done: true });
  });

  it("joins a desired room that is outside the coordinator's group", async () => {
    const fetchFn = fetchMock("__separateRoomsTopology__", "__separateRoomsTopology__", "<SetAVTransportURIResponse/>");
    const provider = createSonosPlaybackProvider({ seedHost: "192.168.1.10", fetchFn });
    await expect(provider.execute({ type: "setGroup", commandId: "c", targetId: "RINCON-ONE", expectedCoordinatorId: "RINCON-ONE", roomIds: ["RINCON-ONE", "RINCON-TWO"] })).resolves.toMatchObject({ ok: true });
    expect(String(fetchFn.mock.calls[2]?.[1]?.body)).toContain("x-rincon:RINCON-ONE");
  });

  it("ungroups current members omitted from the desired group", async () => {
    const fetchFn = fetchMock("__twoRoomTopology__", "__twoRoomTopology__", "<BecomeCoordinatorOfStandaloneGroupResponse/>");
    const provider = createSonosPlaybackProvider({ seedHost: "192.168.1.10", fetchFn });
    await expect(provider.execute({ type: "setGroup", commandId: "c", targetId: "RINCON-ONE", expectedCoordinatorId: "RINCON-ONE", roomIds: ["RINCON-ONE"] })).resolves.toMatchObject({ ok: true });
    expect(String(fetchFn.mock.calls[2]?.[1]?.body)).toContain("BecomeCoordinatorOfStandaloneGroup");
  });
});
