import { probeSonosUpnpReadOnly } from "../providers/sonos/upnp-read-probe";

export type SonosProbeData = {
  albumsTotal: number;
  tracksTotal: number;
  queueTotal: number;
  queueUpdateId: string | null;
  latencyMs: number;
};

export function runM0LanProbe(ipAddress: string) {
  return probeSonosUpnpReadOnly(ipAddress);
}
