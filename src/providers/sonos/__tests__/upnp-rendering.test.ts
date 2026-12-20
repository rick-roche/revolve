import { describe, expect, it, vi } from "vitest";
import { getSonosGroupMute, getSonosGroupVolume, setSonosGroupMute, setSonosGroupVolume, setSonosVolume } from "../upnp-rendering";
import type { SonosFetch } from "../upnp-soap";

describe("Sonos rendering control", () => {
  it("clamps volume and sends the Master channel", async () => {
    const fetchFn=vi.fn<SonosFetch>(async()=>({ok:true,status:200,text:async()=>" <u:SetVolumeResponse xmlns:u=\"urn:schemas-upnp-org:service:RenderingControl:1\"/>"}));
    await expect(setSonosVolume("192.168.1.5",120,{fetchFn})).resolves.toEqual({success:true,data:undefined});
    expect(fetchFn.mock.calls[0]?.[1]?.body).toContain("<Channel>Master</Channel><DesiredVolume>100</DesiredVolume>");
  });

  it("includes InstanceID for all group rendering actions", async () => {
    const fetchFn=vi.fn<SonosFetch>(async(_url,init)=>({ok:true,status:200,text:async()=>String(init?.headers && (init.headers as Record<string,string>).SOAPAction).includes("GetGroupVolume") || String(init?.headers && (init.headers as Record<string,string>).SOAPAction).includes("GetGroupMute") ? "<CurrentVolume>20</CurrentVolume><CurrentMute>0</CurrentMute>" : ""}));
    await getSonosGroupVolume("192.168.1.5",{fetchFn});
    await setSonosGroupVolume("192.168.1.5",20,{fetchFn});
    await getSonosGroupMute("192.168.1.5",{fetchFn});
    await setSonosGroupMute("192.168.1.5",true,{fetchFn});
    for (const [,init] of fetchFn.mock.calls) expect(init?.body).toContain("<InstanceID>0</InstanceID>");
  });
});
