import { useRouter } from "expo-router";
import { useState } from "react";
import { Modal, Pressable, ScrollView, Text, TextInput, useColorScheme, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSonosSession } from "../../src/application/sonos-session-context";
import { HomeRails } from "../../src/components/home-rails";
import NowPlayingBar from "../../src/components/NowPlayingBar";
import { ActionButton, ChevronIcon, SettingsIcon, SpeakerDot } from "../../src/components/ui";
import { contentMargin, radius, resolveColorScheme, TAB_BAR_CLEARANCE, theme, typeScale } from "../../src/components/theme";

export default function HomeScreen() {
  const router = useRouter();
  const session = useSonosSession();
  const { width } = useWindowDimensions();
  const palette = theme[resolveColorScheme("system", useColorScheme())];
  const [manualOpen, setManualOpen] = useState(false);
  const [manualIp, setManualIp] = useState("");
  const [surpriseOpen, setSurpriseOpen] = useState(false);
  const connect = (host?: string) => { void session.connect(host).catch(() => undefined); };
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
          <Pressable accessibilityRole="button" accessibilityLabel={session.status === "connected" ? "Select room" : session.status === "connecting" ? "Connecting to Sonos" : "Connect Sonos"} onPress={() => session.status === "connected" ? router.push("/player") : session.status === "disconnected" || session.status === "error" ? connect() : undefined}
            style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, justifyContent: "center", borderWidth: 1, borderColor: palette.hairline, backgroundColor: palette.surface, borderRadius: radius.pill, paddingHorizontal: 12 }}>
            <SpeakerDot color={session.status === "connected" ? palette.accent : palette.textTertiary} />
            <Text numberOfLines={1} style={{ color: palette.textPrimary }}>{session.status === "connected" ? session.activeRoom?.name ?? "Choose room" : session.status === "connecting" ? "Connecting…" : "Connect Sonos"}</Text>
            <ChevronIcon color={palette.textSecondary} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={() => router.push("/settings")} style={{ minWidth: 44, minHeight: 44, justifyContent: "center", alignItems: "center" }}>
            <SettingsIcon color={palette.textPrimary} />
          </Pressable>
        </View>
      </View>
      {(session.error || manualOpen) && <View style={{ gap: 8, padding: 12, borderRadius: radius.control, backgroundColor: palette.raised }}>
        {session.error && <Text accessibilityRole="alert" style={{ color: palette.error }}>{session.error}</Text>}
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
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <ActionButton shape="pill" variant="primary" onPress={showSurpriseChoices}>Surprise me</ActionButton>
        <ActionButton variant="inline" accessibilityLabel="Edit Home" onPress={() => router.push("/home-editor")}>Edit</ActionButton>
      </View>
      <HomeRails allowDemo={__DEV__} />
    </ScrollView>
    <NowPlayingBar />
    <Modal transparent visible={surpriseOpen} animationType="slide" onRequestClose={() => setSurpriseOpen(false)}>
      <Pressable onPress={() => setSurpriseOpen(false)} style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "#0008" }}>
        <Pressable onPress={() => undefined} style={{ backgroundColor: palette.surface, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, padding: 24, gap: 8 }}>
          <Text accessibilityRole="header" style={{ color: palette.textPrimary, fontSize: 20, fontWeight: "600", marginBottom: 4 }}>Surprise me</Text>
          {([
            ["Shuffle random album", "/section"],
            ["Open Mixes", "/(tabs)/mixes"],
            ["Browse Library", "/(tabs)/library"],
          ] as const).map(([label, path]) => <Pressable key={label} accessibilityRole="button" onPress={() => chooseSurprise(path)} style={{ minHeight: 48, justifyContent: "center" }}><Text style={{ color: palette.textPrimary, fontSize: 16 }}>{label}</Text></Pressable>)}
          <Pressable accessibilityRole="button" onPress={() => setSurpriseOpen(false)} style={{ minHeight: 48, justifyContent: "center" }}><Text style={{ color: palette.textSecondary, fontSize: 16 }}>Cancel</Text></Pressable>
        </Pressable>
      </Pressable>
    </Modal>
    </SafeAreaView>;
}
