import { useState } from "react";
import { Alert, Pressable, ScrollView, Text, useColorScheme, View } from "react-native";
import { useRouter } from "expo-router";
import { useSonosSession } from "../src/application/sonos-session-context";
import type { PlaybackCommand } from "../src/contracts/providers";
import { resolveColorScheme, theme, typography } from "../src/components/theme";

let sequence = 0;
type Tab = "Now Playing" | "Queue" | "Rooms";
type CommandInput = PlaybackCommand extends infer Command ? Command extends PlaybackCommand ? Omit<Command, "commandId"> : never : never;
const seconds = (value?: number) => `${Math.floor((value ?? 0) / 60)}:${String(Math.floor((value ?? 0) % 60)).padStart(2, "0")}`;

export default function Player() {
  const session = useSonosSession();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("Now Playing");
  const [error, setError] = useState("");
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  const state = session.playbackState;
  const activeTarget = session.targets.find(target => target.roomIds.includes(session.activeRoom?.uuid ?? ""));
  const activeGroup = session.topology?.groups.find(group => group.members.some(member => member.uuid === session.activeRoom?.uuid));
  const send = (fields: CommandInput) => {
    setError("");
    void session.executeCommand({ ...fields, commandId: `player-${++sequence}` }).catch(cause => setError(cause instanceof Error ? cause.message : "Sonos command failed."));
  };
  const action = (label: string, onPress: () => void, role: "button" | "tab" = "button", selected = false) =>
    <Pressable key={label} accessibilityRole={role} accessibilityLabel={label} accessibilityState={role === "tab" ? { selected } : undefined} onPress={onPress} style={{ minHeight: 44, minWidth: 44, justifyContent: "center", alignItems: "center", paddingHorizontal: 10, borderRadius: 8, backgroundColor: selected ? colors.accent : colors.surface, borderWidth: 1, borderColor: colors.border }}>
      <Text style={{ color: selected ? colors.onAccent : colors.textPrimary }}>{label}</Text>
    </Pressable>;
  const run = (type: "play" | "pause" | "stop" | "next" | "previous") => activeTarget && send({ type, targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId });
  const setVolume = (volume: number) => activeTarget && send({ type: "setVolume", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, volume: Math.max(0, Math.min(100, volume)) });
  const textStyle = { color: colors.textPrimary };
  return <View style={{ flex: 1, backgroundColor: colors.canvas, paddingTop: 48 }}>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, gap: 8 }}>
      {action("Close", () => router.back())}
      <Text accessibilityRole="header" style={{ ...textStyle, fontSize: typography.section, fontWeight: "700" }}>{session.activeRoom?.name ?? "Player"}</Text>
      {action("Refresh", () => { void session.refresh().catch(cause => setError(cause instanceof Error ? cause.message : "Refresh failed.")); })}
    </View>
    <View style={{ flexDirection: "row", gap: 8, padding: 12 }}>
      {(["Now Playing", "Queue", "Rooms"] as const).map(value => action(value, () => setTab(value), "tab", tab === value))}
    </View>
    {!!(error || session.error) && <Text accessibilityRole="alert" style={{ color: colors.danger, padding: 12 }}>{error || session.error}</Text>}
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
      {tab === "Now Playing" && <>
        <Text accessibilityRole="header" style={{ ...textStyle, fontSize: typography.nowPlayingTitle, fontWeight: "700" }}>{state?.title ?? "Nothing playing"}</Text>
        <Text style={{ color: colors.textSecondary }}>{session.activeRoom?.name ?? "No active room"}</Text>
        {state?.source === "external" && <Text accessibilityRole="alert" style={{ color: colors.textPrimary, backgroundColor: colors.elevated, padding: 12 }}>External source active. Queue controls may not control this playback.</Text>}
        <Text style={textStyle}>{seconds(state?.positionSeconds)} / {seconds(state?.durationSeconds)}</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>{action("Seek -15s", () => activeTarget && send({ type: "seek", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, seconds: Math.max(0, (state?.positionSeconds ?? 0) - 15) }))}{action("Seek +15s", () => activeTarget && send({ type: "seek", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, seconds: (state?.positionSeconds ?? 0) + 15 }))}</View>
        <View style={{ flexDirection: "row", gap: 8 }}>{action("Previous", () => run("previous"))}{action(state?.status === "playing" ? "Pause" : "Play", () => run(state?.status === "playing" ? "pause" : "play"))}{action("Next", () => run("next"))}{action("Stop", () => run("stop"))}</View>
        <View style={{ flexDirection: "row", gap: 8 }}>{action("Shuffle On", () => activeTarget && send({ type: "setShuffle", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, enabled: true }))}{action("Shuffle Off", () => activeTarget && send({ type: "setShuffle", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, enabled: false }))}</View>
        <View style={{ flexDirection: "row", gap: 8 }}>{(["off", "all", "one"] as const).map(mode => action(`Repeat ${mode[0]!.toUpperCase()}${mode.slice(1)}`, () => activeTarget && send({ type: "setRepeat", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, mode })))}</View>
        <View style={{ flexDirection: "row", gap: 8 }}>{action("Decrease volume", () => setVolume((state?.volume ?? 0) - 5))}<Text accessibilityLabel={`Volume ${state?.volume ?? 0}%`} style={{ color: colors.textPrimary, minHeight: 44, textAlignVertical: "center" }}>{state?.volume ?? "—"}%</Text>{action("Increase volume", () => setVolume((state?.volume ?? 0) + 5))}{action("Mute", () => activeTarget && send({ type: "setMute", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, muted: true }))}{action("Unmute", () => activeTarget && send({ type: "setMute", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, muted: false }))}</View>
      </>}
      {tab === "Queue" && <>
        <Text accessibilityRole="header" style={{ ...textStyle, fontSize: typography.section }}>Queue · {session.queue?.items.length ?? 0}</Text>
        {(session.queue?.items ?? []).length === 0 ? <Text style={textStyle}>Queue is empty.</Text> : session.queue?.items.map((item, index) => <View key={item.occurrenceId} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text style={{ ...textStyle, flex: 1 }}>{index + 1}. {item.title}</Text>
          {index > 0 && action(`Move Up ${item.title}`, () => activeTarget && session.queue && send({ type: "reorderQueueItem", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, occurrenceId: item.occurrenceId, expectedQueueRevision: session.queue.revision, toIndex: index - 1 }))}
          {index < (session.queue?.items.length ?? 0) - 1 && action(`Move Down ${item.title}`, () => activeTarget && session.queue && send({ type: "reorderQueueItem", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, occurrenceId: item.occurrenceId, expectedQueueRevision: session.queue.revision, toIndex: index + 1 }))}
          {action(`Remove ${item.title}`, () => activeTarget && session.queue && send({ type: "removeQueueItem", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, occurrenceId: item.occurrenceId, expectedQueueRevision: session.queue.revision }))}
        </View>)}
        {action("Clear Queue", () => Alert.alert("Clear queue?", "This removes all items from the Sonos queue.", [{ text: "Cancel", style: "cancel" }, { text: "Clear", style: "destructive", onPress: () => activeTarget && session.queue && send({ type: "clearQueue", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, expectedQueueRevision: session.queue.revision }) }]))}
      </>}
      {tab === "Rooms" && <>
        {(session.targets ?? []).map(target => {
          const room = session.topology?.visibleRooms.find(item => item.uuid === target.coordinatorId) ?? session.topology?.visibleRooms.find(item => target.roomIds.includes(item.uuid));
          const grouped = !!room && room.groupId === activeGroup?.groupId;
          return <View key={target.id} style={{ gap: 8, padding: 10, backgroundColor: colors.surface, borderRadius: 8 }}>
            {action(`${target.name}${target.roomIds.length > 1 ? ` · ${target.roomIds.length} rooms` : ""}`, () => room && void session.selectRoom(room.uuid), "button", target.roomIds.includes(session.activeRoom?.uuid ?? ""))}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {room && action(`Select ${target.name}`, () => void session.selectRoom(room.uuid))}
              {activeTarget && target.id !== activeTarget.id && action(`${grouped ? "Ungroup" : "Group"} ${target.name}`, () => {
                const roomIds = grouped
                  ? activeGroup?.members.filter(member => !target.roomIds.includes(member.uuid)).map(member => member.uuid) ?? [session.activeRoom!.uuid]
                  : [...new Set([...activeTarget.roomIds, ...target.roomIds])];
                send({ type: "setGroup", targetId: activeTarget.id, expectedCoordinatorId: activeTarget.coordinatorId, roomIds });
              })}
              {target.roomIds.includes(session.activeRoom?.uuid ?? "") && state?.volume !== undefined
                ? <>{action(`Decrease ${target.name} volume`, () => setVolume((state.volume ?? 0) - 5))}{action(`Increase ${target.name} volume`, () => setVolume((state.volume ?? 0) + 5))}</>
                : [25, 50, 75].map(volume => action(`${target.name} volume ${volume}%`, () => send({ type: "setVolume", targetId: target.id, expectedCoordinatorId: target.coordinatorId, volume })))}
              {action(`Mute ${target.name}`, () => send({ type: "setMute", targetId: target.id, expectedCoordinatorId: target.coordinatorId, muted: true }))}
              {action(`Unmute ${target.name}`, () => send({ type: "setMute", targetId: target.id, expectedCoordinatorId: target.coordinatorId, muted: false }))}
            </View>
          </View>;
        })}
      </>}
    </ScrollView>
  </View>;
}
