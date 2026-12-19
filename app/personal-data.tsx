import { File, Paths } from "expo-file-system";
import * as DocumentPicker from "expo-document-picker";
import * as Sharing from "expo-sharing";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { openMobileLibrary } from "../src/application/mobile-library";
import { sha256 } from "../src/application/portable-backup-crypto";
import { createPortableBackup, parsePortableBackup } from "../src/database/portable-backup";

export default function PersonalData() {
  const router = useRouter();
  const [library, setLibrary] = useState<ReturnType<typeof openMobileLibrary>>();
  const [status, setStatus] = useState("Loading local personal data…");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const value = openMobileLibrary("sonos");
    setLibrary(value);
    setStatus("Ready");
    return () => value.close();
  }, []);
  const button = (label: string, onPress: () => void) => <Pressable accessibilityRole="button" disabled={busy || !library} onPress={onPress} style={{ padding: 14, minHeight: 48, backgroundColor: "#e9ebf1", borderRadius: 8 }}><Text>{label}</Text></Pressable>;
  const exportFile = async () => {
    setBusy(true); setStatus("Preparing backup…");
    try {
      if (!library) throw new Error("Local database is unavailable.");
      const archive = await createPortableBackup(library.exportPersonalState(), sha256);
      const file = new File(Paths.cache, `revolve-backup-${new Date().toISOString().slice(0, 10)}.json`);
      if (file.exists) file.delete();
      file.create();
      file.write(archive);
      if (!await Sharing.isAvailableAsync()) throw new Error("Sharing is unavailable on this device.");
      await Sharing.shareAsync(file.uri, { mimeType: "application/json", dialogTitle: "Save Revolve backup" });
      setStatus("Backup ready. Keep the file somewhere safe; it contains personal library data.");
    } catch (error) { setStatus(error instanceof Error ? `Backup failed: ${error.message}` : "Backup failed."); }
    finally { setBusy(false); }
  };
  const importFile = async () => {
    try {
      if (!library) throw new Error("Local database is unavailable.");
      const result = await DocumentPicker.getDocumentAsync({ type: ["application/json", "text/json"], copyToCacheDirectory: true });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset || asset.size !== undefined && asset.size > 10_000_000) throw new Error("The selected backup exceeds the 10 MB limit.");
      const state = await parsePortableBackup(await new File(asset.uri).text(), sha256);
      const count = Object.values(state).reduce((sum, rows) => sum + rows.length, 0);
      Alert.alert("Replace personal data?", `This replaces ${count} records across favourites, history, playlists, Home sections, identities, and settings. Credentials and installation ID remain on this device. A pre-restore backup will be shared before changes.`, [
        { text: "Cancel", style: "cancel" },
        { text: "Continue", style: "destructive", onPress: () => void (async () => {
          setBusy(true); setStatus("Creating pre-restore backup…");
          try {
            const before = await createPortableBackup(library.exportPersonalState(), sha256);
            const file = new File(Paths.cache, `revolve-pre-restore-${new Date().toISOString().slice(0, 10)}.json`);
            if (file.exists) file.delete(); file.create(); file.write(before);
            if (!await Sharing.isAvailableAsync()) throw new Error("Sharing is unavailable; restore was not started.");
            await Sharing.shareAsync(file.uri, { mimeType: "application/json", dialogTitle: "Save pre-restore backup before continuing" });
            library.restorePersonalState(state);
            setStatus("Restore complete. Your local personal data was replaced.");
          } catch (error) { setStatus(error instanceof Error ? `Restore failed; database changes were rolled back: ${error.message}` : "Restore failed."); }
          finally { setBusy(false); }
        })() },
      ]);
    } catch (error) { setStatus(error instanceof Error ? `Import failed: ${error.message}` : "Import failed."); }
  };
  return <SafeAreaView style={{ flex: 1, backgroundColor: "#f8f8fb" }}><ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
    <Pressable accessibilityRole="button" onPress={() => router.back()}><Text>Back</Text></Pressable>
    <Text accessibilityRole="header" style={{ fontSize: 24, fontWeight: "700" }}>Personal data backup</Text>
    <Text>Backs up local identities, favourites, listening history, playlists, Home sections, and non-secret settings. Sonos connection credentials and installation ID are excluded. Files are shared only when you choose; no upload occurs automatically. Device loss or uninstall may erase local data.</Text>
    {button("Export backup", () => void exportFile())}
    {button("Import and restore backup", () => void importFile())}
    <View accessibilityLiveRegion="polite"><Text>{status}</Text></View>
  </ScrollView></SafeAreaView>;
}
