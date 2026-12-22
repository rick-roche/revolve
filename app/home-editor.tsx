import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, TextInput, useColorScheme, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { openMobileLibrary } from "../src/application/mobile-library";
import { isDemoModeBlocked, isDemoModeInput } from "../src/routes/demo-mode";
import { resolveColorScheme, spacing, theme, typography } from "../src/components/theme";

type Mode = "cached" | "demo";
type Library = ReturnType<typeof openMobileLibrary>;
type HomeSnapshot = {
  sections: ReturnType<Library["listHomeSections"]>;
  playlists: ReturnType<Library["listPlaylists"]>;
  builtins: ReturnType<Library["listBuiltinQueries"]>;
};
const closeLibrary = (library: Library) => {
  try { library.close(); return true; }
  catch {
    console.warn("Home Editor: library close failed.");
    return false;
  }
};

export default function HomeEditor({ mode: suppliedMode }: { mode?: Mode }) {
  const params = useLocalSearchParams<{ mode?: string }>();
  if (isDemoModeBlocked(params.mode, suppliedMode)) return <Redirect href="/" />;
  const mode = suppliedMode ?? (isDemoModeInput(params.mode) ? "demo" : "cached");
  return <HomeEditorContent key={mode} mode={mode} />;
}

function HomeEditorContent({ mode }: { mode: Mode }) {
  const router = useRouter();
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  const [snapshot, setSnapshot] = useState<HomeSnapshot>();
  const [names, setNames] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [library, setLibrary] = useState<Library>();
  const generationRef = useRef(0);
  const promptRef = useRef(0);
  const mountedRef = useRef(false);
  const refresh = useCallback((current: Library) => {
    try {
      const next = {
        sections: current.listHomeSections(),
        playlists: current.listPlaylists(),
        builtins: current.listBuiltinQueries(),
      };
      setSnapshot(next);
      setError(undefined);
      return true;
    } catch {
      setSnapshot(undefined);
      const primaryError = "Home sections could not be loaded.";
      setLibrary(undefined);
      setError(closeLibrary(current) ? primaryError : `${primaryError} Library cleanup also failed.`);
      return false;
    }
  }, []);
  useEffect(() => {
    let active = true;
    const generation = ++generationRef.current;
    mountedRef.current = true;
    promptRef.current += 1;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setSnapshot(undefined); setNames({}); setError(undefined); setLoading(true);
    });
    let current: Library | undefined;
    try {
      current = openMobileLibrary(mode === "demo" ? "demo" : "sonos");
      queueMicrotask(() => { if (active && !cancelled) setLibrary(current); });
      if (active) queueMicrotask(() => { if (active && !cancelled) refresh(current!); });
    } catch {
      if (active) queueMicrotask(() => { if (active && !cancelled) setError("Home library could not be opened."); });
    }
    if (active) queueMicrotask(() => { if (active && !cancelled) setLoading(false); });
    return () => {
      cancelled = true;
      active = false;
      if (generationRef.current === generation) {
        generationRef.current += 1;
        promptRef.current += 1;
        mountedRef.current = false;
      }
      setLibrary(undefined);
      if (current) closeLibrary(current);
    };
  }, [mode, refresh, retry]);
  const mutate = (action: (lib: Library) => void) => {
    const current = library;
    if (!current) { setError("Home library is unavailable. Retry to load it."); return; }
    try {
      action(current);
    }
    catch { setError("Home could not be updated."); return; }
    setLoading(true);
    refresh(current);
    setLoading(false);
  };
  const requestReset = () => {
    const current = library;
    if (!current) { setError("Home library is unavailable. Retry to load it."); return; }
    const generation = generationRef.current;
    const prompt = ++promptRef.current;
    const isCurrentPrompt = () => mountedRef.current && generationRef.current === generation &&
      promptRef.current === prompt && library === current;
    const dismiss = () => {
      if (isCurrentPrompt()) promptRef.current += 1;
    };
    Alert.alert(
      "Reset Home sections?",
      "Reset all Home sections to the default configuration? This replaces your current Home sections.",
      [
        { text: "Cancel", style: "cancel", onPress: dismiss },
        { text: "Reset to defaults", style: "destructive", onPress: () => {
          if (!isCurrentPrompt()) return;
          promptRef.current += 1;
          mutate(lib => {
            if (lib !== current) return;
            lib.resetHomeSections();
          });
        } },
      ],
      { cancelable: true, onDismiss: dismiss },
    );
  };
  const buttonFor = (label: string, action: () => void, disabled = false) => <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={() => action()} style={{ minHeight: 48, justifyContent: "center", padding: spacing.lg, backgroundColor: colors.surface, borderRadius: 12, opacity: disabled ? 0.5 : 1 }}><Text style={{ color: colors.textPrimary }}>{label}</Text></Pressable>;
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }}><ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md }}>
    {buttonFor("Home", () => router.canGoBack() ? router.back() : router.replace("/"))}
    <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typography.page, fontWeight: "700" }}>Edit Home</Text>
    {loading && <ActivityIndicator accessibilityLabel="Loading Home editor" />}
    {error && <><Text accessibilityRole="alert" style={{ color: colors.error }}>{error}</Text>{buttonFor("Retry", () => { setError(undefined); setRetry(value => value + 1); setLoading(true); })}</>}
    {!loading && snapshot?.sections.length === 0 && <Text style={{ color: colors.textSecondary }}>No Home sections yet. Add a built-in section or saved smart playlist.</Text>}
    {snapshot?.sections.map((section, index) => <View key={section.id} style={{ padding: spacing.lg, gap: spacing.sm, backgroundColor: colors.surface, borderRadius: 12 }}>
      <Text style={{ color: colors.textPrimary }}>{section.title} · {section.enabled ? "Shown" : "Hidden"}</Text>
      <TextInput accessibilityLabel={`Rename ${section.title}`} value={names[section.id] ?? section.title} onChangeText={value => setNames(v => ({ ...v, [section.id]: value }))} placeholderTextColor={colors.textSecondary} style={{ minHeight: 44, borderWidth: 1, borderColor: colors.hairline, borderRadius: 8, padding: spacing.sm, color: colors.textPrimary }} />
      {buttonFor("Save rename", () => mutate(lib => { lib.renameHomeSection(section.id, names[section.id] ?? section.title); setNames(v => ({ ...v, [section.id]: names[section.id] ?? section.title })); }))}
      {buttonFor("Move up", () => mutate(lib => lib.reorderHomeSections(snapshot.sections.map(s => s.id).map((id, i, all) => i === index ? all[index - 1]! : i === index - 1 ? all[index + 1]! : id))), index === 0)}
      {buttonFor("Move down", () => mutate(lib => lib.reorderHomeSections(snapshot.sections.map(s => s.id).map((id, i, all) => i === index ? all[index + 1]! : i === index + 1 ? all[index - 1]! : id))), index === snapshot.sections.length - 1)}
      {buttonFor(section.enabled ? "Hide" : "Show", () => mutate(lib => lib.setHomeSectionEnabled(section.id, !section.enabled)))}
      {buttonFor("Remove", () => mutate(lib => lib.removeHomeSection(section.id)))}
    </View>)}
     <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typography.section }}>Add built-in section</Text>
    {snapshot?.builtins.filter(b => b.supported).map(b => buttonFor(`Add ${b.title}`, () => mutate(lib => lib.addBuiltinHomeSection(b.id)), snapshot.sections.some(s => s.id === b.id)))}
    {snapshot?.builtins.filter(b => !b.supported).map(b => <View key={b.id}><Text>{b.title} — unavailable</Text><Text>{b.reason}</Text></View>)}
     <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typography.section }}>Add saved smart playlist</Text>
    {snapshot?.playlists.filter(p => p.kind === "smart").map(p => buttonFor(`Pin ${p.name} to Home`, () => mutate(lib => lib.pinPlaylistToHome(p.id)), p.pinned))}
    {snapshot && snapshot.playlists.every(p => p.kind !== "smart") && <Text>No saved smart playlists to add.</Text>}
    <Pressable accessibilityRole="button" accessibilityLabel="Reset to defaults" onPress={requestReset} style={{ minHeight: 48, justifyContent: "center", padding: spacing.lg, backgroundColor: colors.surface, borderRadius: 12 }}><Text style={{ color: colors.textPrimary }}>Reset to defaults</Text></Pressable>
  </ScrollView></SafeAreaView>;
}
