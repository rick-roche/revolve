import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Text, Pressable, View, useColorScheme } from "react-native";
import { fetch as expoFetch } from "expo/fetch";
import { SafeAreaView } from "react-native-safe-area-context";
import { openMobileLibrary } from "../../src/application/mobile-library";
import { useOptionalSonosActions, useOptionalSonosSelector } from "../../src/application/sonos-session-context";
import type { SonosSessionSnapshot } from "../../src/application/sonos-session-coordinator";
import { createAlbumSession } from "../../src/application/album-session";
import { prepareLibraryMixPlayback } from "../../src/application/library-playback";
import { MixBuilder } from "../../src/components/mix-builder";
import type { ShufflePlan } from "../../src/domain/shuffle";
import { createSeededRandom } from "../../src/domain/random";
import { SimulatorProvider } from "../../src/providers/simulator/simulator-provider";
import { isDemoModeBlocked, isDemoModeInput } from "../../src/routes/demo-mode";
import { spacing, theme } from "../../src/components/theme";
import NowPlayingBar from "../../src/components/NowPlayingBar";

type Library = ReturnType<typeof openMobileLibrary>;
export default function MixesScreen({ mode: suppliedMode }: { mode?: string }) {
  const params = useLocalSearchParams<{ mode?: string }>();
  const router = useRouter();
  const palette = theme[useColorScheme() === "dark" ? "dark" : "light"];
  if (isDemoModeBlocked(params.mode, suppliedMode)) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas }}>
        <View style={{ padding: 20 }}>
          <Text accessibilityRole="header" style={{ fontSize: 22, fontWeight: "700", color: palette.textPrimary }}>
            Demo mode is unavailable in this build
          </Text>
          <Pressable accessibilityRole="button" style={{ backgroundColor: palette.elevated }} onPress={() => router.replace("/(tabs)/mixes?mode=cached")}>
            <Text style={{ minHeight: 44, padding: 12, color: palette.textPrimary }}>Open cached mixes</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }
  const requestedMode = suppliedMode ?? (isDemoModeInput(params.mode) ? "demo" : "cached");
  return <MixesContent mode={requestedMode === "demo" ? "demo" : "cached"} palette={palette} />;
}

const selectSonosStatus = (snapshot: SonosSessionSnapshot) => snapshot.status;
const selectPlaybackStatus = (snapshot: SonosSessionSnapshot) => snapshot.playbackState?.status;
const selectPlaybackSource = (snapshot: SonosSessionSnapshot) => snapshot.playbackState?.source;

function MixesContent({ mode, palette }: { mode: "cached" | "demo"; palette: (typeof theme)["light" | "dark"] }) {
  const router = useRouter();
  const sonosStatus = useOptionalSonosSelector(selectSonosStatus, "disconnected");
  const playbackStatus = useOptionalSonosSelector(selectPlaybackStatus, undefined);
  const playbackSource = useOptionalSonosSelector(selectPlaybackSource, undefined);
  const sonosActions = useOptionalSonosActions();
  const [library, setLibrary] = useState<Library>();
  const [published, setPublished] = useState(false);
  const [playbackMessage, setPlaybackMessage] = useState<string>();
  const busy = useRef(false);
  const alive = useRef(true);
  const simulator = useMemo(() => __DEV__ && mode === "demo" ? new SimulatorProvider({ random: createSeededRandom(52), count: 500 }) : undefined, [mode]);
  useEffect(() => {
    alive.current = true;
    let current: Library | undefined;
    try {
      current = openMobileLibrary(mode === "demo" ? "demo" : "sonos");
      const opened = current;
      queueMicrotask(() => {
        if (!alive.current) return;
        setLibrary(opened);
        setPublished(opened.getRevision() !== null);
      });
    }
    catch { queueMicrotask(() => { if (alive.current) setPublished(false); }); }
    return () => { alive.current = false; current?.close(); };
  }, [mode]);
  const playMix = async (plan: ShufflePlan) => {
    if (!library || busy.current) return;
    busy.current = true;
    setPlaybackMessage("Preparing mix…");
    try {
      const connection = library.getSelectedSonosConnection();
      if (!connection.selectedHost) throw new Error("Choose a Sonos room first.");
      const session = createAlbumSession(connection.selectedHost, expoFetch);
      const prepared = await prepareLibraryMixPlayback(plan.tracks, library.getPlaybackSource, session);
      if (!alive.current) return;
      setPlaybackMessage(undefined);
      const requiresConfirmation = sonosStatus !== "connected"
        || (playbackStatus !== "stopped" && playbackSource !== "local");
      const startPlayback = () => {
        if (!alive.current) return;
        busy.current = true;
        setPlaybackMessage("Starting mix…");
        void prepared.play().then(async () => {
          if (sonosStatus === "connected") await sonosActions?.refresh();
          if (alive.current) setPlaybackMessage("Sonos confirmed playback.");
        }).catch(error => {
          if (alive.current) setPlaybackMessage(error instanceof Error ? error.message : "Could not start mix playback.");
        }).finally(() => { busy.current = false; });
      };
      if (!requiresConfirmation) {
        busy.current = false;
        startPlayback();
        return;
      }
      busy.current = false;
      Alert.alert("Play this mix?", `This stops playback in ${prepared.rooms.join(", ")}, replaces its queue with ${plan.tracks.length} tracks, and turns off shuffle and repeat.`, [
        { text: "Cancel", style: "cancel" },
        { text: "Play", style: "destructive", onPress: startPlayback },
      ]);
    } catch (error) {
      if (alive.current) setPlaybackMessage(error instanceof Error ? error.message : "Could not prepare mix playback.");
    } finally {
      busy.current = false;
    }
  };
  return <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas }}>
    <View style={{ paddingHorizontal: spacing.xl, paddingTop: spacing.sm }}>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: false }} onPress={() => router.canGoBack() ? router.back() : router.replace("/")}>
        <Text style={{ minHeight: 44, paddingVertical: 12, color: palette.textSecondary }}>Home</Text>
      </Pressable>
    </View>
    {playbackMessage && <Text accessibilityLiveRegion="polite" style={{ paddingHorizontal: spacing.xl, color: palette.textSecondary }}>{playbackMessage}</Text>}
    {library && published ? <MixBuilder library={library} {...(simulator ? { simulator } : {})} {...(mode === "cached" ? { onPlayMix: (plan: ShufflePlan) => { void playMix(plan); } } : {})} /> : <View style={{ padding: 20, paddingBottom: 32, gap: 8 }}>
      <Text accessibilityRole="header" accessibilityLabel="Mixes & playlists" style={{ fontSize: 30, lineHeight: 36, fontWeight: "700", letterSpacing: -0.6, color: palette.textPrimary }}>Mixes</Text>
      <Text style={{ color: palette.textSecondary }}>No catalogue has been published on this device yet. Import a local library before building mixes.</Text>
    </View>}
    <NowPlayingBar />
  </SafeAreaView>;
}
