import { children, field, postSonosSoap, readSoapResponse, xmlRoot } from "./upnp-soap";
import type { SonosFetch } from "./upnp-soap";
import { isValidSpeakerIPv4 } from "./upnp-read-probe";

export type SonosMember = {
  uuid: string;
  name: string;
  host: string;
  groupId: string;
  isCoordinator: boolean;
  hasBondedSatellites: boolean;
};

export type SonosGroup = {
  groupId: string;
  coordinatorUuid: string;
  coordinatorHost: string;
  coordinatorName: string;
  members: SonosMember[];
};

export type SonosTopology = { groups: SonosGroup[]; visibleRooms: SonosMember[] };

const service = "urn:schemas-upnp-org:service:ZoneGroupTopology:1";

export function parseZoneGroupState(xml: string): SonosTopology {
  const root = xmlRoot(xml);
  const zoneGroupsContainer =
    root.localName === "ZoneGroups"
      ? root
      : children(root).find(element => element.localName === "ZoneGroups") ?? root;
  const groups: SonosGroup[] = [];
  const visibleRooms: SonosMember[] = [];
  for (const zoneGroup of children(zoneGroupsContainer).filter(element => element.localName === "ZoneGroup")) {
    const coordinatorUuid = zoneGroup.getAttribute("Coordinator") ?? "";
    const groupId = zoneGroup.getAttribute("ID") ?? "";
    const members: SonosMember[] = [];
    for (const element of children(zoneGroup).filter(child => child.localName === "ZoneGroupMember")) {
      if (element.getAttribute("Invisible") === "1") continue;
      const location = element.getAttribute("Location") ?? "";
      const host = location.match(/^http:\/\/(\d+\.\d+\.\d+\.\d+):1400\//i)?.[1];
      if (!host || !isValidSpeakerIPv4(host)) continue;
      const uuid = element.getAttribute("UUID") ?? "";
      const member: SonosMember = {
        uuid,
        name: element.getAttribute("ZoneName")?.trim() || host,
        host,
        groupId,
        isCoordinator: uuid === coordinatorUuid,
        hasBondedSatellites: children(element).length > 0,
      };
      members.push(member);
      visibleRooms.push(member);
    }
    const coordinator = members.find(member => member.uuid === coordinatorUuid);
    if (coordinator) {
      groups.push({
        groupId,
        coordinatorUuid,
        coordinatorHost: coordinator.host,
        coordinatorName: coordinator.name,
        members,
      });
    }
  }
  groups.sort((a, b) => a.coordinatorName.localeCompare(b.coordinatorName));
  visibleRooms.sort((a, b) => a.name.localeCompare(b.name));
  return { groups, visibleRooms };
}

export async function fetchSonosTopology(seedHost: string, fetchFn: SonosFetch): Promise<SonosTopology> {
  if (!isValidSpeakerIPv4(seedHost)) throw new Error("Enter a valid speaker IPv4 address.");
  const xml = await postSonosSoap(
    seedHost,
    "/ZoneGroupTopology/Control",
    service,
    "GetZoneGroupState",
    {},
    fetchFn,
  );
  const response = readSoapResponse(xml, service, "GetZoneGroupState");
  const state = field(response, "ZoneGroupState");
  if (state === undefined) throw new Error("Sonos response did not contain ZoneGroupState.");
  return parseZoneGroupState(state);
}

export function resolveCoordinatorForHost(
  topology: SonosTopology,
  memberHost: string,
): { group: SonosGroup; member: SonosMember } {
  for (const group of topology.groups) {
    const member = group.members.find(candidate => candidate.host === memberHost);
    if (member) return { group, member };
  }
  throw new Error("Selected Sonos room is not present in the current household topology.");
}
