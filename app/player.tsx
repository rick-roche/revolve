import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, Text, useColorScheme, useWindowDimensions, View } from "react-native";
import { useRouter } from "expo-router";
import { useSonosSession } from "../src/application/sonos-session-context";
import { SonosArtwork } from "../src/components/SonosArtwork";
import type { PlaybackCommand } from "../src/contracts/providers";
import { openMobileLibrary } from "../src/application/mobile-library";
import type { TrackDto } from "../src/database/library-queries";
import { resolveColorScheme, radius, theme, typeScale } from "../src/components/theme";

let sequence = 0;
type Tab = "Now Playing" | "Queue" | "Rooms";
type CommandInput = PlaybackCommand extends infer Command ? Command extends PlaybackCommand ? Omit<Command, "commandId"> : never : never;
const seconds = (value?: number) => `${Math.floor((value ?? 0) / 60)}:${String(Math.floor((value ?? 0) % 60)).padStart(2, "0")}`;

export default function Player() {
  const session = useSonosSession();
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const [tab, setTab] = useState<Tab>("Now Playing");
  const [error, setError] = useState("");
  const [groupRooms, setGroupRooms] = useState<string[]>([]);
  const [matchedTrack, setMatchedTrack] = useState<TrackDto | null>(null);
  const [favourited, setFavourited] = useState(false);
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  const state = session.playbackState;
  const activeTarget = session.targets.find(target => target.roomIds.includes(session.activeRoom?.uuid ?? ""));
  const canSeek = Boolean(activeTarget && state && state.source !== "external" && typeof state.durationSeconds === "number" && state.durationSeconds > 0);
  useEffect(() => {
    let live = true;
    setMatchedTrack(null);
    setFavourited(false);
    if (state?.source === "local" && state.title) {
      let library: ReturnType<typeof openMobileLibrary> | undefined;
      try {
        library = openMobileLibrary("sonos");
        const tracks = library.queries.search(state.title, 100).tracks;
        const normalize = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase().trim();
        const matches = tracks.filter(track => normalize(track.title) === normalize(state.title!)
          && (!state.artist || normalize(track.albumArtistName ?? "") === normalize(state.artist))
          && (!state.album || normalize(track.albumTitle) === normalize(state.album)));
        if (live && matches.length === 1) {
          setMatchedTrack(matches[0]!);
          setFavourited(library.isFavourite(matches[0]!.id));
        }
      } catch (cause) {
        if (live) setError(cause instanceof Error ? cause.message : "Could not look up this track.");
      } finally {
        library?.close();
      }
    }
    return () => { live = false; };
  }, [state?.source, state?.title, state?.artist, state?.album]);
  const activeGroup = session.topology?.groups.find(group => group.members.some(member => member.uuid === session.activeRoom?.uuid));
  const send = (fields: CommandInput) => {
    setError("");
    void session.executeCommand({ ...fields, commandId: `player-${++sequence}` }).catch(cause => setError(cause instanceof Error ? cause.message : "Sonos command failed."));
  };
  const action = (label: string, onPress: () => void, role: "button" | "tab" = "button", selected = false, primary = false, disabled = false) =>
    <Pressable key={label} accessibilityRole={role} accessibilityLabel={label} accessibilityState={{ ...(role === "tab" ? { selected } : {}), disabled }} disabled={disabled} onPress={onPress}
      style={{ minHeight: 44, minWidth: 44, justifyContent: "center", alignItems: "center", paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: primary ? colors.accent : selected ? colors.raised : "transparent" }}>
      <Text style={{ color: primary ? colors.onAccent : colors.textPrimary, fontWeight: selected || primary ? "600" : "400" }}>{label}</Text>
    </Pressable>;
  const run = (type: "play" | "pause" | "stop" | "next" | "previous") => activeTarget && send({ type, targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId });
  const setVolume = (volume: number) => activeTarget && send({ type: "setVolume", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, volume: Math.max(0, Math.min(100, volume)) });
  const repeat = state?.repeat;
  const repeatNext = repeat === "off" ? "all" : repeat === "all" ? "one" : "off";
  const artworkSize = Math.max(120, Math.min(300, width - 40, height < 700 ? height * 0.34 : width - 40));
  const targets = session.targets ?? [];
  const activeTargetName = activeTarget?.name ?? session.activeRoom?.name ?? "No room selected";
  const selectedGroupRooms = groupRooms.length ? groupRooms : [...new Set([...(activeTarget?.roomIds ?? []), ...targets.filter(target => target.id !== activeTarget?.id && activeGroup?.members.some(member => target.roomIds.includes(member.uuid))).flatMap(target => target.roomIds)])];
  return <View style={{ flex: 1, backgroundColor: colors.canvas, paddingTop: 48 }}>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, gap: 8 }}>
      {action("Close", () => router.back())}
      <Text accessibilityRole="header" numberOfLines={1} style={{ color: colors.textPrimary, fontSize: typeScale.section.size, fontWeight: "700", flex: 1, textAlign: "center" }}>
        {activeTargetName}{(activeTarget?.roomIds.length ?? 0) > 1 ? ` · ${activeTarget?.roomIds.length} rooms` : ""}
      </Text>
      {action("Refresh", () => { void session.refresh().catch(cause => setError(cause instanceof Error ? cause.message : "Refresh failed.")); })}
    </View>
    <View style={{ flexDirection: "row", alignSelf: "center", marginTop: 16, marginBottom: 20, padding: 3, borderRadius: radius.pill, backgroundColor: colors.surface }}>
      {(["Now Playing", "Queue", "Rooms"] as const).map(value => action(value, () => setTab(value), "tab", tab === value))}
    </View>
    {!!(error || session.error) && <Text accessibilityRole="alert" style={{ color: colors.error, paddingHorizontal: 16, paddingVertical: 8 }}>{error || session.error}</Text>}
    {session.status === "disconnected" ? <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 8 }}>
      <Text style={{ color: colors.textSecondary }}>Connect to control your Sonos rooms.</Text>
      {action("Connect to Sonos", () => { void session.connect().catch(cause => setError(cause instanceof Error ? cause.message : "Connection failed.")); }, "button", false, true)}
      {action("Close", () => router.back())}
    </View> : <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32, gap: 16 }}>
      {tab === "Now Playing" && <>
        <View style={{ alignItems: "center", paddingVertical: 4 }}>
          <SonosArtwork path={state?.artworkUri ?? null} label={state?.title ?? "Nothing playing"} seed={state?.title ?? session.activeRoom?.name ?? "revolve"} size={artworkSize} />
        </View>
        <Text accessibilityRole="header" numberOfLines={2} style={{ color: colors.textPrimary, fontSize: typeScale.albumTitle.size, lineHeight: typeScale.albumTitle.line, fontWeight: "700", textAlign: "center" }}>{state?.title ?? "Nothing playing"}</Text>
        {(state?.artist || state?.album) && <Text style={{ color: colors.textSecondary, fontSize: typeScale.body.size, textAlign: "center" }}>{[state.artist, state.album].filter(Boolean).join(" · ")}</Text>}
        <Text style={{ color: colors.textTertiary, fontSize: typeScale.caption.size, textAlign: "center" }}>{activeTargetName}{state?.source === "external" ? " · External source" : state ? " · Local library" : ""}</Text>
        {state?.source === "external" && <Text accessibilityRole="alert" style={{ color: colors.textSecondary, textAlign: "center" }}>External source active. Queue controls may not control this playback.</Text>}
        <View style={{ gap: 6 }}>
          <View accessibilityRole="adjustable" accessibilityLabel="Playback position" accessibilityValue={{ min: 0, max: state?.durationSeconds ?? 0, now: state?.positionSeconds ?? 0 }} accessibilityState={{ disabled: !canSeek }} accessibilityActions={canSeek ? [{ name: "increment", label: "Seek forward 15 seconds" }, { name: "decrement", label: "Seek backward 15 seconds" }] : []} onAccessibilityAction={event => {
            if (!canSeek || !activeTarget || !state) return;
            const position = event.nativeEvent.actionName === "increment"
              ? Math.min(state.durationSeconds!, (state.positionSeconds ?? 0) + 15)
              : Math.max(0, (state.positionSeconds ?? 0) - 15);
            send({ type: "seek", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, seconds: position });
          }} style={{ height: 4, backgroundColor: colors.raised, borderRadius: 2, overflow: "hidden" }}>
            <View style={{ height: 4, width: `${Math.min(100, (state?.durationSeconds ? (state.positionSeconds ?? 0) / state.durationSeconds : 0) * 100)}%`, backgroundColor: colors.accent }} />
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ color: colors.textSecondary, fontVariant: ["tabular-nums"] }}>{seconds(state?.positionSeconds)}</Text>
            <Text style={{ color: colors.textSecondary, fontVariant: ["tabular-nums"] }}>{seconds(state?.durationSeconds)}</Text>
          </View>
        </View>
        <View style={{ flexDirection: "row", justifyContent: "center", gap: 16 }}>{action("Seek -15s", () => activeTarget && send({ type: "seek", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, seconds: Math.max(0, (state?.positionSeconds ?? 0) - 15) }))}{action("Seek +15s", () => activeTarget && send({ type: "seek", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, seconds: (state?.positionSeconds ?? 0) + 15 }))}</View>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 18 }}>
          {action("Previous", () => run("previous"))}
          <Pressable accessibilityRole="button" accessibilityLabel={state?.status === "playing" ? "Pause" : "Play"} onPress={() => run(state?.status === "playing" ? "pause" : "play")} style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: colors.onAccent, fontSize: 20, fontWeight: "700" }}>{state?.status === "playing" ? "Ⅱ" : "▶"}</Text>
          </Pressable>
          {action("Next", () => run("next"))}
        </View>
        <View style={{ flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8 }}>
          {action("Shuffle", () => activeTarget && send({ type: "setShuffle", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, enabled: !state?.shuffle }), "button", !!state?.shuffle, false, state?.shuffle === undefined || state.source !== "local")}
          {action(`Repeat: ${repeat ? `${repeat[0]!.toUpperCase()}${repeat.slice(1)}` : "Unknown"}`, () => activeTarget && send({ type: "setRepeat", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, mode: repeatNext }), "button", !!repeat && repeat !== "off", false, repeat === undefined || state?.source !== "local")}
          {action("Stop", () => run("stop"))}
          {action(favourited ? "Favourited" : "Favourite", () => {
            if (!matchedTrack) return;
            const next = !favourited;
            setFavourited(next);
            try {
              const library = openMobileLibrary("sonos");
              try { library.setFavourite(matchedTrack.id, next); }
              finally { library.close(); }
            } catch (cause) {
              setFavourited(!next);
              setError(cause instanceof Error ? cause.message : "Could not update favourite.");
            }
          }, "button", favourited, false, !matchedTrack || state?.source !== "local")}
        </View>
        <View style={{ flexDirection: "row", justifyContent: "center", alignItems: "center", flexWrap: "wrap", gap: 4 }}>
          {action("Decrease volume", () => setVolume((state?.volume ?? 0) - 5))}
          <View style={{ width: 64, height: 4, backgroundColor: colors.raised, borderRadius: 2, overflow: "hidden" }}><View style={{ width: `${state?.volume ?? 0}%`, height: 4, backgroundColor: colors.accent }} /></View>
          <Text accessibilityLabel={`Volume ${state?.volume ?? 0}%`} style={{ color: colors.textPrimary, minWidth: 34, textAlign: "center", fontVariant: ["tabular-nums"] }}>{state?.volume ?? "—"}%</Text>
          {action("Increase volume", () => setVolume((state?.volume ?? 0) + 5))}
          {action("Mute", () => activeTarget && send({ type: "setMute", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, muted: true }))}
          {action("Unmute", () => activeTarget && send({ type: "setMute", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, muted: false }))}
        </View>
      </>}
      {tab === "Queue" && <>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typeScale.section.size, fontWeight: "600" }}>{activeTargetName} · {session.queue?.items.length ?? 0} items</Text>
          {action("Clear queue", () => Alert.alert("Clear queue?", "This removes all items from the Sonos queue.", [{ text: "Cancel", style: "cancel" }, { text: "Clear", style: "destructive", onPress: () => activeTarget && session.queue && send({ type: "clearQueue", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, expectedQueueRevision: session.queue.revision }) }]))}
        </View>
        {(session.queue?.items ?? []).length === 0 ? <Text style={{ color: colors.textSecondary }}>Queue is empty.</Text> : session.queue?.items.map((item, index) => {
          const isCurrent = !!session.queue?.currentOccurrenceId && session.queue.currentOccurrenceId === item.occurrenceId;
          const queueAction = (label: string, glyph: string, onPress: () => void) => <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}><Text style={{ color: colors.textPrimary }}>{glyph}</Text></Pressable>;
           return <View key={item.occurrenceId} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.hairline }}>
            <Text style={{ color: colors.textTertiary, minWidth: 22, fontVariant: ["tabular-nums"] }}>{String(index + 1).padStart(2, "0")}</Text>
            <SonosArtwork path={item.artworkUri ?? null} label={item.title} seed={item.occurrenceId} size={40} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ color: isCurrent ? colors.accent : colors.textPrimary, fontWeight: isCurrent ? "700" : "500" }}>{item.title}</Text>
              {!!item.artist && <Text numberOfLines={1} style={{ color: colors.textSecondary, fontSize: typeScale.caption.size }}>{item.artist}</Text>}
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
              {index > 0 && queueAction(`Move up ${item.title}`, "↑", () => activeTarget && session.queue && send({ type: "reorderQueueItem", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, occurrenceId: item.occurrenceId, expectedQueueRevision: session.queue.revision, toIndex: index - 1 }))}
              {index < (session.queue?.items.length ?? 0) - 1 && queueAction(`Move down ${item.title}`, "↓", () => activeTarget && session.queue && send({ type: "reorderQueueItem", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, occurrenceId: item.occurrenceId, expectedQueueRevision: session.queue.revision, toIndex: index + 1 }))}
              {queueAction(`Remove ${item.title}`, "✕", () => activeTarget && session.queue && send({ type: "removeQueueItem", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, occurrenceId: item.occurrenceId, expectedQueueRevision: session.queue.revision }))}
            </View>
          </View>;
        })}
      </>}
      {tab === "Rooms" && <>
        <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typeScale.section.size }}>Select a room</Text>
        {targets.map(target => {
          const room = session.topology?.visibleRooms.find(item => item.uuid === target.coordinatorId) ?? session.topology?.visibleRooms.find(item => target.roomIds.includes(item.uuid));
          const selected = target.id === activeTarget?.id;
          return <Pressable key={target.id} accessibilityRole="button" accessibilityLabel={`Select ${target.name}`} accessibilityState={{ selected }} onPress={() => room && void session.selectRoom(room.uuid)} style={{ minHeight: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: colors.hairline }}>
            <Text style={{ color: colors.textPrimary, fontSize: typeScale.body.size }}>{target.name}{target.roomIds.length > 1 ? ` · ${target.roomIds.length} rooms` : ""}</Text>
            {selected && <Text style={{ color: colors.accent, fontWeight: "600" }}>✓ Selected</Text>}
          </Pressable>;
        })}
         <View style={{ marginTop: 20, padding: 16, gap: 8, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.hairline, borderRadius: radius.sheet }}>
          <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typeScale.section.size }}>Group rooms</Text>
          <Text style={{ color: colors.textSecondary }}>Choose rooms to play together. This does not change the selected view until applied.</Text>
          {targets.map(target => {
            const included = selectedGroupRooms.some(id => target.roomIds.includes(id));
            return action(`${included ? "✓ " : ""}${target.name}`, () => setGroupRooms(current => {
              const base = current.length ? current : selectedGroupRooms;
              return included ? base.filter(id => !target.roomIds.includes(id)) : [...new Set([...base, ...target.roomIds])];
            }), "button", included);
          })}
          {action("Apply group", () => {
            if (!activeTarget) return;
            Alert.alert("Change room group?", "Grouping rooms may change playback in the selected rooms.", [
              { text: "Cancel", style: "cancel" },
              { text: "Apply", onPress: () => send({ type: "setGroup", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, roomIds: selectedGroupRooms }) },
            ]);
          }, "button", false, true)}
        </View>
      </>}
    </ScrollView>}
  </View>;
}
