import {
  isValidSpeakerIPv4,
  type Result,
} from "./upnp-read-probe";
import { children, field, postSonosSoap, readSoapResponse, type SonosFetch, xmlRoot } from "./upnp-soap";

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

export interface SonosPositionInfo {
  track: number;
  trackDuration: number;
  relTime: number;
  trackUri: string;
  title?: string;
  artist?: string;
  album?: string;
  artworkUri?: string;
  isExternalSource: boolean;
}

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

function seconds(value: string): number {
  if (!value.trim() || value.trim().toUpperCase() === "NOT_IMPLEMENTED") return 0;
  const match = value.match(/^(\d+):([0-5]\d):([0-5]\d)$/);
  if (!match) throw new Error("Sonos returned an invalid time.");
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

function parsePosition(xml: string, service: string): SonosPositionInfo {
  const response = readSoapResponse(xml, service, "GetPositionInfo");
  const value = (name: string) => field(response, name) ?? "";
  const uri = value("TrackURI");
  const metadata = value("TrackMetaData");
  const result: SonosPositionInfo = {
    track: /^\d+$/.test(value("Track").trim()) ? Number(value("Track").trim()) : 0, trackDuration: seconds(value("TrackDuration")),
    relTime: seconds(value("RelTime")), trackUri: uri,
    isExternalSource: !!uri && !/^(x-rincon-queue:|file:|x-file-cifs:|x-file-mime:)/i.test(uri),
  };
  if (metadata && metadata !== "NOT_IMPLEMENTED") {
    const root = xmlRoot(metadata);
    const find = (name: string) => children(root).flatMap(entry => children(entry)).find(node => node.localName === name)?.textContent?.trim();
    const title = find("title"), artist = find("artist"), album = find("album"), artworkUri = find("albumArtURI");
    if (title) result.title = title;
    if (artist) result.artist = artist;
    if (album) result.album = album;
    if (artworkUri) result.artworkUri = artworkUri;
  }
  return result;
}

async function positionRequest(host: string, options: TransportOptions): Promise<Result<SonosPositionInfo>> {
  if (!isValidSpeakerIPv4(host)) return { success: false, error: "Enter a valid speaker IPv4 address." };
  try {
    const xml = await postAction(host, "GetPositionInfo", {}, options);
    return { success: true, data: parsePosition(xml, SERVICE) };
  } catch (error) { return { success: false, error: error instanceof Error ? error.message : "Sonos position read failed." }; }
}

function writeAction(host: string, action: string, args: Record<string, string>, options: TransportOptions): Promise<Result<void>> {
  if (!isValidSpeakerIPv4(host)) return Promise.resolve({ success: false, error: "Enter a valid speaker IPv4 address." });
  return postAction(host, action, args, options).then(() => ({ success: true, data: undefined }), error => ({ success: false, error: error instanceof Error ? error.message : `Sonos ${action} failed.` }));
}

export const sendSonosNext = (host: string, options: TransportOptions = {}) => writeAction(host, "Next", {}, options);
export const sendSonosPrevious = (host: string, options: TransportOptions = {}) => writeAction(host, "Previous", {}, options);
export function seekSonosTrack(host: string, trackNumber: number, options: TransportOptions = {}) {
  if (!Number.isInteger(trackNumber) || trackNumber < 1) return Promise.resolve({ success: false as const, error: "Track number must be a positive integer." });
  return writeAction(host, "Seek", { Unit: "TRACK_NR", Target: String(trackNumber) }, options);
}
export function seekSonosTime(host: string, secondsValue: number, options: TransportOptions = {}) {
  if (!Number.isFinite(secondsValue)) return Promise.resolve({ success: false as const, error: "Time must be finite." });
  const total = Math.floor(Math.max(0, secondsValue));
  const target = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60].map(n => String(n).padStart(2, "0")).join(":");
  return writeAction(host, "Seek", { Unit: "REL_TIME", Target: target }, options);
}
export const getSonosPositionInfo = positionRequest;
export function joinSonosGroup(memberHost: string, coordinatorUuid: string, options: TransportOptions = {}) {
  return writeAction(memberHost, "SetAVTransportURI", { CurrentURI: `x-rincon:${coordinatorUuid}`, CurrentURIMetaData: "" }, options);
}
export const ungroupSonosRoom = (memberHost: string, options: TransportOptions = {}) => writeAction(memberHost, "BecomeCoordinatorOfStandaloneGroup", {}, options);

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
