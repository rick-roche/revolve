import { useRouter } from "expo-router";
import { Pressable, Text, useColorScheme, View } from "react-native";
import { useSonosSession } from "../application/sonos-session-context";
import type { PlaybackCommand } from "../contracts/providers";
import { resolveColorScheme, theme, typography } from "./theme";

let sequence = 0;

export default function NowPlayingBar() {
  const session = useSonosSession();
  const router = useRouter();
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  const state = session.playbackState;
  if (session.status !== "connected") return null;
  const target = session.targets.find(item => item.roomIds.includes(session.activeRoom?.uuid ?? ""));
  const command = (type: "play" | "pause") => {
    if (!target) return;
    const next: PlaybackCommand = { type, commandId: `now-playing-${++sequence}`, targetId: target.id, expectedCoordinatorId: target.coordinatorId };
    void session.executeCommand(next).catch(() => undefined);
  };
  return <View style={{ minHeight: 56, flexDirection: "row", alignItems: "center", backgroundColor: colors.surface, borderTopWidth: 1, borderColor: colors.border, paddingHorizontal: 12, gap: 10 }}>
    <Pressable accessibilityRole="button" accessibilityLabel="Open player" onPress={() => router.push("/player")} style={{ flex: 1, minHeight: 44, justifyContent: "center" }}>
      <Text numberOfLines={1} style={{ color: colors.textPrimary, fontSize: typography.secondary, fontWeight: "700" }}>{session.activeRoom?.name ?? "Sonos"} · {state?.title ?? "Nothing playing"}</Text>
      {state?.source === "external" && <Text style={{ color: colors.textSecondary, fontSize: typography.caption }}>External source</Text>}
    </Pressable>
    {state && (state.status === "playing" || state.status === "transitioning") ?
      <Pressable accessibilityRole="button" accessibilityLabel="Pause" onPress={() => command("pause")} style={{ minWidth: 44, minHeight: 44, justifyContent: "center", alignItems: "center" }}><Text style={{ color: colors.textPrimary }}>Ⅱ</Text></Pressable> :
      <Pressable accessibilityRole="button" accessibilityLabel="Play" onPress={() => command("play")} style={{ minWidth: 44, minHeight: 44, justifyContent: "center", alignItems: "center" }}><Text style={{ color: colors.textPrimary }}>▶</Text></Pressable>}
  </View>;
}
