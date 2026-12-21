import { describe, expect, it, vi } from "vitest";

import {
  isValidSpeakerIPv4,
  parseBrowseResponse,
  probeSonosUpnpReadOnly,
} from "../upnp-read-probe";

describe("isValidSpeakerIPv4", () => {
  it.each(["", "not-an-ip", "256.1.2.3", "http://192.168.1.2"])(
    "rejects %s",
    (host) => expect(isValidSpeakerIPv4(host)).toBe(false),
  );

  it("accepts a syntactically valid IPv4 address", () => {
    expect(isValidSpeakerIPv4("192.168.1.25")).toBe(true);
  });
});

describe("parseBrowseResponse", () => {
  it("parses SOAP totals and queue update ID", () => {
    expect(
      parseBrowseResponse(
        "<s:Envelope><s:Body><u:BrowseResponse><Result>&lt;x/&gt;</Result><NumberReturned>1</NumberReturned><TotalMatches>42</TotalMatches><UpdateID>7</UpdateID></u:BrowseResponse></s:Body></s:Envelope>",
      ),
    ).toEqual({ totalMatches: 42, updateId: "7" });
  });

  it("rejects malformed response values", () => {
    expect(() => parseBrowseResponse("<TotalMatches>x</TotalMatches>")).toThrow();
  });
});

describe("probeSonosUpnpReadOnly", () => {
  it("returns counts and queue update ID using read-only bounded Browse calls", async () => {
    const fetchFn = vi.fn(async (_url: string, _init?: RequestInit) => ({
      ok: true,
      status: 200,
      text: async () =>
        `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:BrowseResponse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1"><Result></Result><NumberReturned>0</NumberReturned><TotalMatches>3</TotalMatches><UpdateID>9</UpdateID></u:BrowseResponse></s:Body></s:Envelope>`,
    }));

    const result = await probeSonosUpnpReadOnly("192.168.1.25", {
      fetchFn,
    });

    expect(result).toEqual({
      success: true,
      data: {
        albumsTotal: 3,
        tracksTotal: 3,
        queueTotal: 3,
        queueUpdateId: "9",
        latencyMs: expect.any(Number),
      },
    });
    expect(fetchFn).toHaveBeenCalledTimes(3);
    for (const [, init] of fetchFn.mock.calls) {
      expect(init?.method).toBe("POST");
      expect(init?.headers).toMatchObject({
        SOAPAction: '"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"',
      });
      expect(init?.body).toContain("<StartingIndex>0</StartingIndex>");
      expect(init?.body).toContain("<RequestedCount>1</RequestedCount>");
    }
  });

  it("returns an error for HTTP failures", async () => {
    const fetchFn = vi.fn(async () => ({
      ok: false,
      status: 503,
      text: async () => "",
    }));
    await expect(
      probeSonosUpnpReadOnly("192.168.1.25", { fetchFn }),
    ).resolves.toMatchObject({ success: false });
  });

  it("returns an error when the request times out", async () => {
    const fetchFn = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<never>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );
    await expect(
      probeSonosUpnpReadOnly("192.168.1.25", {
        fetchFn,
        timeoutMs: 1,
      }),
    ).resolves.toMatchObject({ success: false });
  });
});
