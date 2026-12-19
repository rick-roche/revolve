import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { openMobileLibrary } from "../src/application/mobile-library";
import { isDemoModeBlocked, isDemoModeInput } from "../src/routes/demo-mode";

type Mode = "cached" | "demo";
type Library = ReturnType<typeof openMobileLibrary>;
const button = { minHeight: 44, justifyContent: "center" as const, padding: 10, backgroundColor: "#eef0f5", borderRadius: 8 };

export default function Integrations({ mode: suppliedMode }: { mode?: Mode }) {
  const params = useLocalSearchParams<{ mode?: string }>();
  if (isDemoModeBlocked(params.mode, suppliedMode)) return <Redirect href="/" />;
  const mode = suppliedMode ?? (isDemoModeInput(params.mode) ? "demo" : "cached");
  return <IntegrationsContent mode={mode} />;
}

function IntegrationsContent({ mode }: { mode: Mode }) {
  const router = useRouter();
  const [library, setLibrary] = useState<Library>();
  const [albums, setAlbums] = useState<ReturnType<Library["queries"]["listAlbums"]>["items"]>([]);
  const [selected, setSelected] = useState("");
  const [date, setDate] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [coverage, setCoverage] = useState<ReturnType<Library["getReleaseDateCoverage"]>>();
  const [lastFm, setLastFm] = useState(false), [observation, setObservation] = useState(false), [musicBrainz, setMusicBrainz] = useState(false);
  useEffect(() => {
    const lib = openMobileLibrary(mode === "demo" ? "demo" : "sonos");
    setLibrary(lib);
    try { setAlbums(lib.queries.listAlbums(0, 500).items); setCoverage(lib.getReleaseDateCoverage()); } catch (e) { setError(e instanceof Error ? e.message : "Could not load local library."); }
    return () => lib.close();
  }, [mode]);
  const action = (label: string, fn: () => void) => <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} onPress={fn} style={button}><Text>{label}</Text></Pressable>;
  const toggle = (label: string, value: boolean, update: (v: boolean) => void) => <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: value }} onPress={() => update(!value)} style={button}><Text>{label}: {value ? "On" : "Off"}</Text></Pressable>;
  const importFile = async (format: "json" | "csv") => {
    try {
      if (!library) throw new Error("Local library is not ready.");
      const counts = await library.importPortableHistory(format, text);
      setResult(`Imported ${counts.imported}; matched ${counts.matched}; unmatched ${counts.unmatched}.`); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not import history."); }
  };
  const saveDate = () => {
    try {
      if (!library || !selected) throw new Error("Choose an album first.");
      library.setManualReleaseDateOverride(selected, date);
      setCoverage(library.getReleaseDateCoverage()); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save release date."); }
  };
  return <SafeAreaView style={{ flex: 1, backgroundColor: "#f8f8fb" }}><ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
    {action("Home", () => router.canGoBack() ? router.back() : router.replace("/"))}
    <Text accessibilityRole="header" style={{ fontSize: 24, fontWeight: "700" }}>History & enrichment</Text>
    <Text>All integrations are off until you opt in. Imported history and overrides stay in this local library; no credentials or secrets are stored in SQLite.</Text>
    {toggle("Last.fm read-only history", lastFm, setLastFm)}
    {lastFm && <><Text>Paste a portable export. This import makes no Last.fm network request and stores no credentials.</Text>
      <TextInput accessibilityLabel="Portable history JSON or CSV" multiline value={text} onChangeText={setText} style={{ minHeight: 120, backgroundColor: "white", padding: 10 }} />
      {action("Import JSON", () => void importFile("json"))}{action("Import CSV", () => void importFile("csv"))}</>}
    {toggle("Foreground playback observation", observation, setObservation)}
    <Text>Foreground only; explicit room attribution required; no background service.</Text>
    {toggle("MusicBrainz release dates", musicBrainz, setMusicBrainz)}
    <Text accessibilityRole="header">Release date coverage</Text>
    <Text>{coverage ? `${coverage.knownOriginalDate} / ${coverage.totalAlbums} known original dates · ${coverage.unknownOriginalDate} unknown · ${coverage.overriddenCount} overridden · ${coverage.cachedNegativeOrAmbiguous} cached negative or ambiguous` : "Loading coverage…"}</Text>
    <Text>Enablement is opt-in; manual overrides are local. No provider request is made by this screen.</Text>
    <Text accessibilityRole="header">Manual release-date override</Text>
    <ScrollView horizontal><View style={{ flexDirection: "row", gap: 8 }}>{albums.map(album => action(album.title, () => setSelected(album.id)))}</View></ScrollView>
    <TextInput accessibilityLabel="Release date" placeholder="YYYY, YYYY-MM, or YYYY-MM-DD" value={date} onChangeText={setDate} style={{ minHeight: 44, backgroundColor: "white", padding: 10 }} />
    {action("Save release date", saveDate)}
    {!!result && <Text accessibilityLiveRegion="polite">{result}</Text>}
    {!!error && <View accessibilityRole="alert"><Text>{error}</Text></View>}
  </ScrollView></SafeAreaView>;
}
