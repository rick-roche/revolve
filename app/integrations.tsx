import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState, Pressable, ScrollView, Text, TextInput, useColorScheme, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { openMobileLibrary } from "../src/application/mobile-library";
import { isDemoModeBlocked, isDemoModeInput } from "../src/routes/demo-mode";
import { radius, resolveColorScheme, spacing, theme, typography } from "../src/components/theme";

type Mode = "cached" | "demo";
type Library = ReturnType<typeof openMobileLibrary>;
type LibrarySession = { library: Library; active: boolean; pending: number; closeRequested: boolean };
type Continuation = NonNullable<Parameters<Library["syncLastFmHistory"]>[0]>["continuation"];
type PriorRecords = NonNullable<Parameters<Library["syncLastFmHistory"]>[0]>["priorRecords"];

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
  const [username, setUsername] = useState(""), [apiKey, setApiKey] = useState(""), [savedUsername, setSavedUsername] = useState("");
  const [syncStatus, setSyncStatus] = useState<ReturnType<Library["getLastFmSyncStatus"]>>();
  const [pendingEnrichment, setPendingEnrichment] = useState<number>();
  const [syncing, setSyncing] = useState(false), [enriching, setEnriching] = useState(false);
  const [progress, setProgress] = useState("");
  const [continuation, setContinuation] = useState<Continuation | undefined>(undefined);
  const [priorRecords, setPriorRecords] = useState<PriorRecords | undefined>(undefined);
  const [unmatchedSample, setUnmatchedSample] = useState<ReturnType<Library["listUnmatchedLastFmTracks"]>>([]);
  const [showUnmatched, setShowUnmatched] = useState(false);
  const abortRef = useRef<AbortController | undefined>(undefined);
  const abortActiveJobs = () => { abortRef.current?.abort(); };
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
      const preferences = lib.getIntegrationPreferences();
      setLastFm(preferences.lastFmEnabled); setMusicBrainz(preferences.musicBrainzEnabled); setObservation(preferences.observationEnabled);
      setSyncStatus(lib.getLastFmSyncStatus()); setPendingEnrichment(lib.getPendingEnrichmentCount());
      setSession(current);
      setAlbums(loadedAlbums);
      setCoverage(loadedCoverage);
      setLoading(false);
      current.pending += 1;
      void lib.loadLastFmCredentials().then(credentials => {
        if (current?.active && credentials) { setSavedUsername(credentials.username); setUsername(credentials.username); }
      }).catch(() => { if (current?.active) setError("Could not load saved Last.fm credentials."); }).finally(() => {
        if (!current) return;
        current.pending -= 1;
        if (current.closeRequested && current.pending === 0) current.library.close();
      });
    } catch {
      lib?.close();
      lib = undefined;
      setCoverageError(true);
      setLoading(false);
    }
    return () => {
      abortActiveJobs();
      if (current) { current.active = false; closeSession(current); }
      else lib?.close();
    };
  }, [mode, retry]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", nextState => { if (nextState !== "active") abortActiveJobs(); });
    return () => subscription.remove();
  }, []);
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  const themedButton = { minHeight: 48, justifyContent: "center" as const, padding: spacing.lg, backgroundColor: colors.surface, borderRadius: radius.sheet };
  const body = { color: colors.textPrimary };
  const input = { ...body, backgroundColor: colors.elevated, padding: 10 };
  const action = (label: string, fn: () => void) => <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} onPress={fn} style={themedButton}><Text style={{ color: colors.textPrimary }}>{label}</Text></Pressable>;
  const toggle = (label: string, value: boolean, update: (v: boolean) => void) => <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: value }} onPress={() => update(!value)} style={themedButton}><Text style={{ color: colors.textPrimary }}>{label}: {value ? "On" : "Off"}</Text></Pressable>;
  const setPreference = (key: "lastFmEnabled" | "musicBrainzEnabled" | "observationEnabled", value: boolean) => {
    const owner = session; if (!owner?.active) return;
    const next = { lastFmEnabled: lastFm, musicBrainzEnabled: musicBrainz, observationEnabled: observation, [key]: value };
    try { owner.library.setIntegrationPreferences(next); if (key === "lastFmEnabled") setLastFm(value); else if (key === "musicBrainzEnabled") setMusicBrainz(value); else setObservation(value); setError(""); }
    catch { setError("Could not save integration preferences."); }
  };
  const tracked = async <T,>(owner: LibrarySession, task: () => Promise<T>, done: (value: T) => void) => {
    owner.pending += 1;
    try { const value = await task(); if (owner.active) done(value); }
    catch { if (owner.active) setError("The integration request failed. Please try again."); }
    finally { owner.pending -= 1; if (owner.closeRequested && owner.pending === 0) owner.library.close(); }
  };
  const saveCredentials = () => { const owner = session; if (!owner?.active) return; void tracked(owner, () => owner.library.saveLastFmCredentials({ username: username.trim(), apiKey }), () => { setSavedUsername(username.trim()); setApiKey(""); setResult(`Credentials saved for ${username.trim()}.`); }); };
  const clearCredentials = () => { const owner = session; if (!owner?.active) return; void tracked(owner, () => owner.library.clearLastFmCredentials(), () => { setSavedUsername(""); setUsername(""); setApiKey(""); setResult("Last.fm credentials cleared."); }); };
  const sync = (resume: boolean) => {
    const owner = session; if (!owner?.active) return;
    const controller = new AbortController(); abortRef.current = controller; setSyncing(true);
    setResult("Syncing Last.fm…");
    void tracked(owner, async () => {
      let response = await owner.library.syncLastFmHistory({ signal: controller.signal, ...(resume && continuation ? { continuation, ...(priorRecords ? { priorRecords } : {}) } : {}) });
      while (response.status === "incomplete" && !controller.signal.aborted && owner.active) {
        setContinuation(response.continuation); setPriorRecords(response.priorRecords);
        setSyncStatus(owner.library.getLastFmSyncStatus());
        setResult(`Syncing Last.fm… page ${response.continuation.nextPage - 1} of ${response.continuation.totalPages} (${response.priorRecords.length} / ${response.continuation.total} scrobbles)…`);
        response = await owner.library.syncLastFmHistory({ signal: controller.signal, continuation: response.continuation, priorRecords: response.priorRecords });
      }
      return response;
    }, response => {
      setSyncStatus(owner.library.getLastFmSyncStatus());
      if (response.status === "incomplete") { setContinuation(response.continuation); setPriorRecords(response.priorRecords); setResult("Last.fm sync paused. Tap Continue Last.fm sync to resume."); }
      else if (response.status === "cancelled") setResult("Last.fm sync cancelled.");
      else { setContinuation(undefined); setPriorRecords(undefined); setResult(response.status === "complete" ? `Last.fm sync complete: imported ${response.imported}; matched ${response.matched}; unmatched ${response.unmatched}.` : response.status === "skipped" ? response.reason === "opt_in_required" ? "Enable Last.fm read-only history first." : "Save your Last.fm username and API key first." : response.message); }
      setSyncing(false); abortRef.current = undefined;
    }).then(() => { if (owner.active) setSyncing(false); });
  };
  const enrich = () => {
    const owner = session; if (!owner?.active) return;
    const controller = new AbortController(); abortRef.current = controller; setEnriching(true);
    setProgress("");
    void tracked(owner, async () => {
      let processed = 0;
      let response;
      do {
        response = await owner.library.enrichAlbumReleaseDates({
          maxItems: 25,
          signal: controller.signal,
          onProgress: value => setProgress(`Enriching ${processed + value.processed}: ${value.currentAlbum}…`),
        });
        processed += response.status === "completed" || response.status === "cancelled" ? response.processed : 0;
        const remaining = response.status === "skipped" ? 0 : response.remaining;
        setProgress(`Enriched ${processed} albums; ${remaining} pending.`);
      } while (response.status === "completed" && response.remaining > 0 && !controller.signal.aborted && owner.active);
      return response;
    }, response => {
      setResult(response.status === "cancelled" ? "MusicBrainz enrichment cancelled." : response.status === "skipped" ? "MusicBrainz enrichment skipped." : response.status === "failed" ? response.message : "MusicBrainz enrichment complete.");
      setEnriching(false); abortRef.current = undefined;
    }).then(() => { if (owner.active) { setEnriching(false); setCoverage(owner.library.getReleaseDateCoverage()); setPendingEnrichment(owner.library.getPendingEnrichmentCount()); } });
  };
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
    {toggle("Last.fm read-only history", lastFm, value => setPreference("lastFmEnabled", value))}
    {lastFm && <><Text style={body}>Opt-in read-only user.getRecentTracks requests use your username and API key. Credentials are stored in OS Secure Storage, never SQLite or backups.</Text>
      {mode === "demo" ? <Text style={body}>Live Last.fm sync and credential storage are disabled in demo mode.</Text> : <>
      <Text style={body}>Last.fm username</Text>
      <TextInput accessibilityLabel="Last.fm username" placeholder="Enter your Last.fm username" placeholderTextColor={colors.textSecondary} autoCapitalize="none" autoCorrect={false} value={username} onChangeText={setUsername} style={[input, { minHeight: 44 }]} />
      <Text style={body}>Last.fm API key</Text>
      <TextInput accessibilityLabel="Last.fm API key" placeholder="Enter your Last.fm API key" placeholderTextColor={colors.textSecondary} secureTextEntry autoCapitalize="none" autoCorrect={false} value={apiKey} onChangeText={setApiKey} style={[input, { minHeight: 44 }]} />
      {action("Save Last.fm credentials", saveCredentials)}{!!savedUsername && <><Text style={body}>Credentials saved for {savedUsername}.</Text>{action("Clear Last.fm credentials", clearCredentials)}</>}
       {!!syncStatus && (syncStatus.lastSyncedAt || syncStatus.totalObservations > 0) && <Text style={body}>{syncStatus.lastSyncedAt ? `Last full sync: ${syncStatus.lastSyncedAt} · ${syncStatus.matchedCount} matched in library · ${syncStatus.unmatchedCount} not in library (${syncStatus.totalObservations} total)` : `Sync incomplete · ${syncStatus.matchedCount} matched in library · ${syncStatus.unmatchedCount} not in library (${syncStatus.totalObservations} imported so far)`}</Text>}
       {!!syncStatus?.unmatchedCount && <><Text style={body}>Tracks not in library are scrobbles with no exact match in your local Sonos catalogue (for example streaming plays or different titles/editions). They are not errors and are kept for future matching.</Text>{action(showUnmatched ? "Hide unmatched sample" : "Show unmatched sample", () => { if (!showUnmatched && session?.active) setUnmatchedSample(session.library.listUnmatchedLastFmTracks(15)); setShowUnmatched(!showUnmatched); })}{showUnmatched && unmatchedSample.map((track, index) => <Text key={`${track.artist}-${track.track}-${index}`} style={body}>{track.artist} — {track.track}{track.album ? ` (${track.album})` : ""} · {track.plays} plays</Text>)}</>}
       {syncing && <Text accessibilityLiveRegion="polite" style={body}>Syncing Last.fm…</Text>}
      {syncing ? action("Cancel Last.fm sync", abortActiveJobs) : <>{continuation && action("Continue Last.fm sync", () => sync(true))}{action("Sync Last.fm now", () => sync(false))}</>}</>}
      <Text style={body}>Paste a portable export. This import makes no Last.fm network request.</Text>
      <TextInput accessibilityLabel="Portable history JSON or CSV" placeholder="Paste portable JSON or CSV history here" placeholderTextColor={colors.textSecondary} multiline value={text} onChangeText={setText} style={[input, { minHeight: 120 }]} />
      {action("Import JSON", () => void importFile("json"))}{action("Import CSV", () => void importFile("csv"))}</>}
    {toggle("Foreground playback observation", observation, value => setPreference("observationEnabled", value))}
    <Text style={body}>Foreground only; explicit room attribution required; no background service.</Text>
    {toggle("MusicBrainz release dates", musicBrainz, value => setPreference("musicBrainzEnabled", value))}
    {musicBrainz && <><Text style={body}>Opt-in lookup sends only artist and album titles to MusicBrainz, at no more than one request per second. No file paths, credentials, or listening history are sent.</Text>
      {pendingEnrichment !== undefined && <Text style={body}>{pendingEnrichment} albums pending lookup.</Text>}
      {mode === "demo" ? <Text style={body}>Live MusicBrainz enrichment is disabled in demo mode.</Text> : enriching ? <>{!!progress && <Text accessibilityLiveRegion="polite" style={body}>{progress}</Text>}{action("Cancel enrichment", abortActiveJobs)}</> : action("Enrich release dates", enrich)}</>}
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
