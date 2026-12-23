import { Stack } from "expo-router";
import { useEffect, useState } from "react";
import { AppState, Appearance, Text } from "react-native";
import { openMobileLibrary } from "../src/application/mobile-library";
import { createSyncOpportunityCoordinator } from "../src/application/sync-opportunity-coordinator";
import { SonosSessionProvider } from "../src/application/sonos-session-context";

export default function RootLayout() {
  const [startupError, setStartupError] = useState("");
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

  useEffect(() => {
    let library: ReturnType<typeof openMobileLibrary> | undefined;
    let disposed = false;
    let pending: Promise<void> | undefined;
    const controller = new AbortController();
    try {
      library = openMobileLibrary("sonos");
      const current = library;
      const coordinator = createSyncOpportunityCoordinator({
        syncLastFm: () => current.syncLastFmHistory(),
        refreshCatalogue: () => current.refresh(controller.signal),
        enrichCatalogue: () => current.enrichAlbumReleaseDates({ maxItems: 25, signal: controller.signal }),
      });
      const resume = () => {
        if (disposed || AppState.currentState !== "active" || pending) return;
        const preferences = current.getIntegrationPreferences();
        pending = coordinator.onResume(preferences).finally(() => { pending = undefined; });
      };
      resume();
      const subscription = AppState.addEventListener("change", state => {
        if (state === "active") resume();
      });
      return () => {
        disposed = true;
        subscription.remove();
        controller.abort();
        void pending?.finally(() => current.close());
        if (!pending) current.close();
      };
    } catch {
      library?.close();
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
