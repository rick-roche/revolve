import { describe, expect, it, vi } from "vitest";

import {
  fetchSonosTopology,
  parseZoneGroupState,
  resolveCoordinatorForHost,
} from "../upnp-topology";

const state = `<ZoneGroups>
  <ZoneGroup Coordinator="RINCON-ONE" ID="group-a">
    <ZoneGroupMember UUID="RINCON-ONE" ZoneName="Kitchen" Location="http://192.168.1.10:1400/xml/device_description.xml"/>
  </ZoneGroup>
  <ZoneGroup Coordinator="RINCON-TWO" ID="group-b">
    <ZoneGroupMember UUID="RINCON-TWO" ZoneName="Living Room" Location="http://192.168.1.20:1400/xml/device_description.xml"><Satellite UUID="SUB"/></ZoneGroupMember>
    <ZoneGroupMember UUID="RINCON-THREE" ZoneName="Bedroom" Location="http://192.168.1.30:1400/xml/device_description.xml"/>
    <ZoneGroupMember UUID="RINCON-BOOST" ZoneName="Boost" Invisible="1" Location="http://192.168.1.40:1400/xml/device_description.xml"/>
    <ZoneGroupMember UUID="RINCON-SUB" ZoneName="Sub" Invisible="1" Location="http://192.168.1.50:1400/xml/device_description.xml"/>
  </ZoneGroup>
</ZoneGroups>`;

describe("Sonos ZoneGroupTopology", () => {
  it("parses solo rooms and sorts visible rooms and groups by name", () => {
    const topology = parseZoneGroupState(state);
    expect(topology.groups.map(group => group.coordinatorName)).toEqual(["Kitchen", "Living Room"]);
    expect(topology.visibleRooms.map(room => room.name)).toEqual(["Bedroom", "Kitchen", "Living Room"]);
  });

  it("resolves a grouped room to its coordinator group", () => {
    const topology = parseZoneGroupState(state);
    expect(resolveCoordinatorForHost(topology, "192.168.1.30")).toMatchObject({
      group: { coordinatorHost: "192.168.1.20", coordinatorName: "Living Room" },
      member: { uuid: "RINCON-THREE", isCoordinator: false },
    });
  });

  it("marks bonded stereo or satellite members", () => {
    expect(parseZoneGroupState(state).visibleRooms.find(room => room.host === "192.168.1.20")?.hasBondedSatellites).toBe(true);
  });

  it("fetches ZoneGroupState through the validated SOAP response", async () => {
    const xml = `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:GetZoneGroupStateResponse xmlns:u="urn:schemas-upnp-org:service:ZoneGroupTopology:1"><ZoneGroupState>${state.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</ZoneGroupState></u:GetZoneGroupStateResponse></s:Body></s:Envelope>`;
    const fetchFn = vi.fn(async () => ({ ok: true, status: 200, text: async () => xml }));
    await expect(fetchSonosTopology("192.168.1.10", fetchFn)).resolves.toEqual(parseZoneGroupState(state));
    expect(fetchFn).toHaveBeenCalledWith(
      "http://192.168.1.10:1400/ZoneGroupTopology/Control",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("parses real Sonos ZoneGroupState wrapper around ZoneGroups", () => {
    const wrapped = `<ZoneGroupState>${state}<VanishedDevices/></ZoneGroupState>`;
    const topology = parseZoneGroupState(wrapped);
    expect(topology.groups.map(group => group.coordinatorName)).toEqual(["Kitchen", "Living Room"]);
    expect(topology.visibleRooms.map(room => room.name)).toEqual(["Bedroom", "Kitchen", "Living Room"]);
  });

  it("throws when the selected host is absent", () => {
    expect(() => resolveCoordinatorForHost(parseZoneGroupState(state), "192.168.1.99")).toThrow(
      "Selected Sonos room is not present in the current household topology.",
    );
  });
});
