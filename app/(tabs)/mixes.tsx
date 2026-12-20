import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Text, Pressable, View, useColorScheme } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { openMobileLibrary } from "../../src/application/mobile-library";
import { MixBuilder } from "../../src/components/mix-builder";
import { createSeededRandom } from "../../src/domain/random";
import { SimulatorProvider } from "../../src/providers/simulator/simulator-provider";
import { isDemoModeBlocked, isDemoModeInput } from "../../src/routes/demo-mode";
import { theme } from "../../src/components/theme";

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
  return <MixesContent mode={requestedMode === "demo" ? "demo" : "cached"} />;
}

function MixesContent({ mode }: { mode: "cached" | "demo" }) {
  const router = useRouter();
  const [library, setLibrary] = useState<Library>();
  const [published, setPublished] = useState(false);
  const [simulator] = useState(() => __DEV__ ? new SimulatorProvider({ random: createSeededRandom(52), count: 500 }) : undefined);
  useEffect(() => {
    let current: Library | undefined;
    try { current = openMobileLibrary(mode === "demo" ? "demo" : "sonos"); setLibrary(current); setPublished(current.getRevision() !== null); }
    catch { setPublished(false); }
    return () => current?.close();
  }, [mode]);
  return <SafeAreaView style={{ flex: 1, backgroundColor: "#f8f8fb" }}>
    <View style={{ padding: 12 }}>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: false }} onPress={() => router.canGoBack() ? router.back() : router.replace("/")}>
        <Text style={{ minHeight: 44, padding: 12 }}>Home</Text>
      </Pressable>
    </View>
    {library && published ? <MixBuilder library={library} {...(simulator ? { simulator } : {})} /> : <View style={{ padding: 20, gap: 8 }}>
      <Text accessibilityRole="header" style={{ fontSize: 22, fontWeight: "700" }}>Mixes & playlists</Text>
      <Text>No catalogue has been published on this device yet. Import a local library before building mixes.</Text>
    </View>}
  </SafeAreaView>;
}
