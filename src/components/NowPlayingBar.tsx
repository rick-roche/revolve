import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, Text, useColorScheme, View } from "react-native";
import { useSonosSession } from "../application/sonos-session-context";
import type { PlaybackCommand } from "../contracts/providers";
import { radius, resolveColorScheme, TAB_BAR_CLEARANCE, theme, typeScale } from "./theme";
import { SonosArtwork } from "./SonosArtwork";

let sequence = 0;

export default function NowPlayingBar() {
  const session = useSonosSession();
  const [error, setError] = useState("");
  const router = useRouter();
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  const state = session.playbackState;
  const target = session.targets.find(item => item.roomIds.includes(session.activeRoom?.uuid ?? ""));
  const command = (type: "play" | "pause" | "next") => {
    if (!target) return;
    setError("");
    const next: PlaybackCommand = { type, commandId: `now-playing-${++sequence}`, targetId: target.id, expectedCoordinatorId: target.coordinatorId };
    void session.executeCommand(next).catch(cause => setError(cause instanceof Error ? cause.message : "Sonos command failed."));
  };
  const connected = session.status === "connected";
  const duration = state?.durationSeconds;
  const progress = duration && duration > 0 ? Math.max(0, Math.min(100, (state.positionSeconds ?? 0) / duration * 100)) : 0;
  return <View style={{ position: "relative", marginHorizontal: 12, marginBottom: TAB_BAR_CLEARANCE, minHeight: 62, flexDirection: "row", alignItems: "center", backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.hairline, borderRadius: radius.miniPlayer, paddingHorizontal: 8, gap: 4, overflow: "hidden" }}>
    {connected ? <>
      <Pressable accessibilityRole="button" accessibilityLabel="Open player" onPress={() => router.push("/player")} style={{ flex: 1, flexDirection: "row", alignItems: "center", minHeight: 52, gap: 8 }}>
        <SonosArtwork path={state?.artworkUri ?? null} label={state?.title ?? session.activeRoom?.name ?? "Sonos"} seed={`${state?.title ?? ""}:${session.activeRoom?.name ?? ""}`} size={44} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: colors.textPrimary, fontSize: typeScale.railTitle.size, fontWeight: "600" }}>{state?.title ?? "Nothing playing"}</Text>
          {error ? <Text accessibilityRole="alert" numberOfLines={2} style={{ color: colors.error, fontSize: typeScale.caption.size }}>{error}</Text> : <Text numberOfLines={1} style={{ color: colors.textSecondary, fontSize: typeScale.caption.size }}>{state?.artist ? `${state.artist} · ` : ""}{session.activeRoom?.name ?? "Sonos"}{state?.source === "external" ? " · External source" : ""}</Text>}
        </View>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={state && (state.status === "playing" || state.status === "transitioning") ? "Pause" : "Play"} onPress={() => command(state && (state.status === "playing" || state.status === "transitioning") ? "pause" : "play")} style={{ minWidth: 44, minHeight: 44, justifyContent: "center", alignItems: "center" }}><Text style={{ color: colors.textPrimary }}>{state && (state.status === "playing" || state.status === "transitioning") ? "Ⅱ" : "▶"}</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Next" onPress={() => command("next")} style={{ minWidth: 44, minHeight: 44, justifyContent: "center", alignItems: "center" }}><Text style={{ color: colors.textPrimary }}>››</Text></Pressable>
      {progress > 0 && <View pointerEvents="none" style={{ position: "absolute", left: 0, bottom: 0, height: 2, width: `${progress}%`, backgroundColor: colors.accent }} />}
    </> : <>
      <Text accessibilityRole={error || session.error ? "alert" : undefined} style={{ flex: 1, color: colors.textSecondary }}>{error || session.error || (session.status === "connecting" ? "Connecting to Sonos…" : "Sonos · Not connected")}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Connect" onPress={() => { setError(""); void session.connect().catch(cause => setError(cause instanceof Error ? cause.message : "Connection failed.")); }} style={{ minWidth: 64, minHeight: 44, justifyContent: "center", alignItems: "center" }}><Text style={{ color: colors.accent }}>Connect</Text></Pressable>
    </>}
  </View>;
}
