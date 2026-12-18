import {
  isValidSpeakerIPv4,
  type Result,
} from "./upnp-read-probe";
import { postSonosSoap, type SonosFetch } from "./upnp-soap";

export type SonosTransportState =
  | "playing"
  | "paused"
  | "stopped"
  | "transitioning"
  | "no-media";

type SonosTransportCommand = "Play" | "Pause" | "Stop";
export type SonosPlayMode =
  | "NORMAL"
  | "REPEAT_ALL"
  | "REPEAT_ONE"
  | "SHUFFLE_NOREPEAT"
  | "SHUFFLE"
  | "SHUFFLE_REPEAT_ONE";

interface TransportOptions {
  fetchFn?: SonosFetch;
  timeoutMs?: number;
}

const SERVICE = "urn:schemas-upnp-org:service:AVTransport:1";
const CONTROL_URL = "/MediaRenderer/AVTransport/Control";

function postAction(
  host: string,
  action: string,
  args: Record<string, string>,
  options: TransportOptions,
): Promise<string> {
  return postSonosSoap(host, CONTROL_URL, SERVICE, action, { InstanceID: "0", ...args }, options.fetchFn ?? fetch, options.timeoutMs);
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

function parsePlayMode(xml: string): SonosPlayMode {
  const match = xml.match(/<(?:[\w.-]+:)?CurrentPlayMode>\s*([^<]+)\s*<\/(?:[\w.-]+:)?CurrentPlayMode>/);
  const modes: readonly SonosPlayMode[] = ["NORMAL", "REPEAT_ALL", "REPEAT_ONE", "SHUFFLE_NOREPEAT", "SHUFFLE", "SHUFFLE_REPEAT_ONE"];
  if (!match || !modes.includes(match[1] as SonosPlayMode)) {
    throw new Error("Sonos response did not contain a valid play mode");
  }
  return match[1] as SonosPlayMode;
}

export async function getSonosPlayMode(host: string, options: TransportOptions = {}): Promise<Result<SonosPlayMode>> {
  if (!isValidSpeakerIPv4(host)) return { success: false, error: "Enter a valid speaker IPv4 address." };
  try {
    const xml = await postAction(host, "GetTransportSettings", {}, options);
    return { success: true, data: parsePlayMode(xml) };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Sonos play mode read failed." };
  }
}

export async function setSonosPlayMode(host: string, mode: SonosPlayMode, options: TransportOptions = {}): Promise<Result<void>> {
  if (!isValidSpeakerIPv4(host)) return { success: false, error: "Enter a valid speaker IPv4 address." };
  try {
    await postAction(host, "SetPlayMode", { NewPlayMode: mode }, options);
    return { success: true, data: undefined };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Sonos play mode update failed." };
  }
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
