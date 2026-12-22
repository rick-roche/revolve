import type { PlaybackCommand, PlaybackEvent, PlaybackProvider, PlaybackState, Target } from "../../contracts/providers";
import type { SonosFetch } from "./upnp-soap";
import { fetchSonosTopology, type SonosGroup, type SonosTopology } from "./upnp-topology";
import { addSonosUriToQueue, browseSonosQueue, clearSonosQueue, removeSonosQueueItem, reorderSonosQueueItem } from "./upnp-queue";
import { getSonosPlayMode, getSonosPositionInfo, getSonosTransportState, joinSonosGroup, seekSonosTime, sendSonosNext, sendSonosPrevious, sendSonosTransportCommand, setSonosPlayMode, type SonosPlayMode, ungroupSonosRoom } from "./upnp-transport";
import { getSonosGroupMute, getSonosGroupVolume, setSonosGroupMute, setSonosGroupVolume } from "./upnp-rendering";

type PlayableItem = Extract<import("../../contracts/providers").Availability, { available: true }>["item"];
type Options = { fetchFn?: SonosFetch; timeoutMs?: number; resolvePlayableItem?: (item: PlayableItem) => { uri: string; metadata: string } };
const failure = (e: unknown) => ({ ok: false as const, code: "SONOS_UNAVAILABLE" as const, message: e instanceof Error ? e.message : "Sonos request failed.", retryable: true });
const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
function modeFor(repeat: "off" | "one" | "all", shuffle: boolean): SonosPlayMode {
  return shuffle ? (repeat === "one" ? "SHUFFLE_REPEAT_ONE" : repeat === "all" ? "SHUFFLE" : "SHUFFLE_NOREPEAT") : repeat === "one" ? "REPEAT_ONE" : repeat === "all" ? "REPEAT_ALL" : "NORMAL";
}
export function createSonosPlaybackProvider(options: Options & { seedHost: string }): PlaybackProvider {
  const { seedHost } = options;
  const request = { ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}), ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}) };
  const fetchFn = options.fetchFn ?? fetch as unknown as SonosFetch;
  const resolve = options.resolvePlayableItem ?? ((item: PlayableItem) => {
    if (!/^(?:x-file-cifs:|x-file-mime:|file:|https?:)/i.test(item.providerRef) || /[\u0000-\u001f]/.test(item.providerRef)) throw new Error("Invalid Sonos playable URI.");
    const title = item.title ?? item.trackId;
    return { uri: item.providerRef, metadata: `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="${xml(item.trackId)}" parentID="0" restricted="1"><dc:title>${xml(title)}</dc:title>${item.artist ? `<upnp:artist>${xml(item.artist)}</upnp:artist>` : ""}${item.album ? `<upnp:album>${xml(item.album)}</upnp:album>` : ""}<res>${xml(item.providerRef)}</res></item></DIDL-Lite>` };
  });
  let pendingTopology: Promise<SonosTopology> | null = null;
  const topology = () => {
    if (!pendingTopology) {
      pendingTopology = fetchSonosTopology(seedHost, fetchFn).finally(() => { pendingTopology = null; });
    }
    return pendingTopology;
  };
  const groupFor = async (targetId: string): Promise<SonosGroup> => {
    const current = await topology();
    const group = current.groups.find(g => g.coordinatorUuid === targetId || g.members.some(m => m.uuid === targetId));
    if (!group) throw new Error("Sonos target is not in the current topology.");
    return group;
  };
  const targets = async () => {
    const current = await topology();
    return current.groups.map(g => ({ id: g.coordinatorUuid, name: g.coordinatorName, coordinatorId: g.coordinatorUuid, roomIds: g.members.map(m => m.uuid), capabilities: {} }));
  };
  return {
    async getCapabilities(targetId) { try { await groupFor(targetId); return { ok: true, value: {} }; } catch (e) { return failure(e); } },
    async reconnect() { try { await fetchSonosTopology(seedHost, fetchFn); return { ok: true, value: undefined }; } catch (e) { return failure(e); } },
    async listTargets() { try { return { ok: true, value: await targets() as Target[] }; } catch (e) { return failure(e); } },
    async getState(targetId) {
      try {
        const g = await groupFor(targetId), [state, pos, volume, mute, mode] = await Promise.all([getSonosTransportState(g.coordinatorHost, request), getSonosPositionInfo(g.coordinatorHost, request), getSonosGroupVolume(g.coordinatorHost, request), getSonosGroupMute(g.coordinatorHost, request), getSonosPlayMode(g.coordinatorHost, request)]);
        const errors = [!state.success && `transport: ${state.error}`, !pos.success && `position: ${pos.error}`, !volume.success && `volume: ${volume.error}`, !mute.success && `mute: ${mute.error}`].filter(Boolean);
        if (errors.length) throw new Error(`Unable to read Sonos playback state (${errors.join("; ")}).`);
        if (!state.success || !pos.success || !volume.success || !mute.success) throw new Error(`Unable to read Sonos playback state (${errors.join("; ")}).`);
        const status: PlaybackState["status"] = state.data === "no-media" ? "stopped" : state.data;
        const repeat = mode.success ? mode.data === "REPEAT_ONE" || mode.data === "SHUFFLE_REPEAT_ONE" ? "one" : mode.data === "REPEAT_ALL" || mode.data === "SHUFFLE" ? "all" : "off" : undefined;
        return { ok: true, value: { targetId, status, observedAt: new Date().toISOString(), positionSeconds: pos.data.relTime, durationSeconds: pos.data.trackDuration, volume: volume.data, source: pos.data.isExternalSource ? "external" : "local", ...(mode.success ? { repeat, shuffle: mode.data.startsWith("SHUFFLE") } : {}), ...(pos.data.title ? { title: pos.data.title } : {}), ...(pos.data.artist ? { artist: pos.data.artist } : {}), ...(pos.data.album ? { album: pos.data.album } : {}), ...(pos.data.artworkUri ? { artworkUri: pos.data.artworkUri } : {}) } };
      } catch (e) { return failure(e); }
    },
    async getQueue(targetId) {
      try { const g = await groupFor(targetId), r = await browseSonosQueue(g.coordinatorHost, request); if (!r.success) throw new Error(r.error); return { ok: true, value: { targetId, revision: r.data.updateId, items: r.data.items.map(x => ({ occurrenceId: x.id, title: x.title, ...(x.id ? { trackId: x.id } : {}), ...(x.artist ? { artist: x.artist } : {}), ...(x.album ? { album: x.album } : {}), ...(x.artworkUri ? { artworkUri: x.artworkUri } : {}) })), observedAt: new Date().toISOString() } }; }
      catch (e) { return failure(e); }
    },
    async execute(command: PlaybackCommand) {
      try {
        const g = await groupFor(command.targetId), host = g.coordinatorHost;
        if (command.expectedCoordinatorId !== g.coordinatorUuid) throw new Error("Sonos coordinator changed.");
        const send = async (r: { success: boolean; error?: string }) => { if (!r.success) throw new Error(r.error); };
        let queue: Awaited<ReturnType<typeof browseSonosQueue>> | undefined;
        if (command.type === "clearQueue" || command.type === "removeQueueItem" || command.type === "reorderQueueItem") {
          queue = await browseSonosQueue(host, request);
          if (!queue.success) throw new Error(queue.error);
          if (!queue.data.updateId || queue.data.updateId !== command.expectedQueueRevision) throw new Error("Sonos queue changed; refresh before editing.");
          if (queue.data.items.length !== queue.data.totalMatches) throw new Error("The complete Sonos queue is required before editing.");
          const currentGroup = await groupFor(command.targetId);
          if (currentGroup.coordinatorUuid !== g.coordinatorUuid || currentGroup.coordinatorHost !== host) throw new Error("Sonos coordinator changed.");
        }
        switch (command.type) {
          case "play": case "pause": case "stop": await send(await sendSonosTransportCommand(host, command.type === "play" ? "Play" : command.type === "pause" ? "Pause" : "Stop", request)); break;
          case "next": await send(await sendSonosNext(host, request)); break;
          case "previous": await send(await sendSonosPrevious(host, request)); break;
          case "seek": await send(await seekSonosTime(host, command.seconds, request)); break;
          case "setVolume": await send(await setSonosGroupVolume(host, command.volume, request)); break;
          case "setMute": await send(await setSonosGroupMute(host, command.muted, request)); break;
          case "setRepeat": case "setShuffle": {
            const current = await getSonosPlayMode(host, request); if (!current.success) throw new Error(current.error);
            const shuffle = current.data.startsWith("SHUFFLE"), repeat = current.data === "REPEAT_ONE" || current.data === "SHUFFLE_REPEAT_ONE" ? "one" : current.data === "REPEAT_ALL" || current.data === "SHUFFLE" ? "all" : "off";
            const next = command.type === "setShuffle" ? modeFor(repeat, command.enabled) : modeFor(command.mode, shuffle);
            await send(await setSonosPlayMode(host, next, request)); break;
          }
          case "clearQueue": await send(await clearSonosQueue(host, request)); break;
          case "replaceQueueAndPlay": case "appendQueue": case "playNext": {
            if (command.type === "replaceQueueAndPlay") await send(await clearSonosQueue(host, request));
            let position: number | undefined;
            for (const item of command.items) {
              const resolved = resolve(item), add = await addSonosUriToQueue(host, { uri: resolved.uri, metadata: resolved.metadata, enqueueAsNext: command.type === "playNext", ...(position === undefined ? {} : { desiredFirstTrackNumber: position }) }, request);
              if (!add.success) throw new Error(add.error); position ??= add.data.firstTrackNumberEnqueued;
            }
            if (command.type === "replaceQueueAndPlay") await send(await sendSonosTransportCommand(host, "Play", request)); break;
          }
          case "removeQueueItem": {
            if (!queue?.success || queue.data.items.filter(item => item.id === command.occurrenceId).length !== 1) throw new Error("Sonos queue occurrence is no longer available.");
            await send(await removeSonosQueueItem(host, command.occurrenceId, queue.data.updateId, request)); break;
          }
          case "reorderQueueItem": {
            if (!queue?.success) throw new Error("Sonos queue is unavailable.");
            const matches = queue.data.items.filter(item => item.id === command.occurrenceId);
            if (matches.length !== 1 || command.toIndex >= queue.data.items.length) throw new Error("Sonos queue occurrence or destination is no longer available.");
            const index = matches[0]!.index;
            if (index !== command.toIndex + 1) await send(await reorderSonosQueueItem(host, index, 1, command.toIndex + (index <= command.toIndex + 1 ? 2 : 1), queue.data.updateId, request));
            break;
          }
          case "setGroup": {
            const topology = await fetchSonosTopology(seedHost, fetchFn);
            const coordinatorId = command.expectedCoordinatorId;
            const coordinatorGroup = topology.groups.find(group =>
              group.coordinatorUuid === coordinatorId || group.members.some(member => member.uuid === coordinatorId),
            );
            const coordinator = coordinatorGroup?.members.find(member => member.uuid === coordinatorId)
              ?? topology.groups.flatMap(group => group.members).find(member => member.isCoordinator && member.uuid === coordinatorId);
            if (!coordinator) throw new Error("Sonos grouping coordinator is not in the current topology.");
            const currentGroup = topology.groups.find(group => group.members.some(member => member.uuid === coordinator.uuid));
            if (!currentGroup) throw new Error("Sonos grouping coordinator has no current group.");
            const desired = new Set(command.roomIds);
            for (const memberId of desired) {
              if (memberId === coordinator.uuid || currentGroup.members.some(member => member.uuid === memberId)) continue;
              const member = topology.visibleRooms.find(candidate => candidate.uuid === memberId);
              if (!member) throw new Error(`Sonos room ${memberId} is not in the current topology.`);
              await send(await joinSonosGroup(member.host, coordinator.uuid, request));
            }
            for (const member of currentGroup.members) {
              if (member.uuid !== coordinator.uuid && !desired.has(member.uuid)) {
                await send(await ungroupSonosRoom(member.host, request));
              }
            }
            break;
          }
        }
        return { ok: true, value: { accepted: true } };
      } catch (e) { return failure(e); }
    },
    async *observe(signal: AbortSignal): AsyncIterable<PlaybackEvent> { while (!signal.aborted) { await new Promise<void>(resolve => { const id = setTimeout(resolve, 1000); signal.addEventListener("abort", () => { clearTimeout(id); resolve(); }, { once: true }); }); if (!signal.aborted) yield { type: "topology" }; } },
  };
}
