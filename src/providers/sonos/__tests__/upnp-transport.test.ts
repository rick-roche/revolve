import { describe, expect, it, vi } from "vitest";
import type { SonosFetch } from "../upnp-soap";

import {
  getSonosTransportState,
  getSonosPositionInfo,
  getSonosPlayMode,
  sendSonosTransportCommand,
  setSonosPlayMode,
  sendSonosNext,
  seekSonosTime,
} from "../upnp-transport";

describe("UPnP AVTransport", () => {
  it.each(["", "NOT_IMPLEMENTED"])("accepts unavailable position values %s", async (time) => {
    const fetchFn=vi.fn<SonosFetch>(async()=>({ok:true,status:200,text:async()=>`<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:GetPositionInfoResponse xmlns:u="urn:schemas-upnp-org:service:AVTransport:1"><Track></Track><TrackDuration>${time}</TrackDuration><RelTime>${time}</RelTime><TrackMetaData>${time}</TrackMetaData></u:GetPositionInfoResponse></s:Body></s:Envelope>`}));
    await expect(getSonosPositionInfo("192.168.1.25",{fetchFn})).resolves.toMatchObject({success:true,data:{track:0,trackDuration:0,relTime:0}});
  });
  it("writes NORMAL play mode and positively reads it back", async () => {
    const fetchFn = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => "<SetPlayModeResponse/>" })
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => "<CurrentPlayMode>NORMAL</CurrentPlayMode>" });
    await expect(setSonosPlayMode("192.168.1.25", "NORMAL", { fetchFn })).resolves.toEqual({ success: true, data: undefined });
    await expect(getSonosPlayMode("192.168.1.25", { fetchFn })).resolves.toEqual({ success: true, data: "NORMAL" });
    expect(fetchFn.mock.calls[0]?.[1]?.body).toContain("<InstanceID>0</InstanceID><NewPlayMode>NORMAL</NewPlayMode>");
  });

  it("sends Next and formats relative seek time", async () => {
    const fetchFn = vi.fn<SonosFetch>(async () => ({ ok: true, status: 200, text: async () => "<SeekResponse/>" }));
    await sendSonosNext("192.168.1.25", { fetchFn });
    await seekSonosTime("192.168.1.25", 3661, { fetchFn });
    expect(fetchFn.mock.calls[0]?.[1]?.headers).toMatchObject({ SOAPAction: '"urn:schemas-upnp-org:service:AVTransport:1#Next"' });
    expect(fetchFn.mock.calls[1]?.[1]?.body).toContain("<Unit>REL_TIME</Unit><Target>01:01:01</Target>");
  });

  it("does not confirm NORMAL when the device reports another play mode", async () => {
    const fetchFn = vi.fn(async () => ({ ok: true, status: 200, text: async () => "<CurrentPlayMode>SHUFFLE_NOREPEAT</CurrentPlayMode>" }));
    await expect(getSonosPlayMode("192.168.1.25", { fetchFn })).resolves.toMatchObject({ success: true, data: "SHUFFLE_NOREPEAT" });
  });

  it("reads the confirmed transport state from GetTransportInfo", async () => {
    const fetchFn = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () =>
        "<CurrentTransportState>TRANSITIONING</CurrentTransportState>",
    }));

    await expect(
      getSonosTransportState("192.168.1.25", { fetchFn }),
    ).resolves.toEqual({ success: true, data: "transitioning" });
    expect(fetchFn).toHaveBeenCalledWith(
      "http://192.168.1.25:1400/MediaRenderer/AVTransport/Control",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          SOAPAction:
            '"urn:schemas-upnp-org:service:AVTransport:1#GetTransportInfo"',
        }),
      }),
    );
  });

  it("sends only an explicitly selected transport command", async () => {
    const fetchFn = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => "<u:PlayResponse />",
    }));

    await expect(
      sendSonosTransportCommand("192.168.1.25", "Play", { fetchFn }),
    ).resolves.toEqual({ success: true, data: undefined });
    expect(fetchFn).toHaveBeenCalledWith(
      "http://192.168.1.25:1400/MediaRenderer/AVTransport/Control",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          SOAPAction:
            '"urn:schemas-upnp-org:service:AVTransport:1#Play"',
        }),
        body: expect.stringContaining("<Speed>1</Speed>"),
      }),
    );
  });

  it("rejects an invalid host without sending a request", async () => {
    const fetchFn = vi.fn();

    await expect(
      sendSonosTransportCommand("256.1.1.1", "Play", { fetchFn }),
    ).resolves.toMatchObject({ success: false });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("reports a malformed transport state instead of guessing", async () => {
    const fetchFn = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => "<CurrentTransportState>BUFFERING</CurrentTransportState>",
    }));

    await expect(
      getSonosTransportState("192.168.1.25", { fetchFn }),
    ).resolves.toMatchObject({ success: false });
  });

  it("reports an actionable timeout when a transport request is aborted", async () => {
    const fetchFn = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<never>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );

    await expect(
      getSonosTransportState("192.168.1.25", { fetchFn, timeoutMs: 1 }),
    ).resolves.toEqual({
      success: false,
      error: "Sonos transport request timed out.",
    });
  });
});
