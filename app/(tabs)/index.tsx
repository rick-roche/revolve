import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, Text, TextInput, useColorScheme, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSonosSession } from "../../src/application/sonos-session-context";
import { HomeRails } from "../../src/components/home-rails";
import NowPlayingBar from "../../src/components/NowPlayingBar";
import { ActionButton } from "../../src/components/ui";
import { contentMargin, radius, resolveColorScheme, TAB_BAR_CLEARANCE, theme, typeScale } from "../../src/components/theme";

export default function HomeScreen() {
  const router = useRouter();
  const session = useSonosSession();
  const { width } = useWindowDimensions();
  const palette = theme[resolveColorScheme("system", useColorScheme())];
  const [manualOpen, setManualOpen] = useState(false);
  const [manualIp, setManualIp] = useState("");
  const connect = (host?: string) => { void session.connect(host).catch(() => undefined); };
  const showSurpriseChoices = () => Alert.alert("Surprise me", "Choose how you’d like to explore.", [
    { text: "Shuffle random album", onPress: () => router.push({ pathname: "/section", params: { railId: "random-albums" } }) },
    { text: "Open Mixes", onPress: () => router.push("/(tabs)/mixes") },
    { text: "Browse Library", onPress: () => router.push("/(tabs)/library") },
    { text: "Cancel", style: "cancel" },
  ]);
  return <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas }}>
    <ScrollView contentContainerStyle={{ paddingHorizontal: contentMargin(width), paddingTop: 12, gap: 24, paddingBottom: TAB_BAR_CLEARANCE + 84 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Text accessibilityRole="header" style={{ color: palette.textPrimary, fontSize: typeScale.brand.size, lineHeight: typeScale.brand.line, fontWeight: "700" }}>revolve.</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <Pressable accessibilityRole="button" accessibilityLabel={session.status === "connected" ? "Select room" : session.status === "connecting" ? "Connecting to Sonos" : "Connect Sonos"} onPress={() => session.status === "connected" ? router.push("/player") : session.status === "disconnected" || session.status === "error" ? connect() : undefined}
            style={{ minHeight: 44, justifyContent: "center", borderWidth: 1, borderColor: palette.hairline, borderRadius: radius.pill, paddingHorizontal: 12 }}>
            <Text numberOfLines={1} style={{ color: palette.textPrimary }}>{session.status === "connected" ? session.activeRoom?.name ?? "Choose room" : session.status === "connecting" ? "Connecting…" : "Connect Sonos"}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={() => router.push("/settings")} style={{ minWidth: 44, minHeight: 44, justifyContent: "center", alignItems: "center" }}>
            <Text style={{ color: palette.textPrimary }}>⚙</Text>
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
  </SafeAreaView>;
}
