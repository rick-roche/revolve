import { describe, expect, it, vi } from "vitest";
import { browseSonosQueue, clearSonosQueue } from "../upnp-queue";
import type { SonosFetch } from "../upnp-soap";

describe("Sonos queue operations", () => {
  it("returns an empty page for an empty queue with an empty Result", async () => {
    const fetchFn=vi.fn<SonosFetch>(async()=>({ok:true,status:200,text:async()=>'<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:BrowseResponse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1"><TotalMatches>0</TotalMatches><UpdateID>4</UpdateID></u:BrowseResponse></s:Body></s:Envelope>'}));
    await expect(browseSonosQueue("192.168.1.5",{fetchFn})).resolves.toEqual({success:true,data:{items:[],totalMatches:0,updateId:"4"}});
  });
  it("removes all tracks using AVTransport and rejects invalid hosts", async () => {
    const fetchFn = vi.fn<SonosFetch>(async () => ({ok:true,status:200,text:async()=>" <u:RemoveAllTracksFromQueueResponse xmlns:u=\"urn:schemas-upnp-org:service:AVTransport:1\"/>"}));
    await expect(clearSonosQueue("192.168.1.5",{fetchFn})).resolves.toEqual({success:true,data:undefined});
    expect(fetchFn.mock.calls[0]?.[1]?.headers).toMatchObject({SOAPAction:'"urn:schemas-upnp-org:service:AVTransport:1#RemoveAllTracksFromQueue"'});
    await expect(clearSonosQueue("not-ip",{fetchFn})).resolves.toMatchObject({success:false});
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
