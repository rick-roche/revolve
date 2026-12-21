import { Stack } from "expo-router";
import { Appearance, Text } from "react-native";
import { openMobileLibrary } from "../src/application/mobile-library";
import { SonosSessionProvider } from "../src/application/sonos-session-context";

export default function RootLayout() {
  let library: ReturnType<typeof openMobileLibrary> | undefined;
  let startupError = "";
  try {
    library = openMobileLibrary("sonos");
    const preference = library.getAppearancePreference();
    Appearance.setColorScheme(preference === "system" ? null : preference);
  } catch {
    startupError = "Appearance settings could not be restored. Check Settings.";
  } finally {
    try {
      library?.close();
    } catch {
      startupError = startupError || "Settings could not be closed. Restart the app if problems persist.";
    }
  }

  return (
    <SonosSessionProvider>
      {!!startupError && <Text accessibilityRole="alert">{startupError}</Text>}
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
