import { XMLSerializer, type Element } from "@xmldom/xmldom";
import { children, field, postSonosSoap, readSoapResponse, type SonosFetch, xmlRoot } from "./upnp-soap";
import { fetchSonosTopology, resolveCoordinatorForHost, type SonosGroup } from "./upnp-topology";
import { isValidSpeakerIPv4 } from "./upnp-read-probe";
import { extractReleaseYearFromMediaPath, parseReleaseYearFromDate } from "../../domain/release-year";

export const personalSonosHost = "192.168.1.193";

const pageSize = 20;
const maxAlbumTracks = 500;
const maxQueueTracks = 500;
const maxExistingQueueTracks = 10_000;
const didlNamespace = "urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/";
const services = {
  ContentDirectory: "/MediaServer/ContentDirectory/Control",
  AVTransport: "/MediaRenderer/AVTransport/Control",
} as const;

const states = {
  PLAYING: "playing",
  PAUSED_PLAYBACK: "paused",
  STOPPED: "stopped",
  TRANSITIONING: "transitioning",
  NO_MEDIA_PRESENT: "no-media",
} as const;
const playModes = ["NORMAL", "REPEAT_ALL", "REPEAT_ONE", "SHUFFLE_NOREPEAT", "SHUFFLE", "SHUFFLE_REPEAT_ONE"] as const;

function required(element: Element, name: string): string {
  const value = field(element, name);
  if (!value) throw new Error(`Sonos did not return ${name}.`);
  return value;
}

function readNumber(value: string, label: string): number {
  const number = Number(value);
  if (!/^(0|[1-9]\d*)$/.test(value) || !Number.isSafeInteger(number)) {
    throw new Error(`Sonos returned an invalid ${label}.`);
  }
  return number;
}

function readTime(value: string | undefined): number | undefined {
  const match = value?.match(/^(\d+):([0-5]\d):([0-5]\d)$/);
  if (!match) return undefined;
  const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  return Number.isSafeInteger(seconds) ? seconds : undefined;
}

function didlEntries(xml: string): Element[] {
  const root = xmlRoot(xml);
  if (root.localName !== "DIDL-Lite" || root.namespaceURI !== didlNamespace) {
    throw new Error("Sonos did not return DIDL-Lite metadata.");
  }
  const entries = children(root);
  if (entries.some(entry => entry.namespaceURI !== didlNamespace || (entry.localName !== "item" && entry.localName !== "container"))) {
    throw new Error("Sonos returned unexpected DIDL-Lite entries.");
  }
  return entries;
}

function readEntryId(entry: Element, kind: "container" | "item"): string {
  const id = entry.getAttribute("id");
  if (entry.localName !== kind || !id || id.length > 2048) throw new Error(`Sonos returned an invalid ${kind}.`);
  return id;
}

type Summary = { id: string; title: string; artist: string };
type Queue = { uris: string[]; updateId: string };
type ReplacementTarget = { group: SonosGroup; source: string; updateId: string; total: number };
const writing = new Set<string>();

function localTrackUri(item: Element): string {
  const uri = required(item, "res");
  if (
    uri.length > 4096 ||
    /[\u0000-\u001f]/.test(uri) ||
    !(/^(?:x-file-cifs|x-smb|http):\/\/[^/\s]+\/.+$/i.test(uri) ||
      /^x-file-cifs:\/\/\/[^/].*$/i.test(uri))
  ) {
    const scheme = uri.match(/^([a-z0-9+.-]+):/i)?.[1] ?? "unknown";
    throw new Error(`Sonos returned an unsupported local track URI (scheme: ${scheme}).`);
  }
  return uri;
}

function sameOrder(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((uri, index) => uri === right[index]);
}

