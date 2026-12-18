import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { readPlaybackStatus, type PlaybackStatus } from "../src/application/playback-status";
import type { Target } from "../src/contracts/providers";
import { SimulatorProvider } from "../src/providers/simulator/simulator-provider";

export default function PlaybackDemoScreen() {
  const router = useRouter();
  const [provider] = useState(() => new SimulatorProvider({ random: { next: () => 0.37 }, count: 40 }));
  const [foreground, setForeground] = useState(() => AppState.currentState === "active" || AppState.currentState === null);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [targets, setTargets] = useState<Target[]>([]);
  const [status, setStatus] = useState<PlaybackStatus | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      setStatus(null);
      if (state === "active") setRefreshVersion((previous) => previous + 1);
      setForeground(state === "active");
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!foreground) return;
    const observation = new AbortController();
    const { signal } = observation;
    let version = 0;
    const refresh = async () => {
      const request = ++version;
      const result = await readPlaybackStatus(provider, roomId)
        .catch((): PlaybackStatus => ({ kind: "unavailable", targets: [] }));
      if (signal.aborted || request !== version) return;
      if (result.kind !== "unavailable" || result.targets.length > 0) setTargets(result.targets);
      setStatus(result);
    };
    const observe = async () => {
      try {
        for await (const event of provider.observe(signal)) {
          if (event.type === "topology" || roomId !== null) await refresh();
        }
      } catch {
        if (!signal.aborted) {
          version++;
          setStatus({ kind: "unavailable", targets: [] });
        }
      }
    };
    void observe();
    void refresh();
    return () => observation.abort();
  }, [foreground, provider, refreshVersion, roomId]);

  const confirmed = foreground && status?.kind === "confirmed" && status.target.id === roomId ? status : null;
  const roomName = targets.find(({ id }) => id === roomId)?.name;
  const message = status?.kind === "room-missing" ? "Selected room is missing. Choose another room."
    : status?.kind === "unavailable" ? "Playback state is unavailable. Try refreshing."
    : status?.kind === "choose-room" ? (targets.length ? "Select a room to see its playback state." : "No rooms are available.")
    : "Checking playback state…";

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable accessibilityRole="button" style={styles.button} onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace("/");
        }}>
          <Text style={styles.label}>Home</Text>
        </Pressable>
        <Text accessibilityRole="header" style={styles.heading}>Playback demo</Text>
        <Text style={styles.copy}>Simulator · No speaker connected</Text>
        <Text accessibilityRole="header" style={styles.label}>Rooms</Text>
        {targets.map(({ id, name }) => (
          <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: id === roomId }}
            style={[styles.button, id === roomId && styles.selected]} onPress={() => {
              if (id === roomId) return;
              setStatus(null);
              setRoomId(id);
            }}>
            <Text style={styles.label}>{name}</Text>
          </Pressable>
        ))}
        <Pressable accessibilityRole="button" style={styles.button} onPress={() => {
          setStatus(null);
          setRefreshVersion((previous) => previous + 1);
        }}>
          <Text style={styles.label}>Refresh playback</Text>
        </Pressable>
      </ScrollView>
      <View accessibilityLiveRegion="polite" style={styles.player}>
        <Text style={styles.label}>{roomName ?? "Playback"}</Text>
        {confirmed ? (
          <>
            <Text style={styles.copy}>{confirmed.state.title ?? "No track reported"} · {confirmed.state.status}</Text>
            <Text style={styles.copy}>Queue: {confirmed.queue.items.length} tracks</Text>
          </>
        ) : <Text style={styles.copy}>{message}</Text>}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#f8f8fb" },
  content: { padding: 22, gap: 12 },
  button: { minHeight: 48, justifyContent: "center", backgroundColor: "#eef0f5", borderRadius: 10, paddingHorizontal: 16 },
  selected: { backgroundColor: "#dce3f2" },
  heading: { color: "#202b45", fontSize: 28, fontWeight: "800" },
  label: { color: "#202b45", fontSize: 16, fontWeight: "600" },
  copy: { color: "#515a6d", fontSize: 16 },
  player: { paddingHorizontal: 22, paddingVertical: 12, gap: 4, backgroundColor: "#eef0f5" },
});
