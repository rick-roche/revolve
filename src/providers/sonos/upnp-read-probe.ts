import { isValidSpeakerIPv4 } from "../../domain/local-host";
import { field, postSonosSoap, readSoapResponse, type SonosFetch } from "./upnp-soap";
export { isValidSpeakerIPv4 } from "../../domain/local-host";

export type Result<T> =
  | { success: true; data: T }
  | { success: false; error: string };

export interface SonosProbeData {
  albumsTotal: number;
  tracksTotal: number;
  queueTotal: number;
  queueUpdateId: string | null;
  latencyMs: number;
}

export function parseBrowseResponse(xml: string): {
  totalMatches: number;
  updateId: string | null;
} {
  const total = xml.match(/<(?:[\w.-]+:)?TotalMatches>\s*(\d+)\s*<\/(?:[\w.-]+:)?TotalMatches>/);
  const update = xml.match(/<(?:[\w.-]+:)?UpdateID>\s*([^<]*)\s*<\/(?:[\w.-]+:)?UpdateID>/);
  if (!total) throw new Error("Sonos response did not contain a valid TotalMatches");
  return { totalMatches: Number(total[1]), updateId: update?.[1] ?? null };
}

interface ProbeOptions {
  fetchFn?: (
    input: string,
    init?: RequestInit,
  ) => Promise<Pick<Response, "ok" | "status" | "text">>;
  timeoutMs?: number;
}

const SERVICE = "urn:schemas-upnp-org:service:ContentDirectory:1";

export async function probeSonosUpnpReadOnly(
  host: string,
  options: ProbeOptions = {},
): Promise<Result<SonosProbeData>> {
  if (!isValidSpeakerIPv4(host)) {
    return { success: false, error: "Enter a valid speaker IPv4 address." };
  }

  const fetchFn: SonosFetch = options.fetchFn
    ? (url, init) => options.fetchFn!(url, init)
    : fetch;
  const timeoutMs = options.timeoutMs ?? 6000;
  const startedAt = Date.now();
  const browse = async (objectId: string) => {
    const xml = await postSonosSoap(host, "/MediaServer/ContentDirectory/Control", SERVICE, "Browse", {
      ObjectID: objectId, BrowseFlag: "BrowseDirectChildren", Filter: "*",
      StartingIndex: "0", RequestedCount: "1", SortCriteria: "",
    }, fetchFn, timeoutMs);
    const response = readSoapResponse(xml, SERVICE, "Browse");
    const total = field(response, "TotalMatches");
    if (!total || !/^\d+$/.test(total)) throw new Error("Sonos response did not contain a valid TotalMatches");
    const updateId = field(response, "UpdateID");
    return { totalMatches: Number(total), updateId: updateId ?? null };
  };

  try {
    const [albums, tracks, queue] = await Promise.all([
      browse("A:ALBUM"),
      browse("A:TRACKS"),
      browse("Q:0"),
    ]);
    return {
      success: true,
      data: {
        albumsTotal: albums.totalMatches,
        tracksTotal: tracks.totalMatches,
        queueTotal: queue.totalMatches,
        queueUpdateId: queue.updateId,
        latencyMs: Date.now() - startedAt,
      },
    };
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === "AbortError" ||
      error instanceof Error && /timed out/i.test(error.message);
    return {
      success: false,
      error: timedOut
        ? "Sonos probe timed out. Check the speaker and local network."
        : error instanceof Error
          ? error.message
          : "Sonos probe failed.",
    };
  }
}
