import { useState } from "react";
import {
  InputAccessoryView,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { runM0LanProbe, type SonosProbeData } from "../src/application/m0-lan-probe";
import {
  getSonosTransportState,
  sendSonosTransportCommand,
  type SonosTransportState,
} from "../src/providers/sonos/upnp-transport";

const speakerIpInputAccessoryId = "speaker-ip-input-accessory";

export default function HomeScreen() {
  const [ipAddress, setIpAddress] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SonosProbeData | null>(null);
  const [transportState, setTransportState] = useState<SonosTransportState | null>(null);
  const [transportMessage, setTransportMessage] = useState<string | null>(null);

  const runProbe = async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    setTransportMessage(null);
    setTransportState(null);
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

  const refreshTransportState = async () => {
    setLoading(true);
    setTransportMessage(null);
    try {
      const response = await getSonosTransportState(ipAddress.trim());
      if (response.success) setTransportState(response.data);
      else setTransportMessage(response.error);
    } catch (caught) {
      setTransportMessage(caught instanceof Error ? caught.message : "Transport state check failed.");
    } finally {
      setLoading(false);
    }
  };

  const sendTransportCommand = async (command: "Play" | "Stop") => {
    setLoading(true);
    setTransportMessage(null);
    try {
      const response = await sendSonosTransportCommand(ipAddress.trim(), command);
      if (!response.success) {
        setTransportMessage(response.error);
        return;
      }
      const stateResponse = await getSonosTransportState(ipAddress.trim());
      if (stateResponse.success) setTransportState(stateResponse.data);
      else setTransportMessage(stateResponse.error);
    } catch (caught) {
      setTransportMessage(caught instanceof Error ? caught.message : "Transport command failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 24 }}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
        >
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
              inputAccessoryViewID={speakerIpInputAccessoryId}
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
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: loading, busy: loading }}
              disabled={loading}
              onPress={refreshTransportState}
              style={{ minHeight: 48, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#222", borderRadius: 8 }}
            >
              <Text>Read Transport State</Text>
            </Pressable>
            <View style={{ flexDirection: "row", gap: 12 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Play on selected Sonos speaker"
                accessibilityState={{ disabled: loading, busy: loading }}
                disabled={loading}
                onPress={() => sendTransportCommand("Play")}
                style={{ flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center", backgroundColor: "#222", borderRadius: 8 }}
              >
                <Text style={{ color: "white" }}>Play</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Stop selected Sonos speaker"
                accessibilityState={{ disabled: loading, busy: loading }}
                disabled={loading}
                onPress={() => sendTransportCommand("Stop")}
                style={{ flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#222", borderRadius: 8 }}
              >
                <Text>Stop</Text>
              </Pressable>
            </View>
            {transportState && <Text accessibilityLiveRegion="polite">Transport state: {transportState}</Text>}
            {transportMessage && <Text accessibilityRole="alert">{transportMessage}</Text>}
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
        </ScrollView>
        <InputAccessoryView nativeID={speakerIpInputAccessoryId}>
          <View style={{ alignItems: "flex-end", padding: 8, backgroundColor: "#f2f2f7" }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Done editing speaker IP" onPress={Keyboard.dismiss}>
              <Text style={{ color: "#007aff", fontSize: 17, fontWeight: "600", paddingHorizontal: 12, paddingVertical: 6 }}>
                Done
              </Text>
            </Pressable>
          </View>
        </InputAccessoryView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
