import { Stack } from "expo-router";
import { useEffect, useState } from "react";
import { Appearance, Text } from "react-native";
import { disableBackgroundSyncTask } from "../src/application/background-sync-task";
import { openMobileLibrary } from "../src/application/mobile-library";
import { SonosSessionProvider } from "../src/application/sonos-session-context";

export default function RootLayout() {
  const [startupError, setStartupError] = useState("");
  useEffect(() => {
    let active = true;
    void disableBackgroundSyncTask().catch(() => {
      if (active) queueMicrotask(() => setStartupError("Automatic sync could not be disabled. Check device settings and restart the app."));
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let library: ReturnType<typeof openMobileLibrary> | undefined;
    try {
      library = openMobileLibrary("sonos");
      const preference = library.getAppearancePreference();
      Appearance.setColorScheme(preference === "system" ? "unspecified" : preference);
    } catch {
      queueMicrotask(() => setStartupError("Appearance settings could not be restored. Check Settings."));
    } finally {
      try { library?.close(); }
      catch { queueMicrotask(() => setStartupError("Settings could not be closed. Restart the app if problems persist.")); }
    }
  }, []);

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
