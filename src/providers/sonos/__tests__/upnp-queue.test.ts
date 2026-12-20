import { describe, expect, it, vi } from "vitest";
import { clearSonosQueue } from "../upnp-queue";
import type { SonosFetch } from "../upnp-soap";

describe("Sonos queue operations", () => {
  it("removes all tracks using AVTransport and rejects invalid hosts", async () => {
    const fetchFn = vi.fn<SonosFetch>(async () => ({ok:true,status:200,text:async()=>" <u:RemoveAllTracksFromQueueResponse xmlns:u=\"urn:schemas-upnp-org:service:AVTransport:1\"/>"}));
    await expect(clearSonosQueue("192.168.1.5",{fetchFn})).resolves.toEqual({success:true,data:undefined});
    expect(fetchFn.mock.calls[0]?.[1]?.headers).toMatchObject({SOAPAction:'"urn:schemas-upnp-org:service:AVTransport:1#RemoveAllTracksFromQueue"'});
    await expect(clearSonosQueue("not-ip",{fetchFn})).resolves.toMatchObject({success:false});
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
