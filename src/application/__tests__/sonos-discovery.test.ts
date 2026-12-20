import { describe, expect, it } from "vitest";

import type { SonosFetch } from "../../providers/sonos/upnp-soap";
import { discoverSonosHousehold } from "../sonos-discovery";

function soapTopologyResponse(xml: string): Response {
  const escaped = xml.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const body = `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:GetZoneGroupStateResponse xmlns:u="urn:schemas-upnp-org:service:ZoneGroupTopology:1"><ZoneGroupState>${escaped}</ZoneGroupState></u:GetZoneGroupStateResponse></s:Body></s:Envelope>`;
  return new Response(body, { status: 200 });
}

const householdXml = `<ZoneGroups>
  <ZoneGroup Coordinator="RINCON_LIVING" ID="RINCON_LIVING:1">
    <ZoneGroupMember UUID="RINCON_LIVING" Location="http://192.168.1.50:1400/xml/device_description.xml" ZoneName="Living Room">
      <Satellite UUID="RINCON_SUB" Location="http://192.168.1.51:1400/xml/device_description.xml" ZoneName="Living Room"/>
    </ZoneGroupMember>
    <ZoneGroupMember UUID="RINCON_KITCHEN" Location="http://192.168.1.52:1400/xml/device_description.xml" ZoneName="Kitchen"/>
  </ZoneGroup>
</ZoneGroups>`;

describe("discoverSonosHousehold", () => {
  it("discovers a Sonos household automatically via Bonjour hosts", async () => {
    const fetchFn: SonosFetch = async (url) => {
      expect(url).toBe("http://192.168.1.52:1400/ZoneGroupTopology/Control");
      return soapTopologyResponse(householdXml);
    };

    const result = await discoverSonosHousehold({
      fetchFn,
      discoverHosts: async () => ["192.168.1.52"],
    });

    expect(result.seedHost).toBe("192.168.1.52");
    expect(result.topology.visibleRooms.map(r => r.name)).toEqual(["Kitchen", "Living Room"]);
    expect(result.topology.groups[0]?.coordinatorHost).toBe("192.168.1.50");
  });

  it("falls back to saved hosts when Bonjour finds nothing or the first candidate fails", async () => {
    const tried: string[] = [];
    const fetchFn: SonosFetch = async (url) => {
      tried.push(url);
      if (url.includes("192.168.1.10")) {
        throw new Error("Connection refused");
      }
      return soapTopologyResponse(householdXml);
    };

    const result = await discoverSonosHousehold({
      fetchFn,
      discoverHosts: async () => ["192.168.1.10", "not-an-ip"],
      savedHosts: ["192.168.1.50"],
    });

    expect(tried).toEqual([
      "http://192.168.1.10:1400/ZoneGroupTopology/Control",
      "http://192.168.1.50:1400/ZoneGroupTopology/Control",
    ]);
    expect(result.seedHost).toBe("192.168.1.50");
  });

  it("retries Bonjour after a stale saved host fails, including an empty first pass", async () => {
    let discoveryCalls = 0;
    const tried: string[] = [];
    const result = await discoverSonosHousehold({
      savedHosts: ["192.168.1.10"],
      discoverHosts: async () => {
        discoveryCalls += 1;
        return discoveryCalls === 1 ? [] : ["192.168.1.52"];
      },
      fetchFn: async (url) => {
        tried.push(url);
        if (url.includes("192.168.1.10")) throw new Error("Network request failed");
        return soapTopologyResponse(householdXml);
      },
    });

    expect(discoveryCalls).toBe(2);
    expect(tried).toEqual([
      "http://192.168.1.10:1400/ZoneGroupTopology/Control",
      "http://192.168.1.52:1400/ZoneGroupTopology/Control",
    ]);
    expect(result.seedHost).toBe("192.168.1.52");
  });

  it("provides actionable Local Network guidance when LAN transport fails", async () => {
    await expect(
      discoverSonosHousehold({
        savedHosts: ["192.168.1.10"],
        discoverHosts: async () => [],
        fetchFn: async () => {
          throw new Error("Network request failed");
        },
      }),
    ).rejects.toThrow(/Wi-Fi.*Local Network.*Settings.*Connection options/i);
  });

  it("supports manual speaker IP override and rejects invalid IPv4 addresses", async () => {
    const fetchFn: SonosFetch = async () => soapTopologyResponse(householdXml);

    await expect(
      discoverSonosHousehold({ fetchFn, manualHost: "999.1.2.3" }),
    ).rejects.toThrow(/valid IPv4/);

    const result = await discoverSonosHousehold({ fetchFn, manualHost: "192.168.1.50" });
    expect(result.seedHost).toBe("192.168.1.50");
  });

  it("throws a clear error when no Sonos speakers are found", async () => {
    const fetchFn: SonosFetch = async () => {
      throw new Error("Should not fetch");
    };

    await expect(
      discoverSonosHousehold({ fetchFn, discoverHosts: async () => [] }),
    ).rejects.toThrow(/No Sonos speakers were found/);
  });
});
