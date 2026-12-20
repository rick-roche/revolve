import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, useColorScheme, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { openMobileLibrary } from "../src/application/mobile-library";
import { isDemoModeBlocked, isDemoModeInput } from "../src/routes/demo-mode";
import { radius, resolveColorScheme, spacing, theme, typography } from "../src/components/theme";

type Mode = "cached" | "demo";
type Library = ReturnType<typeof openMobileLibrary>;
type LibrarySession = { library: Library; active: boolean; pending: number; closeRequested: boolean };

function closeSession(session: LibrarySession) {
  session.closeRequested = true;
  if (session.pending === 0) session.library.close();
}

export default function Integrations({ mode: suppliedMode }: { mode?: Mode }) {
  const params = useLocalSearchParams<{ mode?: string }>();
  if (isDemoModeBlocked(params.mode, suppliedMode)) return <Redirect href="/" />;
  const mode = suppliedMode ?? (isDemoModeInput(params.mode) ? "demo" : "cached");
  return <IntegrationsContent key={mode} mode={mode} />;
}

function IntegrationsContent({ mode }: { mode: Mode }) {
  const router = useRouter();
  const [session, setSession] = useState<LibrarySession>();
  const [albums, setAlbums] = useState<ReturnType<Library["queries"]["listAlbums"]>["items"]>([]);
  const [loading, setLoading] = useState(true);
  const [coverageError, setCoverageError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState("");
  const [date, setDate] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [coverage, setCoverage] = useState<ReturnType<Library["getReleaseDateCoverage"]>>();
  const [lastFm, setLastFm] = useState(false), [observation, setObservation] = useState(false), [musicBrainz, setMusicBrainz] = useState(false);
  useEffect(() => {
    let lib: Library | undefined;
    let current: LibrarySession | undefined;
    setLoading(true);
    setCoverageError(false);
    setSession(undefined);
    setAlbums([]);
    setCoverage(undefined);
    setResult("");
    setError("");
    try {
      lib = openMobileLibrary(mode === "demo" ? "demo" : "sonos");
      const loadedAlbums = lib.queries.listAlbums(0, 500).items;
      const loadedCoverage = lib.getReleaseDateCoverage();
      current = { library: lib, active: true, pending: 0, closeRequested: false };
      setSession(current);
      setAlbums(loadedAlbums);
      setCoverage(loadedCoverage);
      setLoading(false);
    } catch {
      lib?.close();
      lib = undefined;
      setCoverageError(true);
      setLoading(false);
    }
    return () => {
      if (current) { current.active = false; closeSession(current); }
      else lib?.close();
    };
  }, [mode, retry]);
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  const themedButton = { minHeight: 48, justifyContent: "center" as const, padding: spacing.lg, backgroundColor: colors.surface, borderRadius: radius.sheet };
  const body = { color: colors.textPrimary };
  const input = { ...body, backgroundColor: colors.elevated, padding: 10 };
  const action = (label: string, fn: () => void) => <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} onPress={fn} style={themedButton}><Text style={{ color: colors.textPrimary }}>{label}</Text></Pressable>;
  const toggle = (label: string, value: boolean, update: (v: boolean) => void) => <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: value }} onPress={() => update(!value)} style={themedButton}><Text style={{ color: colors.textPrimary }}>{label}: {value ? "On" : "Off"}</Text></Pressable>;
  const importFile = async (format: "json" | "csv") => {
    const owner = session;
    if (!owner?.active) {
      setError("Local library is not ready.");
      return;
    }
    owner.pending += 1;
    try {
      const counts = await owner.library.importPortableHistory(format, text);
      if (owner.active) {
        setResult(`Imported ${counts.imported}; matched ${counts.matched}; unmatched ${counts.unmatched}.`);
        setError("");
      }
    } catch (e) {
      if (owner.active) setError(e instanceof Error ? e.message : "Could not import history.");
    } finally {
      owner.pending -= 1;
      if (owner.closeRequested && owner.pending === 0) owner.library.close();
    }
  };
  const saveDate = () => {
    try {
      if (!session?.active || !selected) throw new Error("Choose an album first.");
      session.library.setManualReleaseDateOverride(selected, date);
      setCoverage(session.library.getReleaseDateCoverage()); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save release date."); }
  };
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }}><ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md }}>
    {action("Back", () => router.canGoBack() ? router.back() : router.replace("/settings"))}
    <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typography.page, fontWeight: "700" }}>History & enrichment</Text>
    <Text style={{ color: colors.textPrimary }}>All integrations are off until you opt in. Imported history and overrides stay in this local library; no credentials or secrets are stored in SQLite.</Text>
    {toggle("Last.fm read-only history", lastFm, setLastFm)}
    {lastFm && <><Text style={body}>Paste a portable export. This import makes no Last.fm network request and stores no credentials.</Text>
      <TextInput accessibilityLabel="Portable history JSON or CSV" multiline value={text} onChangeText={setText} style={[input, { minHeight: 120 }]} />
      {action("Import JSON", () => void importFile("json"))}{action("Import CSV", () => void importFile("csv"))}</>}
    {toggle("Foreground playback observation", observation, setObservation)}
    <Text style={body}>Foreground only; explicit room attribution required; no background service.</Text>
    {toggle("MusicBrainz release dates", musicBrainz, setMusicBrainz)}
    <Text accessibilityRole="header" style={body}>Release date coverage</Text>
    <Text style={body}>{loading ? "Loading coverage…" : coverageError ? "Release date coverage unavailable. Try again when the local library is available." : coverage ? `${coverage.knownOriginalDate} / ${coverage.totalAlbums} known original dates · ${coverage.unknownOriginalDate} unknown · ${coverage.overriddenCount} overridden · ${coverage.cachedNegativeOrAmbiguous} cached negative or ambiguous` : "No local album coverage available."}</Text>
    {coverageError && action("Retry coverage", () => setRetry(value => value + 1))}
    <Text style={body}>Enablement is opt-in; manual overrides are local. No provider request is made by this screen.</Text>
    <Text accessibilityRole="header" style={body}>Manual release-date override</Text>
    <ScrollView horizontal><View style={{ flexDirection: "row", gap: 8 }}>{albums.map(album => action(album.title, () => setSelected(album.id)))}</View></ScrollView>
    <TextInput accessibilityLabel="Release date" placeholder="YYYY, YYYY-MM, or YYYY-MM-DD" placeholderTextColor={colors.textSecondary} value={date} onChangeText={setDate} style={[input, { minHeight: 44 }]} />
    {action("Save release date", saveDate)}
    {!!result && <Text accessibilityLiveRegion="polite" style={body}>{result}</Text>}
    {!!error && <View accessibilityRole="alert"><Text style={body}>{error}</Text></View>}
  </ScrollView></SafeAreaView>;
}
