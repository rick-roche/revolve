import { discoverSonosHosts } from "../providers/sonos/bonjour-discovery";
import { isValidSpeakerIPv4 } from "../providers/sonos/upnp-read-probe";
import type { SonosFetch } from "../providers/sonos/upnp-soap";
import { fetchSonosTopology, type SonosTopology } from "../providers/sonos/upnp-topology";

export interface SonosHouseholdDiscoveryResult {
  seedHost: string;
  topology: SonosTopology;
}

export interface DiscoverSonosHouseholdOptions {
  fetchFn: SonosFetch;
  discoverHosts?: (timeoutMs?: number) => Promise<string[]>;
  savedHosts?: readonly string[];
  manualHost?: string;
  timeoutMs?: number;
}

function uniqueValidHosts(hosts: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const host of hosts) {
    const trimmed = host.trim();
    if (isValidSpeakerIPv4(trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

export async function discoverSonosHousehold(
  options: DiscoverSonosHouseholdOptions,
): Promise<SonosHouseholdDiscoveryResult> {
  const manual = options.manualHost?.trim();
  if (manual) {
    if (!isValidSpeakerIPv4(manual)) {
      throw new Error("Speaker IP address must be a valid IPv4 address.");
    }
    const topology = await fetchSonosTopology(manual, options.fetchFn);
    if (topology.visibleRooms.length === 0) {
      throw new Error(`Sonos speaker at ${manual} did not report any visible rooms.`);
    }
    return { seedHost: manual, topology };
  }

  const discover = options.discoverHosts ?? discoverSonosHosts;
  const discovered = await discover(options.timeoutMs ?? 2500);
  const savedHosts = options.savedHosts ?? [];
  const candidates = uniqueValidHosts([...discovered, ...savedHosts]);
  if (candidates.length === 0) {
    throw new Error(
      "No Sonos speakers were found on your local Wi-Fi network. Confirm Local Network access is enabled or enter a speaker IP in Connection options.",
    );
  }

  let lastError: Error | null = null;
  for (const host of candidates) {
    try {
      const topology = await fetchSonosTopology(host, options.fetchFn);
      if (topology.visibleRooms.length > 0) {
        return { seedHost: host, topology };
      }
      lastError = new Error(`Sonos speaker at ${host} did not report any visible rooms.`);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("Could not reach Sonos speaker.");
    }
  }

  if (savedHosts.length > 0) {
    const refreshed = uniqueValidHosts(await discover(options.timeoutMs ?? 2500));
    const alreadyTried = new Set(candidates);
    for (const host of refreshed) {
      if (alreadyTried.has(host)) continue;
      alreadyTried.add(host);
      try {
        const topology = await fetchSonosTopology(host, options.fetchFn);
        if (topology.visibleRooms.length > 0) return { seedHost: host, topology };
        lastError = new Error(`Sonos speaker at ${host} did not report any visible rooms.`);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error("Could not reach Sonos speaker.");
      }
    }
  }

  const detail = lastError?.message ?? "Unknown error.";
  const actionableDetail = /network request failed|failed to fetch|network error|timed out|timeout|connection refused|not connected/i.test(detail)
    ? "Check that your iPhone and Sonos speakers are on Wi-Fi and that Revolve has Local Network access in iOS Settings. You can also enter a speaker IP manually in Connection options."
    : detail;
  throw new Error(
    `Found Sonos speaker candidates (${candidates.join(", ")}) but could not connect: ${actionableDetail}`,
  );
}
