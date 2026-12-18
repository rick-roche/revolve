import { XMLSerializer, type Element } from "@xmldom/xmldom";
import { children, field, postSonosSoap, readSoapResponse, type SonosFetch, xmlRoot } from "./upnp-soap";

export const personalSonosHost = "192.168.1.193";

const pageSize = 20;
const maxAlbumTracks = 500;
const maxQueueTracks = 500;
const didlNamespace = "urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/";
const services = {
  ContentDirectory: "/MediaServer/ContentDirectory/Control",
  AVTransport: "/MediaRenderer/AVTransport/Control",
  ZoneGroupTopology: "/ZoneGroupTopology/Control",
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

function requiredClass(entry: Element): string {
  const value = required(entry, "class");
  if (!/^object\.container\.[A-Za-z0-9._-]+$/.test(value)) {
    throw new Error("Sonos returned an unsupported catalogue classification.");
  }
  return value;
}

type Summary = { id: string; title: string; artist: string };
type Queue = { uris: string[]; updateId: string };

function localTrackUri(item: Element): string {
  const uri = required(item, "res");
  if (!/^x-file-cifs:\/\/[^/\s]+\/\S+$/i.test(uri)) {
    throw new Error("Sonos queue editing requires local music library tracks.");
  }
  return uri;
}

function sameOrder(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((uri, index) => uri === right[index]);
}

export function createSonosAlbums(host: string, fetchFn: SonosFetch) {
  if (host !== personalSonosHost) throw new Error(`This build only connects to ${personalSonosHost}.`);
  const summaries = new Map<string, Summary>();
  let writing = false;
  const soap = async (name: keyof typeof services, action: string, args: Record<string, string> = {}) => {
    const service = `urn:schemas-upnp-org:service:${name}:1`;
    return readSoapResponse(await postSonosSoap(host, services[name], service, action, args, fetchFn), service, action);
  };
  const av = (action: string, args: Record<string, string> = {}) => soap("AVTransport", action, { InstanceID: "0", ...args });

  async function soloCoordinator(): Promise<string> {
    const response = await soap("ZoneGroupTopology", "GetZoneGroupState");
    const topology = xmlRoot(required(response, "ZoneGroupState"));
    const groups = Array.from(topology.getElementsByTagName("ZoneGroup"));
    const matches = groups.flatMap(group => children(group).filter(member =>
      member.localName === "ZoneGroupMember" &&
      member.getAttribute("Location") === `http://${host}:1400/xml/device_description.xml`
    ).map(member => ({ group, member })));
    const match = matches[0];
    const uuid = match?.member.getAttribute("UUID");
    if (matches.length !== 1 || !match || !uuid || !/^RINCON_[A-F0-9]{12}01400$/.test(uuid) ||
        match.group.getAttribute("Coordinator") !== uuid ||
        children(match.group).length !== 1 || children(match.member).length !== 0 ||
        Array.from(topology.getElementsByTagName("ZoneGroupMember")).filter(member => member.getAttribute("UUID") === uuid).length !== 1) {
      throw new Error("The designated Sonos speaker must be a solo coordinator.");
    }
    return uuid;
  }

  async function browse(objectId: string, start: number, count: number) {
    const response = await soap("ContentDirectory", "Browse", {
      ObjectID: objectId, BrowseFlag: "BrowseDirectChildren", Filter: "*",
      StartingIndex: String(start), RequestedCount: String(count), SortCriteria: "",
    });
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

  async function readAll(id: string, limit: number) {
    const entries: Element[] = [];
    let firstPage: { total: number; updateId: string } | undefined;
    do {
      const page = await browse(id, entries.length, 100);
      firstPage ??= page;
      if (page.total > limit || page.total !== firstPage.total || page.updateId !== firstPage.updateId) {
        throw new Error("The Sonos list changed during browsing or exceeds the track limit.");
      }
      entries.push(...page.entries);
    } while (entries.length < firstPage.total);
    return { entries, updateId: firstPage.updateId };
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
    await soloCoordinator();
    const albumsPage = await readAll("A:ALBUM", 100_000);
    const snapshot = [];
    for (const albumElement of albumsPage.entries) {
      checkCancelled();
      const id = readEntryId(albumElement, "container");
      if (!id.startsWith("A:ALBUM/")) throw new Error("Sonos returned an unexpected album ID.");
      const title = required(albumElement, "title");
      const artist = field(albumElement, "albumArtist") || field(albumElement, "creator") || field(albumElement, "artist");
      const artworkValue = field(albumElement, "albumArtURI");
      const artwork = artworkValue && /^\/[^/\\\s][^\s]*$/.test(artworkValue) ? artworkValue : undefined;
      const tracksPage = await readAll(id, maxAlbumTracks);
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
    const genreRoots = (await readAll("A:GENRE", 100_000)).entries;
    const genres = [];
    const seenGenres = new Set<string>();
    for (const genre of genreRoots) {
      const genreId = readEntryId(genre, "container");
      if (!genreId.startsWith("A:GENRE/") || seenGenres.has(genreId)) {
        throw new Error("Sonos returned an invalid or duplicate genre container.");
      }
      seenGenres.add(genreId);
      if (requiredClass(genre) !== "object.container.genre.musicGenre") {
        throw new Error("Sonos returned an unexpected genre classification.");
      }
      const albumIds = new Set<string>();
      for (const entry of (await readAll(genreId, 100_000)).entries) {
        const albumId = readEntryId(entry, "container");
        if (requiredClass(entry) !== "object.container.album.musicAlbum" ||
            !albumId.startsWith("A:ALBUM/") || !snapshot.some(album => album.id === albumId)) {
          throw new Error("Sonos returned an unresolved or misclassified genre album.");
        }
        albumIds.add(albumId);
      }
      genres.push({ id: genreId, name: required(genre, "title"), albumIds: [...albumIds] });
    }
    checkCancelled();
    return { albums: snapshot, genres };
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
    const { entries, updateId } = await readAll("Q:0", maxQueueTracks);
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
      const coordinator = await soloCoordinator();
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
        if (await soloCoordinator() !== coordinator) throw new Error("The Sonos coordinator changed.");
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
      await soloCoordinator();
      const { entries, total } = await browse("A:ALBUM", start, pageSize);
      const albums = entries.map(entry => {
        const id = readEntryId(entry, "container");
        if (!id.startsWith("A:ALBUM/")) throw new Error("Sonos returned an unexpected album ID.");
        return {
          id, title: required(entry, "title"),
          artist: field(entry, "albumArtist") || field(entry, "creator") || field(entry, "artist") || "Unknown artist",
        };
      });
      if (new Set(albums.map(album => album.id)).size !== albums.length) {
        throw new Error("Sonos returned duplicate album IDs.");
      }
      for (const album of albums) summaries.set(album.id, album);
      const end = start + albums.length;
      return { albums, nextCursor: end < total ? String(end) : null };
    },
    async getAlbum(id: string) {
      const album = summaries.get(id);
      if (!album) throw new Error("Browse the Sonos library before opening an album.");
      await soloCoordinator();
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
      await soloCoordinator();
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
        const coordinator = await soloCoordinator();
        if (action === "play") await confirmQueueSource(`x-rincon-queue:${coordinator}#0`);
        if (await transportState() === expected) return;
        await send(command, action === "play" ? { Speed: "1" } : {});
        await confirmTransport(expected);
      });
    },
  };
}
