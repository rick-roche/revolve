import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, useColorScheme, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useOptionalSonosActions, useOptionalSonosSelector } from "../../src/application/sonos-session-context";
import type { SonosSessionSnapshot } from "../../src/application/sonos-session-coordinator";
import { HomeRails } from "../../src/components/home-rails";
import NowPlayingBar from "../../src/components/NowPlayingBar";
import { ActionButton, BottomSheet, ChevronIcon, DiceIcon, HistoryIcon, IconButton, ListIcon, SettingsIcon, SheetMenuRow, ShuffleIcon, SlidersIcon, SpeakerDot } from "../../src/components/ui";
import { contentMargin, radius, resolveColorScheme, TAB_BAR_CLEARANCE, theme, typeScale } from "../../src/components/theme";

const selectStatus = (snapshot: SonosSessionSnapshot) => snapshot.status;
const selectError = (snapshot: SonosSessionSnapshot) => snapshot.error;
const selectTopology = (snapshot: SonosSessionSnapshot) => snapshot.topology;
const selectActiveRoom = (snapshot: SonosSessionSnapshot) => snapshot.activeRoom;

export default function HomeScreen() {
  const router = useRouter();
  const status = useOptionalSonosSelector(selectStatus, "disconnected");
  const error = useOptionalSonosSelector(selectError, null);
  const topology = useOptionalSonosSelector(selectTopology, null);
  const activeRoom = useOptionalSonosSelector(selectActiveRoom, null);
  const actions = useOptionalSonosActions();
  const { width } = useWindowDimensions();
  const palette = theme[resolveColorScheme("system", useColorScheme())];
  const [manualOpen, setManualOpen] = useState(false);
  const [manualIp, setManualIp] = useState("");
  const [surpriseOpen, setSurpriseOpen] = useState(false);
  const [roomPickerOpen, setRoomPickerOpen] = useState(false);
  const connect = (host?: string) => { void actions?.connect(host).catch(() => undefined); };
  const showSurpriseChoices = () => setSurpriseOpen(true);
  const chooseSurprise = (path: "/section" | "/(tabs)/mixes" | "/(tabs)/library") => {
    setSurpriseOpen(false);
    if (path === "/section") router.push({ pathname: path, params: { railId: "random-albums" } });
    else router.push(path);
  };
  return <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas }}>
    <ScrollView contentContainerStyle={{ paddingHorizontal: contentMargin(width), paddingTop: 12, gap: 28, paddingBottom: TAB_BAR_CLEARANCE + 84 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Text accessibilityRole="header" style={{ color: palette.textPrimary, fontSize: typeScale.brand.size, lineHeight: typeScale.brand.line, fontWeight: "700", letterSpacing: -0.8 }}>revolve.</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <Pressable accessibilityRole="button" accessibilityLabel={status === "connected" ? "Select room" : status === "connecting" ? "Connecting to Sonos" : "Connect Sonos"} onPress={() => status === "connected" ? setRoomPickerOpen(true) : status === "disconnected" || status === "error" ? connect() : undefined}
            style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, justifyContent: "center", borderWidth: 1, borderColor: palette.hairline, backgroundColor: palette.surface, borderRadius: radius.pill, paddingHorizontal: 12 }}>
            <SpeakerDot color={status === "connected" ? palette.accent : palette.textTertiary} />
            <Text numberOfLines={1} style={{ color: palette.textPrimary }}>{status === "connected" ? activeRoom?.name ?? "Choose room" : status === "connecting" ? "Connecting…" : "Connect Sonos"}</Text>
            <ChevronIcon color={palette.textSecondary} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={() => router.push("/settings")} style={{ minWidth: 44, minHeight: 44, justifyContent: "center", alignItems: "center" }}>
            <SettingsIcon color={palette.textPrimary} />
          </Pressable>
        </View>
      </View>
      {(error || manualOpen) && <View style={{ gap: 8, padding: 12, borderRadius: radius.control, backgroundColor: palette.raised }}>
        {error && <Text accessibilityRole="alert" style={{ color: palette.error }}>{error}</Text>}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <ActionButton onPress={() => connect()}>Retry</ActionButton>
          <Pressable accessibilityRole="button" accessibilityLabel="Manual IP connection" onPress={() => setManualOpen(value => !value)} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 8 }}>
            <Text style={{ color: palette.textPrimary }}>{manualOpen ? "Hide manual IP" : "Manual IP"}</Text>
          </Pressable>
        </View>
        {manualOpen && <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <TextInput accessibilityLabel="Speaker IP address" value={manualIp} onChangeText={setManualIp} autoCapitalize="none" keyboardType="decimal-pad" style={{ flex: 1, minHeight: 44, color: palette.textPrimary, paddingHorizontal: 10, borderWidth: 1, borderColor: palette.hairline, borderRadius: radius.control }} />
          <ActionButton onPress={() => connect(manualIp)} variant="primary">Connect</ActionButton>
        </View>}
      </View>}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Surprise me" accessibilityHint="Choose what to shuffle or browse" onPress={showSurpriseChoices}
          style={({ pressed }) => ({ flex: 1, minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: 16, borderRadius: radius.control, backgroundColor: palette.accent, opacity: pressed ? 0.8 : 1 })}>
          <DiceIcon color={palette.onAccent} size={18} />
          <Text style={{ color: palette.onAccent, fontSize: 16, fontWeight: "600", letterSpacing: -0.1 }}>Surprise me</Text>
        </Pressable>
        <IconButton variant="outlined" accessibilityLabel="Edit Home" onPress={() => router.push("/home-editor")}>
          <SlidersIcon color={palette.textPrimary} size={18} />
        </IconButton>
      </View>
      <HomeRails allowDemo={__DEV__} />
    </ScrollView>
    <NowPlayingBar />
    <BottomSheet visible={surpriseOpen} title="Surprise me" onRequestClose={() => setSurpriseOpen(false)}>
      <SheetMenuRow label="Shuffle random album" subtitle="Browse a fresh roll of albums" leading={<DiceIcon color={palette.textPrimary} size={18} />} onPress={() => chooseSurprise("/section")} />
      <SheetMenuRow label="Rediscover albums" subtitle="Return to music you haven’t played lately" leading={<HistoryIcon color={palette.textPrimary} size={18} />} onPress={() => { setSurpriseOpen(false); router.push({ pathname: "/section", params: { railId: "rediscover" } }); }} />
      <SheetMenuRow label="Open Mixes" subtitle="Built-in shuffles and smart playlists" leading={<ShuffleIcon color={palette.textPrimary} size={18} />} onPress={() => chooseSurprise("/(tabs)/mixes")} />
      <SheetMenuRow label="Browse Library" subtitle="Albums, artists, genres, and tracks" leading={<ListIcon color={palette.textPrimary} size={18} />} onPress={() => chooseSurprise("/(tabs)/library")} />
    </BottomSheet>
    <BottomSheet visible={roomPickerOpen} title="Choose a Sonos room" onRequestClose={() => setRoomPickerOpen(false)}>
      {status === "connecting" && <ActivityIndicator accessibilityLabel="Finding Sonos rooms" color={palette.accent} />}
      {error && <Text accessibilityRole="alert" style={{ color: palette.error }}>{error}</Text>}
      {(topology?.visibleRooms ?? []).map(room => (
        <SheetMenuRow key={room.uuid} label={room.name} selected={room.uuid === activeRoom?.uuid}
          onPress={() => { void actions?.selectRoom(room.uuid).catch(() => undefined); setRoomPickerOpen(false); }} />
      ))}
      {status !== "connecting" && !error && (topology?.visibleRooms ?? []).length === 0 && <Text style={{ color: palette.textSecondary }}>No rooms found. Check Wi-Fi and Local Network access.</Text>}
      <ActionButton disabled={status === "connecting"} onPress={() => connect()}>Find rooms again</ActionButton>
    </BottomSheet>
    </SafeAreaView>;
}
