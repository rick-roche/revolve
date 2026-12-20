import { describe, expect, it, vi } from "vitest";
import { setSonosVolume } from "../upnp-rendering";
import type { SonosFetch } from "../upnp-soap";

describe("Sonos rendering control", () => {
  it("clamps volume and sends the Master channel", async () => {
    const fetchFn=vi.fn<SonosFetch>(async()=>({ok:true,status:200,text:async()=>" <u:SetVolumeResponse xmlns:u=\"urn:schemas-upnp-org:service:RenderingControl:1\"/>"}));
    await expect(setSonosVolume("192.168.1.5",120,{fetchFn})).resolves.toEqual({success:true,data:undefined});
    expect(fetchFn.mock.calls[0]?.[1]?.body).toContain("<Channel>Master</Channel><DesiredVolume>100</DesiredVolume>");
  });
});
