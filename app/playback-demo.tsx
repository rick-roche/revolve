import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { playAlbumNow } from "../src/application/album-play";
import { createNowPlayingModel, performNowPlayingAction } from "../src/application/now-playing";
import { readPlaybackStatus, type PlaybackStatus } from "../src/application/playback-status";
import type { Target } from "../src/contracts/providers";
import { SimulatorProvider } from "../src/providers/simulator/simulator-provider";

type PlayOutcome = Awaited<ReturnType<typeof playAlbumNow>>;

export default function PlaybackDemoScreen() {
  const router = useRouter();
  const [provider] = useState(() => new SimulatorProvider({ random: { next: () => 0.37 }, count: 40 }));
  const [foreground, setForeground] = useState(() => AppState.currentState === "active" || AppState.currentState === null);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [targets, setTargets] = useState<Target[]>([]);
  const [status, setStatus] = useState<PlaybackStatus | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [command, setCommand] = useState<PlayOutcome | { status: "pending"; message: string } | null>(null);
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [nowPlayingMessage, setNowPlayingMessage] = useState<string | null>(null);
  const commandController = useRef<AbortController | null>(null);
  const [demoAlbum] = useState(() => {
    const album = provider.catalogue.albums[0];
    if (!album) throw new Error("Playback demo requires a synthetic album.");
    return {
      id: album.sourceKey, title: album.title, complete: true, orderVerified: true,
      tracks: provider.catalogue.tracks.filter(track => track.albumKey === album.sourceKey).map(track => ({
        trackId: track.sourceKey, disc: track.discNumber, position: track.trackNumber, title: track.title,
      })),
    };
  });

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      setStatus(null);
      if (state === "active") setRefreshVersion((previous) => previous + 1);
      else commandController.current?.abort();
      setForeground(state === "active");
    });
    return () => {
      subscription.remove();
      commandController.current?.abort();
    };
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
  const pending = command?.status === "pending";
  const canPlay = confirmed !== null && confirmed.target.coordinatorId === roomId &&
    confirmed.target.roomIds.length === 1 && !pending && command?.status !== "unknown";
  const refresh = () => {
    setStatus(null);
    setRefreshVersion(previous => previous + 1);
  };
  const play = async (startTrackId?: string) => {
    if (!confirmed || !canPlay || commandController.current) return;
    const controller = new AbortController();
    commandController.current = controller;
    setCommand({ status: "pending", message: `Starting playback in ${confirmed.target.name}…` });
    try {
      const availability = await provider.resolvePlayable(demoAlbum.tracks.map(track => track.trackId))
        .catch(() => undefined);
      if (!availability?.ok) {
        setCommand({ status: "failed", message: "Could not check album availability." });
      } else if (controller.signal.aborted || AppState.currentState !== "active") {
        setCommand({ status: "failed", message: "Playback was cancelled when the app left the foreground." });
      } else {
        const outcome = await playAlbumNow({
          provider, album: demoAlbum, availability: availability.value, observed: confirmed,
          targetId: confirmed.target.id, ...(startTrackId === undefined ? {} : { startTrackId }),
          commandId: randomUUID(), signal: controller.signal,
        });
        setCommand(outcome);
      }
    } catch {
      setCommand({ status: "unknown", message: "Could not confirm playback. Refresh playback before acting again." });
    } finally {
      commandController.current = null;
      refresh();
    }
  };
  const message = status?.kind === "room-missing" ? "Selected room is missing. Choose another room."
    : status?.kind === "unavailable" ? "Playback state is unavailable. Try refreshing."
    : status?.kind === "choose-room" ? (targets.length ? "Select a room to see its playback state." : "No rooms are available.")
    : "Checking playback state…";
  const nowPlayingModel = createNowPlayingModel(confirmed, roomId);
  const act = async (action: "play" | "pause" | "next" | "previous" | "seekForward" | "volumeUp" | "volumeDown") => {
    if (!roomId || commandController.current || command?.status === "unknown" ||
        nowPlayingModel.kind !== "available" || !nowPlayingModel.controls[action].enabled) return;
    const controller = new AbortController();
    commandController.current = controller;
    setCommand({ status: "pending", message: "Sending simulator control…" });
    try {
      const result = await performNowPlayingAction(provider, roomId, action, randomUUID, controller.signal);
      setNowPlayingMessage(result.kind === "confirmed" ? `${result.state.status} confirmed.` : result.message);
      setCommand(result.kind === "unknown" ? { status: "unknown", message: result.message } : null);
    } catch {
      const message = "Could not confirm the command outcome. Refresh before acting again.";
      setNowPlayingMessage(message);
      setCommand({ status: "unknown", message });
    } finally {
      commandController.current = null;
      refresh();
    }
  };
  const nowControls = nowPlayingModel?.kind === "available" ? nowPlayingModel.controls : null;
  const nowButton = (label: string, action: "play" | "pause" | "next" | "previous" | "seekForward" | "volumeUp" | "volumeDown", accessibleLabel = label) => {
    const control = nowControls?.[action];
    return <Pressable key={action} accessibilityRole="button" accessibilityLabel={accessibleLabel}
      accessibilityState={{ disabled: !control?.enabled || pending || command?.status === "unknown" }} disabled={!control?.enabled || pending || command?.status === "unknown"}
      style={[styles.button, (!control?.enabled || pending || command?.status === "unknown") && styles.disabled]} onPress={() => void act(action)}>
      <Text style={styles.label}>{label}</Text>
      {!control?.enabled && <Text style={styles.copy}>{control?.reason ?? "Playback confirmation required."}</Text>}
    </Pressable>;
  };

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        {nowPlayingOpen ? (
          <>
            <Pressable accessibilityRole="button" style={styles.button} onPress={() => {
              commandController.current?.abort();
              setNowPlayingOpen(false);
            }}><Text style={styles.label}>Back to playback demo</Text></Pressable>
            <Text accessibilityRole="header" style={styles.heading}>Now Playing</Text>
            <Text style={styles.copy}>Simulator · No speaker connected</Text>
            <Text style={styles.label}>Target: {nowPlayingModel?.kind === "available" ? nowPlayingModel.target.name : roomName ?? "Unknown"}</Text>
            <Text style={styles.copy}>Track: {(nowPlayingModel.kind === "available" && nowPlayingModel.trackTitle) || "Unknown"}</Text>
            <Text style={styles.copy}>State: {nowPlayingModel?.kind === "available" ? nowPlayingModel.state.status : "Unknown"}</Text>
            <Text style={styles.copy}>Queue: {confirmed?.queue.items.length ?? "Unknown"} tracks</Text>
            <Text style={styles.copy}>Seek: {confirmed?.state.positionSeconds ?? "Unknown"} / {confirmed?.state.durationSeconds ?? "Unknown"} seconds</Text>
            <Text style={styles.copy}>Volume: {confirmed?.state.volume ?? "Unknown"}%</Text>
            <Pressable accessibilityRole="button" disabled={pending} style={styles.button} onPress={() => {
              setCommand(null);
              setNowPlayingMessage(null);
              refresh();
            }}>
              <Text style={styles.label}>Refresh playback</Text>
            </Pressable>
            {nowPlayingMessage && <Text accessibilityLiveRegion="polite" style={styles.copy}>{nowPlayingMessage}</Text>}
            {nowButton("Play", "play")}
            {nowButton("Pause", "pause")}
            {nowButton("Next track", "next")}
            {nowButton("Previous track", "previous")}
            {nowButton("Seek forward 10 seconds", "seekForward", "Seek forward")}
            {nowButton("Volume up", "volumeUp")}
            {nowButton("Volume down", "volumeDown")}
            {nowPlayingModel?.kind === "unknown" && <Text style={styles.copy}>{nowPlayingModel.message}</Text>}
          </>
        ) : <>
        <Pressable accessibilityRole="button" disabled={pending} style={styles.button} onPress={() => {
          if (commandController.current) return;
          if (router.canGoBack()) router.back();
          else router.replace("/");
        }}>
          <Text style={styles.label}>Home</Text>
        </Pressable>
        <Text accessibilityRole="header" style={styles.heading}>Playback demo</Text>
        <Text style={styles.copy}>Simulator · No speaker connected</Text>
        <Text accessibilityRole="header" style={styles.label}>Rooms</Text>
        {targets.map(({ id, name }) => (
          <Pressable key={id} accessibilityRole="radio" disabled={pending}
            accessibilityState={{ checked: id === roomId, disabled: pending }}
            style={[styles.button, id === roomId && styles.selected]} onPress={() => {
              if (id === roomId || commandController.current) return;
              setCommand(null);
              setStatus(null);
              setRoomId(id);
            }}>
            <Text style={styles.label}>{name}</Text>
          </Pressable>
        ))}
        <Pressable accessibilityRole="button" disabled={pending} style={styles.button} onPress={() => {
          if (commandController.current) return;
          setCommand(null);
          refresh();
        }}>
          <Text style={styles.label}>Refresh playback</Text>
        </Pressable>
        <Text accessibilityRole="header" style={styles.label}>{demoAlbum.title}</Text>
        <Text style={styles.copy}>{roomName ? `Replace the simulator queue in ${roomName}.` : "Select a room to play this demo album."}</Text>
        <Pressable accessibilityRole="button" disabled={!canPlay} accessibilityState={{ disabled: !canPlay }}
          style={[styles.button, !canPlay && styles.disabled]} onPress={() => void play()}>
          <Text style={styles.label}>Play album</Text>
        </Pressable>
        <Text accessibilityRole="header" style={styles.label}>Play from here</Text>
        {demoAlbum.tracks.map(track => (
          <Pressable key={track.trackId} accessibilityRole="button" disabled={!canPlay} accessibilityState={{ disabled: !canPlay }}
            accessibilityLabel={`Play from disc ${track.disc}, track ${track.position}: ${track.title}`}
            style={[styles.button, !canPlay && styles.disabled]} onPress={() => void play(track.trackId)}>
            <Text style={styles.label}>Disc {track.disc}, track {track.position} · {track.title}</Text>
          </Pressable>
        ))}
        </>}
      </ScrollView>
      <View accessibilityLiveRegion="polite" style={styles.player}>
        <Pressable accessibilityRole="button" accessibilityLabel="Open Now Playing" disabled={!roomId} accessibilityState={{ disabled: !roomId }} style={[styles.button, !roomId && styles.disabled]} onPress={() => setNowPlayingOpen(true)}>
          <Text style={styles.label}>Open Now Playing</Text>
        </Pressable>
        <Text style={styles.label}>{roomName ?? "Playback"}</Text>
        {command && <Text style={styles.copy}>{command.message}</Text>}
        {confirmed && !pending ? (
          <>
            <Text style={styles.copy}>{confirmed.state.title ?? "No track reported"} · {confirmed.state.status}</Text>
            <Text style={styles.copy}>Queue: {confirmed.queue.items.length} tracks</Text>
          </>
        ) : !pending && <Text style={styles.copy}>{message}</Text>}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#f8f8fb" },
  content: { padding: 22, gap: 12 },
  button: { minHeight: 48, justifyContent: "center", backgroundColor: "#eef0f5", borderRadius: 10, paddingHorizontal: 16 },
  selected: { backgroundColor: "#dce3f2" },
  disabled: { opacity: 0.55 },
  heading: { color: "#202b45", fontSize: 28, fontWeight: "800" },
  label: { color: "#202b45", fontSize: 16, fontWeight: "600" },
  copy: { color: "#515a6d", fontSize: 16 },
  player: { paddingHorizontal: 22, paddingVertical: 12, gap: 4, backgroundColor: "#eef0f5" },
});
