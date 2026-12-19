import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { openMobileLibrary } from "../src/application/mobile-library";
import { isDemoModeBlocked, isDemoModeInput } from "../src/routes/demo-mode";

type Mode = "cached" | "demo";
type Library = ReturnType<typeof openMobileLibrary>;
const button = { minHeight: 44, justifyContent: "center" as const, padding: 10, backgroundColor: "#eef0f5", borderRadius: 8 };

export default function HomeEditor({ mode: suppliedMode }: { mode?: Mode }) {
  const params = useLocalSearchParams<{ mode?: string }>();
  if (isDemoModeBlocked(params.mode, suppliedMode)) return <Redirect href="/" />;
  const mode = suppliedMode ?? (isDemoModeInput(params.mode) ? "demo" : "cached");
  return <HomeEditorContent mode={mode} />;
}

function HomeEditorContent({ mode }: { mode: Mode }) {
  const router = useRouter();
  const [library, setLibrary] = useState<Library>();
  const [sections, setSections] = useState<ReturnType<Library["listHomeSections"]>>();
  const [playlists, setPlaylists] = useState<ReturnType<Library["listPlaylists"]>>([]);
  const [builtins, setBuiltins] = useState<ReturnType<Library["listBuiltinQueries"]>>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const libraryRef = useRef<Library | undefined>(undefined);
  const refresh = useCallback(() => {
    setLoading(true); setError(undefined);
    try {
      const current = library ?? openMobileLibrary(mode === "demo" ? "demo" : "sonos");
      libraryRef.current = current;
      setLibrary(current); setSections(current.listHomeSections()); setPlaylists(current.listPlaylists()); setBuiltins(current.listBuiltinQueries());
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load Home sections."); }
    finally { setLoading(false); }
  }, [library, mode]);
  useEffect(() => { refresh(); return () => libraryRef.current?.close(); }, [refresh]);
  const mutate = (action: (lib: Library) => void) => {
    try { if (!library) throw new Error("Library is not ready."); action(library); setError(undefined); refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not update Home."); }
  };
  const buttonFor = (label: string, action: () => void, disabled = false) => <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={action} style={[button, { opacity: disabled ? 0.5 : 1 }]}><Text>{label}</Text></Pressable>;
  return <SafeAreaView style={{ flex: 1, backgroundColor: "#f8f8fb" }}><ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
    {buttonFor("Home", () => router.canGoBack() ? router.back() : router.replace("/"))}
    <Text accessibilityRole="header" style={{ fontSize: 24, fontWeight: "700" }}>Edit Home</Text>
    {loading && <ActivityIndicator accessibilityLabel="Loading Home editor" />}
    {error && <Text accessibilityRole="alert" style={{ color: "#8a2019" }}>{error}</Text>}
    {!loading && sections?.length === 0 && <Text>No Home sections yet. Add a built-in section or saved smart playlist.</Text>}
    {sections?.map((section, index) => <View key={section.id} style={{ padding: 12, gap: 8, backgroundColor: "white" }}>
      <Text>{section.title} · {section.enabled ? "Shown" : "Hidden"}</Text>
      <TextInput accessibilityLabel={`Rename ${section.title}`} value={names[section.id] ?? section.title} onChangeText={value => setNames(v => ({ ...v, [section.id]: value }))} style={{ minHeight: 44, borderWidth: 1, padding: 8 }} />
      {buttonFor("Save rename", () => mutate(lib => { lib.renameHomeSection(section.id, names[section.id] ?? section.title); setNames(v => ({ ...v, [section.id]: names[section.id] ?? section.title })); }))}
      {buttonFor("Move up", () => mutate(lib => lib.reorderHomeSections(sections.map(s => s.id).map((id, i, all) => i === index ? all[index - 1]! : i === index - 1 ? all[index + 1]! : id))), index === 0)}
      {buttonFor("Move down", () => mutate(lib => lib.reorderHomeSections(sections.map(s => s.id).map((id, i, all) => i === index ? all[index + 1]! : i === index + 1 ? all[index - 1]! : id))), index === sections.length - 1)}
      {buttonFor(section.enabled ? "Hide" : "Show", () => mutate(lib => lib.setHomeSectionEnabled(section.id, !section.enabled)))}
      {buttonFor("Remove", () => mutate(lib => lib.removeHomeSection(section.id)))}
    </View>)}
    <Text accessibilityRole="header">Add built-in section</Text>
    {builtins.filter(b => b.supported).map(b => buttonFor(`Add ${b.title}`, () => mutate(lib => lib.addBuiltinHomeSection(b.id)), sections?.some(s => s.id === b.id)))}
    {builtins.filter(b => !b.supported).map(b => <View key={b.id}><Text>{b.title} — unavailable</Text><Text>{b.reason}</Text></View>)}
    <Text accessibilityRole="header">Add saved smart playlist</Text>
    {playlists.filter(p => p.kind === "smart").map(p => buttonFor(`Pin ${p.name} to Home`, () => mutate(lib => lib.pinPlaylistToHome(p.id)), p.pinned))}
    {playlists.every(p => p.kind !== "smart") && <Text>No saved smart playlists to add.</Text>}
    {buttonFor("Reset to defaults", () => mutate(lib => lib.resetHomeSections()))}
  </ScrollView></SafeAreaView>;
}
