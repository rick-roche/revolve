import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, useColorScheme, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSonosSession } from "../../src/application/sonos-session-context";
import { HomeRails } from "../../src/components/home-rails";
import NowPlayingBar from "../../src/components/NowPlayingBar";
import { theme } from "../../src/components/theme";

export default function HomeScreen() {
  const router = useRouter();
  const session = useSonosSession();
  const palette = theme[useColorScheme() === "dark" ? "dark" : "light"];
  const [manualOpen, setManualOpen] = useState(false);
  const [manualIp, setManualIp] = useState("");
  const button = (label: string, action: () => void, primary = false) => (
    <Pressable accessibilityRole="button" onPress={action} style={{ minHeight: 48, justifyContent: "center", padding: 12, borderRadius: 10, backgroundColor: primary ? palette.accent : palette.elevated }}>
      <Text style={{ color: primary ? palette.onAccent : palette.textPrimary, fontSize: 16, fontWeight: "600", textAlign: "center" }}>{label}</Text>
    </Pressable>
  );
  return <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas }}>
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text accessibilityRole="header" style={{ color: palette.textPrimary, fontSize: 30, fontWeight: "700" }}>revolve.</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Edit Home" onPress={() => router.push("/home-editor")}><Text style={{ color: palette.textPrimary }}>Edit</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={() => router.push("/settings")}><Text style={{ color: palette.textPrimary }}>Settings</Text></Pressable>
        </View>
      </View>
      {session.status === "connecting" ? <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}><ActivityIndicator /><Text style={{ color: palette.textPrimary }}>Connecting to Sonos…</Text></View>
        : session.status === "connected" && session.activeRoom ? <View style={{ gap: 8 }}>
          <Text style={{ color: palette.textPrimary, fontWeight: "700" }}>Sonos · {session.activeRoom.name}</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>{button("Player & Rooms", () => router.push("/player"))}{button("Refresh", () => { void session.refresh(); })}{button("Disconnect", session.disconnect)}</View>
        </View> : <View style={{ gap: 8 }}>
          {session.error && <Text accessibilityRole="alert" style={{ color: palette.textPrimary }}>{session.error}</Text>}
          {button("Connect to Sonos", () => { void session.connect().catch(() => undefined); }, true)}
          <Pressable accessibilityRole="button" onPress={() => setManualOpen(value => !value)}><Text style={{ color: palette.textPrimary }}>Enter speaker IP manually</Text></Pressable>
          {manualOpen && <View style={{ gap: 8 }}><TextInput accessibilityLabel="Speaker IP address" value={manualIp} onChangeText={setManualIp} autoCapitalize="none" keyboardType="decimal-pad" style={{ color: palette.textPrimary, padding: 12, borderWidth: 1, borderColor: palette.border, borderRadius: 8 }} />{button("Connect using IP", () => { void session.connect(manualIp).catch(() => undefined); }, true)}</View>}
        </View>}
      <HomeRails allowDemo={__DEV__} />
    </ScrollView>
    <NowPlayingBar />
  </SafeAreaView>;
}
