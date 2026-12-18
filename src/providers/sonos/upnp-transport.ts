import {
  isValidSpeakerIPv4,
  type Result,
} from "./upnp-read-probe";

export type SonosTransportState =
  | "playing"
  | "paused"
  | "stopped"
  | "transitioning"
  | "no-media";

type SonosTransportCommand = "Play" | "Pause" | "Stop";

interface TransportOptions {
  fetchFn?: (
    input: string,
    init?: RequestInit,
  ) => Promise<Pick<Response, "ok" | "status" | "text">>;
  timeoutMs?: number;
}

const SERVICE = "urn:schemas-upnp-org:service:AVTransport:1";
const CONTROL_URL = "/MediaRenderer/AVTransport/Control";

function soapBody(action: string, args: Record<string, string> = {}): string {
  const parameters = Object.entries(args)
    .map(([name, value]) => `<${name}>${value}</${name}>`)
    .join("");
  return `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
<s:Body><u:${action} xmlns:u="${SERVICE}"><InstanceID>0</InstanceID>${parameters}</u:${action}></s:Body></s:Envelope>`;
}

async function postAction(
  host: string,
  action: string,
  args: Record<string, string>,
  options: TransportOptions,
): Promise<string> {
  const fetchFn = options.fetchFn ?? fetch;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(
    () => {
      timedOut = true;
      controller.abort();
    },
    options.timeoutMs ?? 6000,
  );
  try {
    const response = await fetchFn(`http://${host}:1400${CONTROL_URL}`, {
      method: "POST",
      headers: {
        "Content-Type": "text/xml; charset=utf-8",
        SOAPAction: `"${SERVICE}#${action}"`,
      },
      body: soapBody(action, args),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Sonos returned HTTP ${response.status}`);
    }
    return await response.text();
  } catch (error) {
    if (timedOut) {
      throw new Error("Sonos transport request timed out.");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function parseTransportState(xml: string): SonosTransportState {
  const match = xml.match(
    /<(?:[\w.-]+:)?CurrentTransportState>\s*([^<]+)\s*<\/(?:[\w.-]+:)?CurrentTransportState>/,
  );
  const states: Record<string, SonosTransportState> = {
    PLAYING: "playing",
    PAUSED_PLAYBACK: "paused",
    STOPPED: "stopped",
    TRANSITIONING: "transitioning",
    NO_MEDIA_PRESENT: "no-media",
  };
  const state = match?.[1];
  if (!state || !states[state]) {
    throw new Error("Sonos response did not contain a valid transport state");
  }
  return states[state]!;
}

export async function getSonosTransportState(
  host: string,
  options: TransportOptions = {},
): Promise<Result<SonosTransportState>> {
  if (!isValidSpeakerIPv4(host)) {
    return { success: false, error: "Enter a valid speaker IPv4 address." };
  }
  try {
    const xml = await postAction(host, "GetTransportInfo", {}, options);
    return { success: true, data: parseTransportState(xml) };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Sonos transport state request failed.",
    };
  }
}

export async function sendSonosTransportCommand(
  host: string,
  command: SonosTransportCommand,
  options: TransportOptions = {},
): Promise<Result<void>> {
  if (!isValidSpeakerIPv4(host)) {
    return { success: false, error: "Enter a valid speaker IPv4 address." };
  }
  try {
    await postAction(
      host,
      command,
      command === "Play" ? { Speed: "1" } : {},
      options,
    );
    return { success: true, data: undefined };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Sonos transport command failed.",
    };
  }
}
