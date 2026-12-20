import { Stack } from "expo-router";
import { Appearance } from "react-native";
import { openMobileLibrary } from "../src/application/mobile-library";
import { SonosSessionProvider } from "../src/application/sonos-session-context";

export default function RootLayout() {
  let library: ReturnType<typeof openMobileLibrary> | undefined;
  try {
    library = openMobileLibrary("sonos");
    const preference = library.getAppearancePreference();
    Appearance.setColorScheme(preference === "system" ? null : preference);
  } catch {
    // Keep routes available and defer recovery to Settings when restoration fails.
  } finally {
    try {
      library?.close();
    } catch {
      // A close failure must not block route mounting.
    }
  }

  return (
    <SonosSessionProvider>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="section" />
        <Stack.Screen name="home-editor" />
        <Stack.Screen name="integrations" />
        <Stack.Screen name="personal-data" />
        <Stack.Screen name="playback-demo" />
        <Stack.Screen name="player" options={{ presentation: "modal" }} />
      </Stack>
    </SonosSessionProvider>
  );
}
