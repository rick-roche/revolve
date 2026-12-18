import { describe, expect, it, vi } from "vitest";

import {
  getSonosTransportState,
  sendSonosTransportCommand,
} from "../upnp-transport";

describe("UPnP AVTransport", () => {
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
