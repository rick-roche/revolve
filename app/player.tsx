import { useEffect, useState } from "react";
import { Alert, Platform, Pressable, ScrollView, Text, useColorScheme, useWindowDimensions, View } from "react-native";
import { useRouter } from "expo-router";
import { useSonosSession } from "../src/application/sonos-session-context";
import { SonosArtwork } from "../src/components/SonosArtwork";
import type { PlaybackCommand } from "../src/contracts/providers";
import { openMobileLibrary } from "../src/application/mobile-library";
import type { TrackDto } from "../src/database/library-queries";
import { resolveColorScheme, radius, theme, typeScale } from "../src/components/theme";
import { CheckIcon, ChevronIcon, HeartIcon, IconButton, NextIcon, PauseIcon, PlayIcon, PlusIcon, PrevIcon, QueueIcon, RefreshIcon, RepeatIcon, ShuffleIcon, SpeakerIcon, VolumeIcon } from "../src/components/ui";

let sequence = 0;
type Tab = "Queue" | "Rooms";
type CommandInput = PlaybackCommand extends infer Command ? Command extends PlaybackCommand ? Omit<Command, "commandId"> : never : never;
const seconds = (value?: number) => `${Math.floor((value ?? 0) / 60)}:${String(Math.floor((value ?? 0) % 60)).padStart(2, "0")}`;

