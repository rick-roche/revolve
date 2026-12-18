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

export function isValidSpeakerIPv4(host: string): boolean {
  const octets = host.split(".");
  return (
    octets.length === 4 &&
    octets.every((octet) => /^\d{1,3}$/.test(octet) && Number(octet) <= 255)
  );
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

const CONTROL_URL = "/MediaServer/ContentDirectory/Control";
const SERVICE = "urn:schemas-upnp-org:service:ContentDirectory:1";
const SOAP_ACTION = `${SERVICE}#Browse`;

function browseBody(objectId: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
<s:Body><u:Browse xmlns:u="${SERVICE}"><ObjectID>${objectId}</ObjectID><BrowseFlag>BrowseDirectChildren</BrowseFlag><Filter>*</Filter><StartingIndex>0</StartingIndex><RequestedCount>1</RequestedCount><SortCriteria></SortCriteria></u:Browse></s:Body></s:Envelope>`;
}

export async function probeSonosUpnpReadOnly(
  host: string,
  options: ProbeOptions = {},
): Promise<Result<SonosProbeData>> {
  if (!isValidSpeakerIPv4(host)) {
    return { success: false, error: "Enter a valid speaker IPv4 address." };
  }

  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? 6000;
  const startedAt = Date.now();
  const browse = async (objectId: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchFn(`http://${host}:1400${CONTROL_URL}`, {
        method: "POST",
        headers: {
          "Content-Type": "text/xml; charset=utf-8",
          SOAPAction: `"${SOAP_ACTION}"`,
        },
        body: browseBody(objectId),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Sonos returned HTTP ${response.status}`);
      return parseBrowseResponse(await response.text());
    } finally {
      clearTimeout(timer);
    }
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
    const timedOut = error instanceof DOMException && error.name === "AbortError";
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
