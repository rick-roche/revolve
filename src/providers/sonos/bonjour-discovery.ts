import { isValidSpeakerIPv4 } from "./upnp-read-probe";

export async function discoverSonosHosts(timeoutMs = 2500): Promise<string[]> {
  try {
    const mod = await import("../../../modules/sonos-discovery");
    const hosts = await mod.discoverSonosHostsNative(timeoutMs);
    const seen = new Set<string>();
    const valid: string[] = [];
    for (const host of hosts) {
      const trimmed = host.trim();
      if (isValidSpeakerIPv4(trimmed) && !seen.has(trimmed)) {
        seen.add(trimmed);
        valid.push(trimmed);
      }
    }
    return valid;
  } catch {
    return [];
  }
}
