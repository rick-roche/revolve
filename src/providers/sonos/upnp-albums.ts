import { type Element } from "@xmldom/xmldom";
import { children, field, postSonosSoap, readSoapResponse, type SonosFetch, xmlRoot } from "./upnp-soap";
import { fetchSonosTopology, resolveCoordinatorForHost } from "./upnp-topology";
import { isValidSpeakerIPv4 } from "./upnp-read-probe";
import { extractReleaseYearFromMediaPath, parseReleaseYearFromDate } from "../../domain/release-year";
import { createSonosAlbumQueueController } from "./upnp-album-queue";

export const personalSonosHost = "192.168.1.193";

const pageSize = 20;
const maxAlbumTracks = 500;
const maxRememberedAlbums = 500;
const didlNamespace = "urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/";
const services = {
  ContentDirectory: "/MediaServer/ContentDirectory/Control",
  AVTransport: "/MediaRenderer/AVTransport/Control",
} as const;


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

function rememberSummary(summaries: Map<string, Summary>, album: Summary): void {
  summaries.delete(album.id);
  summaries.set(album.id, album);
  if (summaries.size > maxRememberedAlbums) {
    const oldest = summaries.keys().next().value;
    if (oldest !== undefined) summaries.delete(oldest);
  }
}

export function createSonosAlbums(host: string, fetchFn: SonosFetch) {
  if (!isValidSpeakerIPv4(host)) throw new Error("Speaker IP address must be a valid IPv4 address.");
  const summaries = new Map<string, Summary>();
  const albumEntries = new Map<string, Element[]>();
  const soap = async (name: keyof typeof services, action: string, args: Record<string, string> = {}, targetHost = host) => {
    const service = `urn:schemas-upnp-org:service:${name}:1`;
    return readSoapResponse(await postSonosSoap(targetHost, services[name], service, action, args, fetchFn), service, action);
  };
  const transport = (targetHost: string) => (action: string, args: Record<string, string> = {}) =>
    soap("AVTransport", action, { InstanceID: "0", ...args }, targetHost);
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

  const queueController = createSonosAlbumQueueController({ summaries, browse, readAll, trackEntries: albumEntries, transport, resolvePlaybackGroup, required, readEntryId, localTrackUri });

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
      for (const album of albums) rememberSummary(summaries, album);
      const end = start + entries.length;
      return { albums, nextCursor: end < total ? String(end) : null };
    },
    async getAlbum(id: string) {
      if (!id.startsWith("A:ALBUM/") || id.length === "A:ALBUM/".length) throw new Error("Invalid Sonos album ID.");
      let album = summaries.get(id);
      if (!album) throw new Error("Browse the Sonos library before opening an album.");
      let entries = albumEntries.get(id);
      if (!entries) {
        const result = await readAll(id, maxAlbumTracks);
        entries = result.entries;
        if (!album) {
          const first = entries[0];
          if (first) album = { id, title: field(first, "album") || required(first, "title"), artist: field(first, "albumArtist") || field(first, "artist") || "Unknown artist" };
        }
        if (!album) throw new Error("The Sonos album is missing or empty.");
        albumEntries.set(id, entries);
      }
      if (!album) throw new Error("The Sonos album is missing or empty.");
      rememberSummary(summaries, album);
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
      if (!tracks.length) throw new Error("The Sonos album is empty.");
      return { ...album, tracks };
    },
    async resolveAlbum(id: string) {
      if (!id.startsWith("A:ALBUM/") || id.length === "A:ALBUM/".length) throw new Error("Invalid Sonos album ID.");
      const { entries } = await readAll(id, maxAlbumTracks);
      const first = entries[0];
      if (!first) throw new Error("The Sonos album is missing or empty.");
      const album = summaries.get(id) ?? {
        id,
        title: field(first, "album") || required(first, "title"),
        artist: field(first, "albumArtist") || field(first, "artist") || "Unknown artist",
      };
      albumEntries.set(id, entries);
      rememberSummary(summaries, album);
      const tracks = entries.map((entry, index) => {
        const disc = field(entry, "originalDiscNumber");
        const position = field(entry, "originalTrackNumber");
        return { id: readEntryId(entry, "item"), title: required(entry, "title"), disc: disc && /^\d+$/.test(disc) ? Number(disc) : 1, position: position && /^\d+$/.test(position) ? Number(position) : index + 1 };
      });
      if (new Set(tracks.map(track => track.id)).size !== tracks.length) throw new Error("Sonos returned duplicate track IDs.");
      return { ...album, tracks };
    },
    getCompleteCatalogue,
    async getState() {
      const group = await resolvePlaybackGroup();
      const av = transport(group.coordinatorHost);
      const [status, mode, queue, position] = await Promise.all([
        queueController.transportState(av), queueController.playMode(av), browse("Q:0", 0, 1, group.coordinatorHost), av("GetPositionInfo"),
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
    preparePlayAlbum: queueController.preparePlayAlbum,
    preparePlayTracks: queueController.preparePlayTracks,
    appendAlbum: queueController.appendAlbum,
    control: queueController.control
  };
}