export function createSonosAlbums(host: string, fetchFn: SonosFetch) {
  if (!isValidSpeakerIPv4(host)) throw new Error("Speaker IP address must be a valid IPv4 address.");
  const summaries = new Map<string, Summary>();
  const soap = async (name: keyof typeof services, action: string, args: Record<string, string> = {}, targetHost = host) => {
    const service = `urn:schemas-upnp-org:service:${name}:1`;
    return readSoapResponse(await postSonosSoap(targetHost, services[name], service, action, args, fetchFn), service, action);
  };
  const transport = (targetHost: string) => (action: string, args: Record<string, string> = {}) =>
    soap("AVTransport", action, { InstanceID: "0", ...args }, targetHost);
  type Transport = ReturnType<typeof transport>;
  async function resolvePlaybackGroup() {
    const topology = await fetchSonosTopology(host, fetchFn);
    return resolveCoordinatorForHost(topology, host).group;
  }

  async function browse(objectId: string, start: number, count: number, targetHost = host) {
    const response = await soap("ContentDirectory", "Browse", {
      ObjectID: objectId, BrowseFlag: "BrowseDirectChildren", Filter: "*",
      StartingIndex: String(start), RequestedCount: String(count), SortCriteria: "",
    }, targetHost);
    const total = readNumber(required(response, "TotalMatches"), "TotalMatches");
    const returned = readNumber(required(response, "NumberReturned"), "NumberReturned");
    const updateId = required(response, "UpdateID");
    readNumber(updateId, "UpdateID");
    const xml = field(response, "Result");
    const entries = xml ? didlEntries(xml) : [];
    if (xml === undefined || entries.length !== returned || returned > count ||
        returned > Math.max(0, total - start) || (returned === 0 && start < total)) {
      throw new Error("Sonos returned an incomplete browse page.");
    }
    return { total, entries, updateId };
  }

  async function readAll(id: string, limit: number, signal?: AbortSignal, targetHost = host) {
    const entries: Element[] = [];
    let firstPage: { total: number; updateId: string } | undefined;
    do {
      if (signal?.aborted) throw new DOMException("Catalogue acquisition cancelled.", "AbortError");
      const page = await browse(id, entries.length, 100, targetHost);
      firstPage ??= page;
      if (page.total > limit || page.total !== firstPage.total || page.updateId !== firstPage.updateId) {
        throw new Error("The Sonos list changed during browsing or exceeds the track limit.");
      }
      entries.push(...page.entries);
    } while (entries.length < firstPage.total);
    return { entries, updateId: firstPage.updateId, total: firstPage.total };
  }

  /**
   * Acquires one complete, read-only snapshot. Per-container UpdateIDs are
   * compared only within that container; UPnP does not define them as global
   * catalogue revisions.
   */
  async function getCompleteCatalogue(signal?: AbortSignal) {
    const checkCancelled = () => {
      if (signal?.aborted) throw new DOMException("Catalogue acquisition cancelled.", "AbortError");
    };
    checkCancelled();
    const albumsPage = await readAll("A:ALBUM", 100_000, signal);
    const snapshot = [];
    const seenAlbums = new Map<string, { title: string; artist: string | undefined }>();
    for (const albumElement of albumsPage.entries) {
      checkCancelled();
      const id = readEntryId(albumElement, "container");
      if (!id.startsWith("A:ALBUM/")) throw new Error("Sonos returned an unexpected album ID.");
      const title = required(albumElement, "title");
      const artist = field(albumElement, "albumArtist") || field(albumElement, "creator") || field(albumElement, "artist");
      const previous = seenAlbums.get(id);
      if (previous) {
        if (previous.title !== title || previous.artist !== artist) {
          throw new Error("Sonos returned an ambiguous album ID.");
        }
        continue;
      }
      seenAlbums.set(id, { title, artist });
      const artworkValue = field(albumElement, "albumArtURI");
      const artwork = artworkValue && /^\/[^/\\\s][^\s]*$/.test(artworkValue) ? artworkValue : undefined;
      const tracksPage = await readAll(id, maxAlbumTracks, signal);
      const tracks = tracksPage.entries.map(entry => {
        const disc = field(entry, "originalDiscNumber");
        const position = field(entry, "originalTrackNumber");
        const uri = localTrackUri(entry);
        return {
          id: readEntryId(entry, "item"),
          title: required(entry, "title"),
          uri,
          ...(disc ? { disc: readNumber(disc, "disc number") } : {}),
          ...(position ? { position: readNumber(position, "track number") } : {}),
          ...(field(entry, "artist") ? { artist: field(entry, "artist") } : {}),
        };
      });
      if (tracks.length === 0 || new Set(tracks.map(track => track.id)).size !== tracks.length) {
        throw new Error("Sonos returned an empty or ambiguous album track list.");
      }
      const releaseYear = parseReleaseYearFromDate(field(albumElement, "date")) ??
        parseReleaseYearFromDate(field(tracksPage.entries[0]!, "date")) ??
        extractReleaseYearFromMediaPath(artwork) ??
        extractReleaseYearFromMediaPath(tracks[0]?.uri);
      snapshot.push({
        id, title,
        ...(artist ? { artist } : {}),
        ...(artwork ? { artwork } : {}),
        ...(releaseYear !== undefined ? { releaseYear } : {}),
        tracks,
      });
    }
    // Genre children have not been proven to identify canonical A:ALBUM entries.
    // Do not publish speculative links or make catalogue refresh depend on them.
    const rootCheck = await browse("A:ALBUM", 0, 100);
    if (rootCheck.total !== albumsPage.total || rootCheck.updateId !== albumsPage.updateId) {
      throw new Error("The Sonos catalogue changed during acquisition.");
    }
    checkCancelled();
    return { albums: snapshot, genres: [] as { id: string; name: string; albumIds: string[] }[], updateId: albumsPage.updateId };
  }

  async function transportState(av: Transport) {
    const response = await av("GetTransportInfo");
    const state = required(response, "CurrentTransportState");
    const status = Object.entries(states).find(([wireState]) => wireState === state)?.[1];
    if (!status || required(response, "CurrentTransportStatus") !== "OK") {
      throw new Error("Sonos did not report a usable transport state.");
    }
    return status;
  }

  async function playMode(av: Transport) {
    const settings = await av("GetTransportSettings");
    const value = field(settings, "PlayMode") ?? field(settings, "CurrentPlayMode");
    const mode = playModes.find(candidate => candidate === value);
    if (!mode) throw new Error("Sonos did not return a valid play mode.");
    return mode;
  }

  async function confirmQueueSource(av: Transport, source: string) {
    if (required(await av("GetMediaInfo"), "CurrentURI") !== source) {
      throw new Error("The current Sonos source is not the expected queue source.");
    }
  }

  async function readQueue(targetHost: string): Promise<Queue> {
    const { entries, updateId } = await readAll("Q:0", maxExistingQueueTracks, undefined, targetHost);
    const uris = entries.map((entry, index) => {
      if (readEntryId(entry, "item") !== `Q:0/${index + 1}`) {
        throw new Error("Sonos returned an unexpected queue position.");
      }
      return localTrackUri(entry);
    });
    return { uris, updateId };
  }

  async function writeExclusively(group: SonosGroup, operation: (send: Transport, av: Transport) => Promise<void>) {
    const coordinator = group.coordinatorUuid;
    if (writing.has(coordinator)) throw new Error("Another Sonos command is in progress.");
    writing.add(coordinator);
    const av = transport(group.coordinatorHost);
    let lastAction: string | undefined;
    try {
      await operation((action, args) => {
        lastAction = action;
        return av(action, args);
      }, av);
    } catch (error) {
      if (lastAction) {
        throw new Error(`Sonos operation unconfirmed after ${lastAction}. Inspect the speaker state before issuing another command.`, { cause: error });
      }
      throw error;
    } finally {
      writing.delete(coordinator);
    }
  }

  async function preparePlayAlbum(id: string, trackId?: string) {
    const group = await resolvePlaybackGroup();
    const av = transport(group.coordinatorHost);
    const [head, media] = await Promise.all([
      browse("Q:0", 0, 1, group.coordinatorHost), av("GetMediaInfo"),
    ]);
    const target = { group, source: field(media, "CurrentURI") ?? "", updateId: head.updateId, total: head.total };
    return { rooms: group.members.map(member => member.name), play: () => editQueue(id, target, trackId) };
  }

  async function preparePlayTracks(selection: readonly { albumId: string; trackId: string }[]) {
    if (!selection.length || selection.length > maxQueueTracks ||
        selection.some(item => !item.albumId.startsWith("A:ALBUM/") || !item.trackId)) {
      throw new Error("Invalid mix track selection.");
    }
    const group = await resolvePlaybackGroup();
    const av = transport(group.coordinatorHost);
    const [head, media] = await Promise.all([
      browse("Q:0", 0, 1, group.coordinatorHost), av("GetMediaInfo"),
    ]);
    const target = { group, source: field(media, "CurrentURI") ?? "", updateId: head.updateId, total: head.total };
    const snapshot = selection.map(item => ({ ...item }));
    return { rooms: group.members.map(member => member.name), play: () => editQueue("", target, undefined, snapshot) };
  }

  async function editQueue(id: string, replacement?: ReplacementTarget, trackId?: string, selection?: readonly { albumId: string; trackId: string }[]) {
    const group = replacement?.group ?? await resolvePlaybackGroup();
    const targetHost = group.coordinatorHost;
    return writeExclusively(group, async (send, av) => {
      if (!selection && !summaries.has(id)) throw new Error("Browse the Sonos library before editing the queue.");
      const serializer = new XMLSerializer();
      const albumIds = selection ? [...new Set(selection.map(item => item.albumId))] : [id];
      const albums = new Map<string, { id: string; uri: string; metadata: string }[]>();
      for (const albumId of albumIds) {
        const { entries } = await readAll(albumId, maxAlbumTracks);
        const entriesForAlbum = entries.map(entry => ({
          id: readEntryId(entry, "item"),
          uri: localTrackUri(entry),
          metadata: `<DIDL-Lite xmlns="${didlNamespace}">${serializer.serializeToString(entry)}</DIDL-Lite>`,
        }));
        if (new Set(entriesForAlbum.map(track => track.id)).size !== entriesForAlbum.length) {
          throw new Error("Sonos returned ambiguous album tracks.");
        }
        albums.set(albumId, entriesForAlbum);
      }
      const tracks = selection ? selection.map(item => {
        const track = albums.get(item.albumId)?.find(candidate => candidate.id === item.trackId);
        if (!track) throw new Error("A selected mix track is no longer available. Refresh the library.");
        return track;
      }) : albums.get(id) ?? [];
      const selected = trackId === undefined ? 0 : tracks.findIndex(track => track.id === trackId);
      const selectedTrack = tracks[selected];
      if (!selectedTrack) {
        throw new Error("Sonos did not return an unambiguous album track selection.");
      }
      const guardGroup = async () => {
        const current = await resolvePlaybackGroup();
        if (current.coordinatorUuid !== group.coordinatorUuid || current.coordinatorHost !== targetHost ||
            current.groupId !== group.groupId || current.members.length !== group.members.length ||
            group.members.some(member => !current.members.some(other => other.uuid === member.uuid && other.host === member.host))) {
          throw new Error("The Sonos room group changed. Open playback again to confirm the new target.");
        }
      };
      await guardGroup();
      let queue = await readQueue(targetHost);
      if (tracks.length + (replacement ? 0 : queue.uris.length) > maxQueueTracks) {
        throw new Error("The result would exceed the Sonos queue editing limit.");
      }

      const guardQueue = async () => {
        const head = await browse("Q:0", 0, 1, targetHost);
        if (head.updateId !== queue.updateId || head.total !== queue.uris.length) {
          throw new Error("The Sonos queue changed before the next command.");
        }
      };
      const guard = async () => {
        await guardGroup();
        if (await transportState(av) !== "stopped") throw new Error("Sonos must be stopped before editing the queue.");
        await guardQueue();
      };
      const guardPlaybackPreparation = async () => {
        await guardGroup();
        const status = await transportState(av);
        if (status !== "stopped" && status !== "paused") {
          throw new Error("Sonos started playing before album playback was ready.");
        }
        await guardQueue();
      };
      const confirmQueue = async (expected: string[]) => {
        const observed = await readQueue(targetHost);
        if (observed.updateId === queue.updateId || !sameOrder(observed.uris, expected)) {
          throw new Error("Sonos did not confirm the expected queue order.");
        }
        queue = observed;
      };

      if (replacement) {
        if (replacement.updateId !== queue.updateId || replacement.total !== queue.uris.length) {
          throw new Error("The Sonos queue changed. Open playback again to confirm replacement.");
        }
        await guardGroup();
        const status = await transportState(av);
        if ((field(await av("GetMediaInfo"), "CurrentURI") ?? "") !== replacement.source) {
          throw new Error("The Sonos source changed. Open playback again to confirm replacement.");
        }
        await guardQueue();
        if (status === "playing" || status === "paused") {
          await send("Stop");
          await confirmTransport(av, "stopped");
        } else if (status !== "stopped") {
          throw new Error("Sonos is not ready for queue replacement. Try again when its playback state settles.");
        }
        if (queue.uris.length > 0) {
          await guard();
          await send("RemoveAllTracksFromQueue");
          await confirmQueue([]);
        }
      }
      for (const track of tracks) {
        await guard();
        const position = String(queue.uris.length + 1);
        const response = await send("AddURIToQueue", {
          EnqueuedURI: track.uri, EnqueuedURIMetaData: track.metadata,
          DesiredFirstTrackNumberEnqueued: position, EnqueueAsNext: "0",
        });
        if (required(response, "FirstTrackNumberEnqueued") !== position ||
            required(response, "NumTracksAdded") !== "1" ||
            required(response, "NewQueueLength") !== position) {
          throw new Error("Sonos did not confirm the requested insertion position.");
        }
        await confirmQueue([...queue.uris, track.uri]);
      }
      if (!replacement) return;

      const source = `x-rincon-queue:${group.coordinatorUuid}#0`;
      const target = String(selected + 1);
      const confirmTrack = async () => {
        const position = await av("GetPositionInfo");
        if (required(position, "Track") !== target || required(position, "TrackURI") !== selectedTrack.uri) {
          throw new Error("Sonos did not select the requested track.");
        }
      };
      await guard();
      await send("SetAVTransportURI", { CurrentURI: source, CurrentURIMetaData: "" });
      await confirmQueueSource(av, source);
      await guardPlaybackPreparation();
      await send("SetPlayMode", { NewPlayMode: "NORMAL" });
      if (await playMode(av) !== "NORMAL") throw new Error("Sonos did not turn off shuffle and repeat.");
      await guardPlaybackPreparation();
      await send("Seek", { Unit: "TRACK_NR", Target: target });
      await guardPlaybackPreparation();
      await confirmQueueSource(av, source);
      await confirmTrack();
      if (await playMode(av) !== "NORMAL") throw new Error("The Sonos play mode changed before playback.");
      await send("Play", { Speed: "1" });
      await confirmTransport(av, "playing");
      await confirmTrack();
    });
  }

  async function confirmTransport(av: Transport, expected: "playing" | "paused" | "stopped") {
    for (let attempt = 0; attempt < 5; attempt++) {
      if (attempt > 0) await new Promise(resolve => setTimeout(resolve, 400));
      const status = await transportState(av);
      if (status === expected) return;
    }
    throw new Error(`Sonos did not confirm transport state ${expected}.`);
  }

  return {
    async listAlbums(cursor: string | null) {
      const start = cursor === null ? 0 : readNumber(cursor, "album cursor");
      const { entries, total } = await browse("A:ALBUM", start, pageSize);
      const pageAlbums = new Map<string, Summary>();
      for (const entry of entries) {
        const id = readEntryId(entry, "container");
        if (!id.startsWith("A:ALBUM/")) throw new Error("Sonos returned an unexpected album ID.");
        const album = {
          id, title: required(entry, "title"),
          artist: field(entry, "albumArtist") || field(entry, "creator") || field(entry, "artist") || "Unknown artist",
        };
        const previous = pageAlbums.get(id);
        if (previous && (previous.title !== album.title || previous.artist !== album.artist)) {
          throw new Error("Sonos returned an ambiguous album ID.");
        }
        pageAlbums.set(id, album);
      }
      const albums = [...pageAlbums.values()];
      for (const album of albums) summaries.set(album.id, album);
      const end = start + entries.length;
      return { albums, nextCursor: end < total ? String(end) : null };
    },
    async getAlbum(id: string) {
      const album = summaries.get(id);
      if (!album) throw new Error("Browse the Sonos library before opening an album.");
      const { entries } = await readAll(id, maxAlbumTracks);
      const tracks = entries.map((entry, index) => {
        const disc = field(entry, "originalDiscNumber");
        const position = field(entry, "originalTrackNumber");
        return {
          id: readEntryId(entry, "item"),
          title: required(entry, "title"),
          disc: disc ? readNumber(disc, "disc number") : 1,
          position: position ? readNumber(position, "track number") : index + 1,
        };
      });
      if (new Set(tracks.map(track => track.id)).size !== tracks.length) {
        throw new Error("Sonos returned duplicate track IDs.");
      }
      return { ...album, tracks };
    },
    getCompleteCatalogue,
    async getState() {
      const group = await resolvePlaybackGroup();
      const av = transport(group.coordinatorHost);
      const [status, mode, queue, position] = await Promise.all([
        transportState(av), playMode(av), browse("Q:0", 0, 1, group.coordinatorHost), av("GetPositionInfo"),
      ]);
      const metadata = field(position, "TrackMetaData");
      const item = metadata && metadata !== "NOT_IMPLEMENTED" ? didlEntries(metadata)[0] : undefined;
      const title = item && field(item, "title");
      const positionSeconds = readTime(field(position, "RelTime"));
      const durationSeconds = readTime(field(position, "TrackDuration"));
      return { status, playMode: mode, queueCount: queue.total, ...(title ? { title } : {}),
        ...(positionSeconds !== undefined ? { positionSeconds } : {}),
        ...(durationSeconds !== undefined ? { durationSeconds } : {}) };
    },
    preparePlayAlbum,
    preparePlayTracks,
    appendAlbum: (id: string) => editQueue(id),
    async control(action: "play" | "pause" | "stop") {
      const group = await resolvePlaybackGroup();
      return writeExclusively(group, async (send, av) => {
        const commands = { play: ["Play", "playing"], pause: ["Pause", "paused"], stop: ["Stop", "stopped"] } as const;
        const [command, expected] = commands[action];
        if (action === "play") await confirmQueueSource(av, `x-rincon-queue:${group.coordinatorUuid}#0`);
        if (await transportState(av) === expected) return;
        await send(command, action === "play" ? { Speed: "1" } : {});
        await confirmTransport(av, expected);
      });
    },
  };
}
