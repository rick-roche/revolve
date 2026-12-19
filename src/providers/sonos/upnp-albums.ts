import { XMLSerializer, type Element } from "@xmldom/xmldom";
import { children, field, postSonosSoap, readSoapResponse, type SonosFetch, xmlRoot } from "./upnp-soap";
import { fetchSonosTopology, resolveCoordinatorForHost } from "./upnp-topology";
import { isValidSpeakerIPv4 } from "./upnp-read-probe";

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
  let writing = false;
  let playbackHost = host;
  const soap = async (name: keyof typeof services, action: string, args: Record<string, string> = {}, targetHost = host) => {
    const service = `urn:schemas-upnp-org:service:${name}:1`;
    return readSoapResponse(await postSonosSoap(targetHost, services[name], service, action, args, fetchFn), service, action);
  };
  const av = (action: string, args: Record<string, string> = {}) => soap("AVTransport", action, { InstanceID: "0", ...args }, playbackHost);
  async function resolvePlaybackCoordinator() {
    const topology = await fetchSonosTopology(host, fetchFn);
    const { group } = resolveCoordinatorForHost(topology, host);
    playbackHost = group.coordinatorHost;
    return group.coordinatorUuid;
  }

  async function browse(objectId: string, start: number, count: number) {
    const response = await soap("ContentDirectory", "Browse", {
      ObjectID: objectId, BrowseFlag: "BrowseDirectChildren", Filter: "*",
      StartingIndex: String(start), RequestedCount: String(count), SortCriteria: "",
    }, objectId === "Q:0" ? playbackHost : host);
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

  async function readAll(id: string, limit: number, signal?: AbortSignal) {
    const entries: Element[] = [];
    let firstPage: { total: number; updateId: string } | undefined;
    do {
      if (signal?.aborted) throw new DOMException("Catalogue acquisition cancelled.", "AbortError");
      const page = await browse(id, entries.length, 100);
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
      snapshot.push({
        id, title,
        ...(artist ? { artist } : {}),
        ...(artwork ? { artwork } : {}),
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

  async function transportState() {
    const response = await av("GetTransportInfo");
    const state = required(response, "CurrentTransportState");
    const status = Object.entries(states).find(([wireState]) => wireState === state)?.[1];
    if (!status || required(response, "CurrentTransportStatus") !== "OK") {
      throw new Error("Sonos did not report a usable transport state.");
    }
    return status;
  }

  async function playMode() {
    const settings = await av("GetTransportSettings");
    const value = field(settings, "PlayMode") ?? field(settings, "CurrentPlayMode");
    const mode = playModes.find(candidate => candidate === value);
    if (!mode) throw new Error("Sonos did not return a valid play mode.");
    return mode;
  }

  async function confirmQueueSource(source: string) {
    if (required(await av("GetMediaInfo"), "CurrentURI") !== source) {
      throw new Error("The current Sonos source is not the expected queue source.");
    }
  }

  async function readQueue(): Promise<Queue> {
    const { entries, updateId } = await readAll("Q:0", maxExistingQueueTracks);
    const uris = entries.map((entry, index) => {
      if (readEntryId(entry, "item") !== `Q:0/${index + 1}`) {
        throw new Error("Sonos returned an unexpected queue position.");
      }
      return localTrackUri(entry);
    });
    return { uris, updateId };
  }

  async function writeExclusively(operation: (send: typeof av) => Promise<void>) {
    if (writing) throw new Error("Another Sonos command is in progress.");
    writing = true;
    let lastAction: string | undefined;
    try {
      await operation((action, args) => {
        lastAction = action;
        return av(action, args);
      });
    } catch (error) {
      if (lastAction) {
        throw new Error(`Sonos operation unconfirmed after ${lastAction}. Inspect the speaker state before issuing another command.`, { cause: error });
      }
      throw error;
    } finally {
      writing = false;
    }
  }

  function editQueue(id: string, operation: "append" | "replace", trackId?: string) {
    return writeExclusively(async send => {
      if (!summaries.has(id)) throw new Error("Browse the Sonos library before editing the queue.");
      const coordinator = await resolvePlaybackCoordinator();
      const { entries } = await readAll(id, maxAlbumTracks);
      const serializer = new XMLSerializer();
      const tracks = entries.map(entry => ({
        id: readEntryId(entry, "item"),
        uri: localTrackUri(entry),
        metadata: `<DIDL-Lite xmlns="${didlNamespace}">${serializer.serializeToString(entry)}</DIDL-Lite>`,
      }));
      const selected = trackId === undefined ? 0 : tracks.findIndex(track => track.id === trackId);
      const selectedTrack = tracks[selected];
      if (!selectedTrack || new Set(tracks.map(track => track.id)).size !== tracks.length) {
        throw new Error("Sonos did not return an unambiguous album track selection.");
      }
      let queue = await readQueue();
      if (tracks.length + (operation === "append" ? queue.uris.length : 0) > maxQueueTracks) {
        throw new Error("The result would exceed the Sonos queue editing limit.");
      }

      const guard = async () => {
        if (await resolvePlaybackCoordinator() !== coordinator) throw new Error("The Sonos coordinator changed.");
        if (await transportState() !== "stopped") throw new Error("Sonos must be stopped before editing the queue.");
        const head = await browse("Q:0", 0, 1);
        if (head.updateId !== queue.updateId || head.total !== queue.uris.length) {
          throw new Error("The Sonos queue changed before the next command.");
        }
      };
      const confirmQueue = async (expected: string[]) => {
        const observed = await readQueue();
        if (observed.updateId === queue.updateId || !sameOrder(observed.uris, expected)) {
          throw new Error("Sonos did not confirm the expected queue order.");
        }
        queue = observed;
      };

      if (operation === "replace" && queue.uris.length > 0) {
        await guard();
        await send("RemoveAllTracksFromQueue");
        await confirmQueue([]);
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
      if (operation === "append") return;

      const source = `x-rincon-queue:${coordinator}#0`;
      const target = String(selected + 1);
      const confirmTrack = async () => {
        const position = await av("GetPositionInfo");
        if (required(position, "Track") !== target || required(position, "TrackURI") !== selectedTrack.uri) {
          throw new Error("Sonos did not select the requested track.");
        }
      };
      await guard();
      await send("SetAVTransportURI", { CurrentURI: source, CurrentURIMetaData: "" });
      await confirmQueueSource(source);
      await guard();
      await send("SetPlayMode", { NewPlayMode: "NORMAL" });
      if (await playMode() !== "NORMAL") throw new Error("Sonos did not turn off shuffle and repeat.");
      await guard();
      await send("Seek", { Unit: "TRACK_NR", Target: target });
      await guard();
      await confirmQueueSource(source);
      await confirmTrack();
      if (await playMode() !== "NORMAL") throw new Error("The Sonos play mode changed before playback.");
      await send("Play", { Speed: "1" });
      await confirmTransport("playing");
      await confirmTrack();
    });
  }

  async function confirmTransport(expected: "playing" | "paused" | "stopped") {
    for (let attempt = 0; attempt < 5; attempt++) {
      if (attempt > 0) await new Promise(resolve => setTimeout(resolve, 400));
      const status = await transportState();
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
      await resolvePlaybackCoordinator();
      const [status, mode, queue, position] = await Promise.all([
        transportState(), playMode(), browse("Q:0", 0, 1), av("GetPositionInfo"),
      ]);
      const metadata = field(position, "TrackMetaData");
      const item = metadata && metadata !== "NOT_IMPLEMENTED" ? didlEntries(metadata)[0] : undefined;
      const title = item && field(item, "title");
      return { status, playMode: mode, queueCount: queue.total, ...(title ? { title } : {}) };
    },
    playAlbum: (id: string, trackId?: string) => editQueue(id, "replace", trackId),
    appendAlbum: (id: string) => editQueue(id, "append"),
    control(action: "play" | "pause" | "stop") {
      return writeExclusively(async send => {
        const commands = { play: ["Play", "playing"], pause: ["Pause", "paused"], stop: ["Stop", "stopped"] } as const;
        const [command, expected] = commands[action];
        const coordinator = await resolvePlaybackCoordinator();
        if (action === "play") await confirmQueueSource(`x-rincon-queue:${coordinator}#0`);
        if (await transportState() === expected) return;
        await send(command, action === "play" ? { Speed: "1" } : {});
        await confirmTransport(expected);
      });
    },
  };
}
