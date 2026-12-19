import { Stack } from "expo-router";
import { Appearance } from "react-native";
import { openMobileLibrary } from "../src/application/mobile-library";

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

  return <Stack screenOptions={{ headerShown: false }} />;
}