export default function Player() {
  const session = useSonosSession();
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const [tab, setTab] = useState<Tab | null>(null);
  const [error, setError] = useState("");
  const [groupRooms, setGroupRooms] = useState<string[]>([]);
  const [matchedTrack, setMatchedTrack] = useState<TrackDto | null>(null);
  const [favourited, setFavourited] = useState(false);
  const [muted, setMuted] = useState(false);
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  const state = session.playbackState;
  const activeTarget = session.targets.find(target => target.roomIds.includes(session.activeRoom?.uuid ?? ""));
  const canSeek = Boolean(activeTarget && state && state.source !== "external" && typeof state.durationSeconds === "number" && state.durationSeconds > 0);
  useEffect(() => {
    let live = true;
    void Promise.resolve().then(() => {
      if (!live) return;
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
    });
    return () => { live = false; };
  }, [state?.source, state?.title, state?.artist, state?.album]);
  const activeGroup = session.topology?.groups.find(group => group.members.some(member => member.uuid === session.activeRoom?.uuid));
  const send = (fields: CommandInput) => {
    setError("");
    void session.executeCommand({ ...fields, commandId: `player-${++sequence}` }).catch(cause => setError(cause instanceof Error ? cause.message : "Sonos command failed."));
  };
  const action = (label: string, onPress: () => void, role: "button" | "tab" = "button", selected = false, primary = false, disabled = false) =>
    <Pressable key={label} accessibilityRole={role} accessibilityLabel={label} accessibilityState={{ ...(role === "tab" ? { selected } : {}), disabled }} disabled={disabled} onPress={onPress}
      style={{ minHeight: 44, minWidth: 44, justifyContent: "center", alignItems: "center", paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: primary ? colors.accent : selected ? colors.raised : "transparent", borderWidth: selected || primary ? 0 : 1, borderColor: colors.hairline }}>
      <Text style={{ color: primary ? colors.onAccent : colors.textPrimary, fontWeight: selected || primary ? "600" : "500" }}>{label}</Text>
    </Pressable>;
  const run = (type: "play" | "pause" | "stop" | "next" | "previous") => activeTarget && send({ type, targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId });
  const setVolume = (volume: number) => activeTarget && send({ type: "setVolume", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, volume: Math.max(0, Math.min(100, volume)) });
  const repeat = state?.repeat;
  const repeatNext = repeat === "off" ? "all" : repeat === "all" ? "one" : "off";
  const repeatLabel = `Repeat: ${repeat ? `${repeat[0]!.toUpperCase()}${repeat.slice(1)}` : "Unknown"}`;
  const artworkSize = Math.max(160, Math.min(316, width - 48, height < 700 ? Math.floor(height * 0.36) : width - 48));
  const progressPct = Math.min(100, (state?.durationSeconds ? (state.positionSeconds ?? 0) / state.durationSeconds : 0) * 100);
  const volumePct = Math.max(0, Math.min(100, state?.volume ?? 0));
  const targets = session.targets ?? [];
  const activeTargetName = activeTarget?.name ?? session.activeRoom?.name ?? "No room selected";
  const selectedGroupRooms = groupRooms.length ? groupRooms : [...new Set([...(activeTarget?.roomIds ?? []), ...targets.filter(target => target.id !== activeTarget?.id && activeGroup?.members.some(member => target.roomIds.includes(member.uuid))).flatMap(target => target.roomIds)])];
  const toggleFavourite = () => {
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
  };

  return <View style={{ flex: 1, backgroundColor: colors.canvas, paddingTop: Platform.OS === "ios" ? 12 : 48 }}>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, gap: 8 }}>
      <IconButton accessibilityLabel={tab ? "Back to Now Playing" : "Close"} variant="ghost" onPress={() => tab ? setTab(null) : router.back()}>
        <ChevronIcon direction={tab ? "left" : "down"} color={colors.textPrimary} size={11} />
      </IconButton>
      <Pressable accessibilityRole="button" accessibilityLabel={tab ? activeTargetName : `Rooms, ${activeTargetName}`} onPress={() => setTab(current => current === "Rooms" ? null : "Rooms")}
        style={{ flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }}>
        <Text accessibilityRole="header" numberOfLines={1} style={{ color: colors.textPrimary, fontSize: 16, fontWeight: "600", letterSpacing: -0.2 }}>
          {activeTargetName}{(activeTarget?.roomIds.length ?? 0) > 1 ? ` · ${activeTarget?.roomIds.length} rooms` : ""}
        </Text>
        <ChevronIcon direction="down" color={colors.textSecondary} size={7} />
      </Pressable>
      <IconButton accessibilityLabel="Refresh" variant="ghost" onPress={() => { void session.refresh().catch(cause => setError(cause instanceof Error ? cause.message : "Refresh failed.")); }}>
        <RefreshIcon color={colors.textSecondary} size={18} />
      </IconButton>
    </View>
    {!!(error || session.error) && <Text accessibilityRole="alert" style={{ color: colors.error, paddingHorizontal: 20, paddingVertical: 8 }}>{error || session.error}</Text>}
    {session.status === "disconnected" ? <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 12, paddingHorizontal: 24 }}>
      <Text style={{ color: colors.textSecondary, fontSize: 16 }}>Connect to control your Sonos rooms.</Text>
      {action("Connect to Sonos", () => { void session.connect().catch(cause => setError(cause instanceof Error ? cause.message : "Connection failed.")); }, "button", false, true)}
      {action("Close", () => router.back())}
    </View> : <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 12, paddingBottom: 24, gap: 18 }}>
      {tab === null && <>
        <View style={{ alignItems: "center", paddingVertical: 4 }}>
          <SonosArtwork path={state?.artworkUri ?? null} label={state?.title ?? "Nothing playing"} seed={state?.title ?? session.activeRoom?.name ?? "revolve"} size={artworkSize} />
        </View>
        <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginTop: 4 }}>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text accessibilityRole="header" numberOfLines={2} style={{ color: colors.textPrimary, fontSize: 24, lineHeight: 30, fontWeight: "700", letterSpacing: -0.4 }}>{state?.title ?? "Nothing playing"}</Text>
            {(state?.artist || state?.album) && <Text numberOfLines={1} style={{ color: colors.textSecondary, fontSize: 16, lineHeight: 22 }}>{[state.artist, state.album].filter(Boolean).join(" · ")}</Text>}
            <Text numberOfLines={1} style={{ color: colors.textTertiary, fontSize: typeScale.caption.size, lineHeight: typeScale.caption.line }}>{activeTargetName}{state?.source === "external" ? " · External source" : state ? " · Local library" : ""}</Text>
          </View>
          <IconButton accessibilityLabel={favourited ? "Favourited" : "Favourite"} accessibilityState={{ selected: favourited, disabled: !matchedTrack || state?.source !== "local" }} disabled={!matchedTrack || state?.source !== "local"} onPress={toggleFavourite}>
            <HeartIcon filled={favourited} color={favourited ? colors.accent : colors.textPrimary} size={22} />
          </IconButton>
        </View>
        {state?.source === "external" && <Text accessibilityRole="alert" style={{ color: colors.textSecondary, fontSize: 13 }}>External source active. Queue controls may not control this playback.</Text>}
        <View style={{ gap: 2 }}>
          <View accessibilityRole="adjustable" accessibilityLabel="Playback position" accessibilityValue={{ min: 0, max: state?.durationSeconds ?? 0, now: state?.positionSeconds ?? 0 }} accessibilityState={{ disabled: !canSeek }} accessibilityActions={canSeek ? [{ name: "increment", label: "Seek forward 15 seconds" }, { name: "decrement", label: "Seek backward 15 seconds" }] : []} onAccessibilityAction={event => {
            if (!canSeek || !activeTarget || !state) return;
            const position = event.nativeEvent.actionName === "increment"
              ? Math.min(state.durationSeconds!, (state.positionSeconds ?? 0) + 15)
              : Math.max(0, (state.positionSeconds ?? 0) - 15);
            send({ type: "seek", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, seconds: position });
          }} style={{ minHeight: 44, justifyContent: "center" }}>
            <View style={{ height: 4, backgroundColor: colors.raised, borderRadius: 2, justifyContent: "center" }}>
              <View style={{ height: 4, width: `${progressPct}%`, backgroundColor: colors.accent, borderRadius: 2 }} />
              <View style={{ position: "absolute", left: `${progressPct}%`, marginLeft: -6, width: 12, height: 12, borderRadius: 6, backgroundColor: colors.accent }} />
            </View>
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ color: colors.textTertiary, fontSize: 12, fontVariant: ["tabular-nums"] }}>{seconds(state?.positionSeconds)}</Text>
            <Text style={{ color: colors.textTertiary, fontSize: 12, fontVariant: ["tabular-nums"] }}>{seconds(state?.durationSeconds)}</Text>
          </View>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 4 }}>
          <IconButton accessibilityLabel="Shuffle" accessibilityState={{ selected: !!state?.shuffle, disabled: state?.shuffle === undefined || state.source !== "local" }} disabled={state?.shuffle === undefined || state.source !== "local"}
            onPress={() => activeTarget && send({ type: "setShuffle", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, enabled: !state?.shuffle })}>
            <ShuffleIcon color={state?.shuffle ? colors.accent : colors.textSecondary} size={20} />
          </IconButton>
          <IconButton accessibilityLabel="Previous" onPress={() => run("previous")}>
            <PrevIcon color={colors.textPrimary} size={22} />
          </IconButton>
          <Pressable accessibilityRole="button" accessibilityLabel={state?.status === "playing" ? "Pause" : "Play"} onPress={() => run(state?.status === "playing" ? "pause" : "play")}
            style={({ pressed }) => ({ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.8 : 1 })}>
            {state?.status === "playing" ? <PauseIcon color={colors.onAccent} size={22} /> : <PlayIcon color={colors.onAccent} size={22} />}
          </Pressable>
          <IconButton accessibilityLabel="Next" onPress={() => run("next")}>
            <NextIcon color={colors.textPrimary} size={22} />
          </IconButton>
          <IconButton accessibilityLabel={repeatLabel} accessibilityState={{ selected: !!repeat && repeat !== "off", disabled: repeat === undefined || state?.source !== "local" }} disabled={repeat === undefined || state?.source !== "local"}
            onPress={() => activeTarget && send({ type: "setRepeat", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, mode: repeatNext })}>
            <RepeatIcon color={repeat && repeat !== "off" ? colors.accent : colors.textSecondary} size={20} />
          </IconButton>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <IconButton accessibilityLabel="Decrease volume" onPress={() => setVolume((state?.volume ?? 0) - 5)}>
            <VolumeIcon color={colors.textSecondary} size={18} />
          </IconButton>
          <View style={{ flex: 1, height: 4, backgroundColor: colors.raised, borderRadius: 2, justifyContent: "center" }}>
            <View style={{ width: `${volumePct}%`, height: 4, backgroundColor: colors.accent, borderRadius: 2 }} />
            <View style={{ position: "absolute", left: `${volumePct}%`, marginLeft: -5, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent }} />
          </View>
          <Text accessibilityLabel={`Volume ${state?.volume ?? 0}%`} style={{ color: colors.textTertiary, fontSize: 12, minWidth: 32, textAlign: "right", fontVariant: ["tabular-nums"] }}>{state?.volume ?? "—"}%</Text>
          <IconButton accessibilityLabel="Increase volume" onPress={() => setVolume((state?.volume ?? 0) + 5)}>
            <PlusIcon color={colors.textPrimary} size={16} />
          </IconButton>
          <Pressable accessibilityRole="button" accessibilityLabel={muted ? "Unmute" : "Mute"} onPress={() => {
            const next = !muted;
            setMuted(next);
            if (activeTarget) send({ type: "setMute", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, muted: next });
          }} style={{ minHeight: 44, paddingHorizontal: 10, justifyContent: "center", borderRadius: radius.pill, backgroundColor: muted ? colors.raised : "transparent" }}>
            <Text style={{ color: muted ? colors.accent : colors.textTertiary, fontSize: 12, fontWeight: "600" }}>{muted ? "Muted" : "Mute"}</Text>
          </Pressable>
        </View>
      </>}
      {tab === "Queue" && <>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typeScale.section.size, fontWeight: "600" }}>{activeTargetName} · {session.queue?.items.length ?? 0} items</Text>
          {action("Clear queue", () => Alert.alert("Clear queue?", "This removes all items from the Sonos queue.", [{ text: "Cancel", style: "cancel" }, { text: "Clear", style: "destructive", onPress: () => activeTarget && session.queue && send({ type: "clearQueue", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, expectedQueueRevision: session.queue.revision }) }]))}
        </View>
        {(session.queue?.items ?? []).length === 0 ? <Text style={{ color: colors.textSecondary }}>Queue is empty.</Text> : session.queue?.items.map((item, index) => {
          const isCurrent = !!session.queue?.currentOccurrenceId && session.queue.currentOccurrenceId === item.occurrenceId;
          const queueAction = (label: string, glyph: string, onPress: () => void) => <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}><Text style={{ color: colors.textSecondary }}>{glyph}</Text></Pressable>;
          return <View key={item.occurrenceId} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.hairline }}>
            <Text style={{ color: isCurrent ? colors.accent : colors.textTertiary, minWidth: 22, fontVariant: ["tabular-nums"], fontWeight: isCurrent ? "700" : "400" }}>{String(index + 1).padStart(2, "0")}</Text>
            <SonosArtwork path={item.artworkUri ?? null} label={item.title} seed={item.occurrenceId} size={44} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ color: isCurrent ? colors.accent : colors.textPrimary, fontWeight: isCurrent ? "700" : "500", fontSize: 15 }}>{item.title}</Text>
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
        <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typeScale.section.size, fontWeight: "600" }}>Select a room</Text>
        {targets.map(target => {
          const room = session.topology?.visibleRooms.find(item => item.uuid === target.coordinatorId) ?? session.topology?.visibleRooms.find(item => target.roomIds.includes(item.uuid));
          const selected = target.id === activeTarget?.id;
          return <Pressable key={target.id} accessibilityRole="button" accessibilityLabel={`Select ${target.name}`} accessibilityState={{ selected }} onPress={() => room && void session.selectRoom(room.uuid)} style={{ minHeight: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, borderBottomWidth: 1, borderBottomColor: colors.hairline }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12, flex: 1 }}>
              <SpeakerIcon color={selected ? colors.accent : colors.textSecondary} size={18} />
              <Text style={{ color: colors.textPrimary, fontSize: typeScale.body.size, fontWeight: selected ? "600" : "400" }}>{target.name}{target.roomIds.length > 1 ? ` · ${target.roomIds.length} rooms` : ""}</Text>
            </View>
            {selected && <CheckIcon color={colors.accent} size={18} />}
          </Pressable>;
        })}
        <View style={{ marginTop: 12, padding: 16, gap: 10, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.hairline, borderRadius: radius.sheet }}>
          <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typeScale.section.size, fontWeight: "600" }}>Group rooms</Text>
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>Choose rooms to play together. This does not change the selected view until applied.</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {targets.map(target => {
              const included = selectedGroupRooms.some(id => target.roomIds.includes(id));
              return action(`${included ? "✓ " : ""}${target.name}`, () => setGroupRooms(current => {
                const base = current.length ? current : selectedGroupRooms;
                return included ? base.filter(id => !target.roomIds.includes(id)) : [...new Set([...base, ...target.roomIds])];
              }), "button", included);
            })}
          </View>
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
    {session.status !== "disconnected" && <View style={{ flexDirection: "row", gap: 12, paddingHorizontal: 24, paddingTop: 10, paddingBottom: 28, backgroundColor: colors.canvas }}>
      <Pressable accessibilityRole="tab" accessibilityLabel="Rooms" accessibilityState={{ selected: tab === "Rooms" }} onPress={() => setTab(current => current === "Rooms" ? null : "Rooms")}
        style={({ pressed }) => ({ flex: 1, minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: radius.control, borderWidth: 1, borderColor: tab === "Rooms" ? colors.accent : colors.hairline, backgroundColor: tab === "Rooms" ? colors.raised : colors.surface, opacity: pressed ? 0.78 : 1 })}>
        <SpeakerIcon color={tab === "Rooms" ? colors.accent : colors.textPrimary} size={18} />
        <Text style={{ color: colors.textPrimary, fontSize: 15, fontWeight: "600" }}>Rooms</Text>
      </Pressable>
      <Pressable accessibilityRole="tab" accessibilityLabel="Queue" accessibilityState={{ selected: tab === "Queue" }} onPress={() => setTab(current => current === "Queue" ? null : "Queue")}
        style={({ pressed }) => ({ flex: 1, minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: radius.control, borderWidth: 1, borderColor: tab === "Queue" ? colors.accent : colors.hairline, backgroundColor: tab === "Queue" ? colors.raised : colors.surface, opacity: pressed ? 0.78 : 1 })}>
        <QueueIcon color={tab === "Queue" ? colors.accent : colors.textPrimary} size={18} />
        <Text style={{ color: colors.textPrimary, fontSize: 15, fontWeight: "600" }}>Queue</Text>
      </Pressable>
    </View>}
  </View>;
}
