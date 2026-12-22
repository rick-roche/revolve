import { File, Paths } from "expo-file-system";
import * as DocumentPicker from "expo-document-picker";
import * as Sharing from "expo-sharing";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, Text, useColorScheme, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { radius, resolveColorScheme, spacing, theme, typography } from "../src/components/theme";
import { openMobileLibrary } from "../src/application/mobile-library";
import { createPersonalRestore } from "../src/application/personal-restore";
import { sha256 } from "../src/application/portable-backup-crypto";
import { createPortableBackup, parsePortableBackup } from "../src/database/portable-backup";

export default function PersonalData() {
  const router = useRouter();
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  const [library, setLibrary] = useState<ReturnType<typeof openMobileLibrary>>();
  const [status, setStatus] = useState("Loading local personal data…");
  const [busy, setBusy] = useState(false);
  const [importPending, setImportPending] = useState(false);
  useEffect(() => {
    let active = true;
    let value: ReturnType<typeof openMobileLibrary> | undefined;
    queueMicrotask(() => {
      if (!active) return;
      value = openMobileLibrary("sonos");
      setLibrary(value);
      setStatus("Ready");
    });
    return () => {
      active = false;
      value?.close();
    };
  }, []);
  const restoreFlow = useMemo(() => library ? createPersonalRestore({
    pick: async () => {
      const result = await DocumentPicker.getDocumentAsync({ type: ["application/json", "text/json"], copyToCacheDirectory: true });
      if (result.canceled) return { canceled: true as const };
      const asset = result.assets[0];
      if (!asset) throw new Error("No backup file was selected.");
      return asset.size === undefined
        ? { canceled: false as const, uri: asset.uri }
        : { canceled: false as const, uri: asset.uri, size: asset.size };
    },
    parse: async uri => parsePortableBackup(await new File(uri).text(), sha256),
    createSafetyCopy: async () => {
      const before = await createPortableBackup(library.exportPersonalState(), sha256);
      const name = `revolve-pre-restore-${new Date().toISOString().slice(0, 10)}.json`;
      const file = new File(Paths.cache, name);
      if (file.exists) file.delete();
      file.create();
      file.write(before);
      if (!await Sharing.isAvailableAsync()) throw new Error("Sharing is unavailable; restore was not started.");
      setStatus(`Save ${name} to a safe location before continuing.`);
      return { uri: file.uri, name };
    },
    shareSafetyCopy: async copy => {
      await Sharing.shareAsync(copy.uri, { mimeType: "application/json", dialogTitle: `Save ${copy.name}` });
    },
    confirmSaved: (copy, state) => new Promise(resolve => {
      const count = Object.values(state).reduce((sum, rows) => sum + rows.length, 0);
      Alert.alert(
      "Confirm saved recovery copy",
      `Did you save ${copy.name} somewhere safe? Dismissing the share sheet does not confirm that it was saved. Confirm only if you want to replace ${count} personal-data records across identities, favourites, history, playlists, Home sections, and settings. Credentials and installation ID stay on this device.`,
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: "Yes, saved — replace data", style: "destructive", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
      );
    }),
    restore: state => library.restorePersonalState(state),
    onStatus: message => setStatus(message),
    onError: message => setStatus(message),
  }) : undefined, [library]);
  useEffect(() => () => restoreFlow?.cancel(), [restoreFlow]);
  const button = (label: string, onPress: () => void) => <Pressable accessibilityRole="button" disabled={busy || !library} onPress={() => onPress()} style={{ padding: spacing.lg, minHeight: 48, backgroundColor: colors.surface, borderRadius: radius.sheet }}><Text style={{ color: colors.textPrimary }}>{label}</Text></Pressable>;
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
    if (!restoreFlow || importPending) return;
    setImportPending(true);
    setBusy(true);
    setStatus("Select and validate a backup…");
    try {
      await restoreFlow.run();
    } finally { setImportPending(false); setBusy(false); }
  };
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }}><ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md }}>
    <Pressable accessibilityRole="button" onPress={() => router.canGoBack() ? router.back() : router.replace("/settings")}><Text style={{ color: colors.textPrimary, minHeight: 44, padding: 10 }}>Back</Text></Pressable>
    <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typography.page, fontWeight: "700" }}>Personal data backup</Text>
    <Text style={{ color: colors.textPrimary }}>Backs up local identities, favourites, listening history, playlists, Home sections, and non-secret settings. Sonos connection credentials and installation ID are excluded. Files are shared only when you choose; no upload occurs automatically. Device loss or uninstall may erase local data.</Text>
    {button("Export backup", () => void exportFile())}
    {button("Import and restore backup", () => { void importFile(); })}
    <View accessibilityLiveRegion="polite"><Text style={{ color: colors.textSecondary }}>{status}</Text></View>
  </ScrollView></SafeAreaView>;
}
