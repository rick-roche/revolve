import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { runM0LanProbe, type SonosProbeData } from "../src/application/m0-lan-probe";

export default function HomeScreen() {
  const [ipAddress, setIpAddress] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SonosProbeData | null>(null);

  const runProbe = async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const response = await runM0LanProbe(ipAddress.trim());
      if (response.success) setResult(response.data);
      else setError(response.error);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Probe failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, justifyContent: "center", padding: 24 }}>
      <View style={{ gap: 16 }}>
        <Text style={{ fontSize: 32, fontWeight: "700" }}>revolve.</Text>
        <Text nativeID="speaker-ip-label">Speaker IPv4 address</Text>
        <TextInput
          accessibilityLabel="Speaker IPv4 address"
          placeholder="Speaker LAN IP (e.g. 192.168.1.x)"
          value={ipAddress}
          onChangeText={setIpAddress}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="decimal-pad"
          style={{ borderWidth: 1, borderColor: "#888", borderRadius: 8, padding: 12 }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: loading, busy: loading }}
          disabled={loading}
          onPress={runProbe}
          style={{ minHeight: 48, alignItems: "center", justifyContent: "center", backgroundColor: "#222", borderRadius: 8 }}
        >
          <Text style={{ color: "white" }}>
            {loading ? "Probing…" : "Run Read-Only Sonos Probe"}
          </Text>
        </Pressable>
        {loading && <Text accessibilityLiveRegion="polite">Checking speaker…</Text>}
        {error && <Text accessibilityRole="alert">{error}</Text>}
        {result && (
          <View accessibilityLiveRegion="polite" style={{ gap: 6 }}>
            <Text>Albums: {result.albumsTotal}</Text>
            <Text>Tracks: {result.tracksTotal}</Text>
            <Text>Queue: {result.queueTotal}</Text>
            <Text>Queue update ID: {result.queueUpdateId ?? "Unavailable"}</Text>
            <Text>Latency: {result.latencyMs} ms</Text>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}
