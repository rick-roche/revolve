import { XMLSerializer, type Element } from "@xmldom/xmldom";
import { field } from "./upnp-soap";
import type { SonosGroup } from "./upnp-topology";

const maxAlbumTracks = 500;
const maxQueueTracks = 500;
const maxExistingQueueTracks = 10_000;
const didlNamespace = "urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/";
const states = { PLAYING: "playing", PAUSED_PLAYBACK: "paused", STOPPED: "stopped", TRANSITIONING: "transitioning", NO_MEDIA_PRESENT: "no-media" } as const;
const playModes = ["NORMAL", "REPEAT_ALL", "REPEAT_ONE", "SHUFFLE_NOREPEAT", "SHUFFLE", "SHUFFLE_REPEAT_ONE"] as const;
const writing = new Set<string>();
type Transport = (action: string, args?: Record<string, string>) => Promise<Element>;
type ReplacementTarget = { group: SonosGroup; source: string; updateId: string; total: number };
type Summary = { id: string; title: string; artist: string };
type Queue = { uris: string[]; updateId: string };
type Browse = (id: string, start: number, count: number, targetHost?: string) => Promise<{total: number; entries: Element[]; updateId: string}>;
type ReadAll = (id: string, limit: number, signal?: AbortSignal, targetHost?: string) => Promise<{entries: Element[]; updateId: string; total: number}>;

export function createSonosAlbumQueueController(deps: { summaries: Map<string, Summary>; browse: Browse; readAll: ReadAll; trackEntries?: Map<string, Element[]>; transport: (host: string) => Transport; resolvePlaybackGroup: () => Promise<SonosGroup>; required: (element: Element, name: string) => string; readEntryId: (entry: Element, kind: "container" | "item") => string; localTrackUri: (item: Element) => string }) {
  const { summaries, browse, readAll, trackEntries, transport, resolvePlaybackGroup, required, readEntryId, localTrackUri } = deps;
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
        const entries = trackEntries?.get(albumId) ?? (await readAll(albumId, maxAlbumTracks)).entries;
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
      let queue: Queue;
      if (replacement) {
        const head = await browse("Q:0", 0, 1, targetHost);
        if (head.total > maxExistingQueueTracks) {
          throw new Error("The existing Sonos queue exceeds the bounded inspection limit.");
        }
        queue = { uris: Array.from({ length: head.total }, () => ""), updateId: head.updateId };
      } else {
        queue = await readQueue(targetHost);
      }
      if (tracks.length + (replacement ? 0 : queue.uris.length) > maxQueueTracks) {
        throw new Error("The result would exceed the Sonos queue editing limit.");
      }
      if (replacement && tracks.length > maxQueueTracks) {
        throw new Error("The result would exceed the Sonos queue editing limit.");
      }

      const guardQueue = async () => {
        const head = await browse("Q:0", 0, 1, targetHost);
        if (head.updateId !== queue.updateId || head.total !== queue.uris.length) {
          throw new Error("The Sonos queue changed before the next command.");
        }
      };
      const guardPlaybackPreparation = async () => {
        await guardGroup();
        const status = await transportState(av);
        if (status !== "stopped" && status !== "paused") {
          throw new Error("Sonos started playing before album playback was ready.");
        }
      };
      if (replacement) {
        if (replacement.updateId !== queue.updateId || replacement.total !== queue.uris.length) {
          throw new Error("The Sonos queue changed. Open playback again to confirm replacement.");
        }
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
          await send("RemoveAllTracksFromQueue");
          queue = { uris: [], updateId: queue.updateId };
        }
      }
      if (!replacement) {
        await guardGroup();
        if (await transportState(av) !== "stopped") throw new Error("Sonos must be stopped before editing the queue.");
        await guardQueue();
      }
      const addTrack = async (track: { uri: string; metadata: string }) => {
        const position = String(queue.uris.length + 1);
        const response = await send("AddURIToQueue", {
          EnqueuedURI: track.uri, EnqueuedURIMetaData: track.metadata,
          DesiredFirstTrackNumberEnqueued: position, EnqueueAsNext: "0",
        });
        if (required(response, "FirstTrackNumberEnqueued") !== position ||
            required(response, "NumTracksAdded") !== "1" ||
            Number(required(response, "NewQueueLength")) !== queue.uris.length + 1) {
          throw new Error("Sonos did not confirm the requested insertion position.");
        }
        if (!replacement) {
          const observed = await browse("Q:0", Number(position) - 1, 1, targetHost);
          const entry = observed.entries[0];
          if (observed.updateId === queue.updateId || observed.total !== Number(position) ||
              observed.entries.length !== 1 || !entry ||
              readEntryId(entry, "item") !== `Q:0/${position}` || localTrackUri(entry) !== track.uri) {
            throw new Error("Sonos did not confirm the expected queue order.");
          }
          queue = { uris: [...queue.uris, track.uri], updateId: observed.updateId };
          return;
        }
        queue = { uris: [...queue.uris, track.uri], updateId: queue.updateId };
      };
      const start = replacement ? selected + 1 : tracks.length;
      for (const track of tracks.slice(0, start)) {
        await addTrack(track);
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
      await guardGroup();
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
      for (const track of tracks.slice(start)) await addTrack(track);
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

  return { preparePlayAlbum, preparePlayTracks, transportState, playMode, appendAlbum: (id: string) => editQueue(id), control: async (action: "play" | "pause" | "stop") => {
    const group = await resolvePlaybackGroup();
    return writeExclusively(group, async (send, av) => {
      const commands = { play: ["Play", "playing"], pause: ["Pause", "paused"], stop: ["Stop", "stopped"] } as const;
      const [command, expected] = commands[action];
      if (action === "play") await confirmQueueSource(av, `x-rincon-queue:${group.coordinatorUuid}#0`);
      if (await transportState(av) === expected) return;
      await send(command, action === "play" ? { Speed: "1" } : {});
      await confirmTransport(av, expected);
    });
  } };
}
