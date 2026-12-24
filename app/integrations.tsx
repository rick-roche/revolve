import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Pressable, ScrollView, Text, TextInput, useColorScheme, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import * as Linking from "expo-linking";
import { openMobileLibrary } from "../src/application/mobile-library";
import { runSyncJobExclusive } from "../src/application/sync-job-lock";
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

function incrementPending(session: LibrarySession) {
  session.pending += 1;
}

function decrementPending(session: LibrarySession) {
  session.pending -= 1;
}

function clampRatio(ratio: number | null): number | null {
  if (ratio === null || !Number.isFinite(ratio)) return null;
  return Math.max(0, Math.min(1, ratio));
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
  const [portableUrl, setPortableUrl] = useState("");
  const [screenError, setScreenError] = useState("");
  const [coverage, setCoverage] = useState<ReturnType<Library["getReleaseDateCoverage"]>>();
  const [labelCoverage, setLabelCoverage] = useState<ReturnType<Library["getLabelCoverage"]>>();
  const [pendingLabelEnrichment, setPendingLabelEnrichment] = useState<number>();
  const [lastFm, setLastFm] = useState(false);
  const [observation, setObservation] = useState(false);
  const [musicBrainz, setMusicBrainz] = useState(false);
  const [username, setUsername] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [savedUsername, setSavedUsername] = useState("");
  const [syncStatus, setSyncStatus] = useState<ReturnType<Library["getLastFmSyncStatus"]>>();
  const [pendingEnrichment, setPendingEnrichment] = useState<number>();
  const [syncing, setSyncing] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [lastFmProgress, setLastFmProgress] = useState("");
  const [lastFmProgressRatio, setLastFmProgressRatio] = useState<number | null>(null);
  const [lastFmMessage, setLastFmMessage] = useState("");
  const [lastFmError, setLastFmError] = useState("");
  const [portableMessage, setPortableMessage] = useState("");
  const [portableError, setPortableError] = useState("");
  const [musicBrainzProgress, setMusicBrainzProgress] = useState("");
  const [musicBrainzProgressRatio, setMusicBrainzProgressRatio] = useState<number | null>(null);
  const [musicBrainzMessage, setMusicBrainzMessage] = useState("");
  const [musicBrainzError, setMusicBrainzError] = useState("");
  const [overrideMessage, setOverrideMessage] = useState("");
  const [overrideError, setOverrideError] = useState("");
  const [continuation, setContinuation] = useState<Continuation | undefined>(undefined);
  const [priorRecords, setPriorRecords] = useState<PriorRecords | undefined>(undefined);
  const [unmatchedSample, setUnmatchedSample] = useState<ReturnType<Library["listUnmatchedLastFmTracks"]>>([]);
  const [showUnmatched, setShowUnmatched] = useState(false);

  const lastFmAbortRef = useRef<AbortController | undefined>(undefined);
  const musicBrainzAbortRef = useRef<AbortController | undefined>(undefined);
  const abortAllJobs = () => {
    lastFmAbortRef.current?.abort();
    musicBrainzAbortRef.current?.abort();
  };

  useEffect(() => {
    let lib: Library | undefined;
    let current: LibrarySession | undefined;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setLoading(true);
    setCoverageError(false);
    setSession(undefined);
    setAlbums([]);
    setCoverage(undefined);
    setScreenError("");
    setLastFmMessage("");
    setLastFmError("");
    setLastFmProgress("");
    setLastFmProgressRatio(null);
    setPortableMessage("");
    setPortableError("");
    setMusicBrainzMessage("");
    setMusicBrainzError("");
    setMusicBrainzProgress("");
    setMusicBrainzProgressRatio(null);
    setOverrideMessage("");
    setOverrideError("");
    try {
      lib = openMobileLibrary(mode === "demo" ? "demo" : "sonos");
      const loadedAlbums = lib.queries.listAlbums(0, 500).items;
      const loadedCoverage = lib.getReleaseDateCoverage();
      const loadedLabelCoverage = lib.getLabelCoverage();
      current = { library: lib, active: true, pending: 0, closeRequested: false };
      const preferences = lib.getIntegrationPreferences();
      setLastFm(preferences.lastFmEnabled);
      setMusicBrainz(preferences.musicBrainzEnabled);
      setObservation(preferences.observationEnabled);
      const loadedSyncStatus = lib.getLastFmSyncStatus();
      setSyncStatus(loadedSyncStatus);
      setContinuation(loadedSyncStatus.continuation ?? undefined);
      setPriorRecords(undefined);
      setPendingEnrichment(lib.getPendingEnrichmentCount());
      setSession(current);
      setAlbums(loadedAlbums);
      setCoverage(loadedCoverage);
      setLabelCoverage(loadedLabelCoverage);
      setPendingLabelEnrichment(lib.getPendingLabelEnrichmentCount());
      setLoading(false);
      current.pending += 1;
      void lib.loadLastFmCredentials().then(credentials => {
        if (current?.active && credentials) {
          setSavedUsername(credentials.username);
          setUsername(credentials.username);
        }
      }).catch(() => {
        if (current?.active) setLastFmError("Could not load saved Last.fm credentials.");
      }).finally(() => {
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
    });
    return () => {
      cancelled = true;
      abortAllJobs();
      if (current) {
        current.active = false;
        closeSession(current);
      } else {
        lib?.close();
      }
    };
  }, [mode, retry]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", nextState => {
      if (nextState !== "active") abortAllJobs();
    });
    return () => subscription?.remove();
  }, []);

  const colors = theme[resolveColorScheme("system", useColorScheme())];

  const cardStyle = {
    backgroundColor: colors.surface,
    borderRadius: radius.sheet,
    borderWidth: 1,
    borderColor: colors.hairline,
    padding: spacing.lg,
    gap: spacing.md,
  };
  const subSectionDivider = { height: 1, backgroundColor: colors.hairline, marginVertical: spacing.xs };
  const primaryButton = {
    minHeight: 48,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.accent,
    borderRadius: radius.control,
  };
  const secondaryButton = {
    minHeight: 44,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: radius.control,
  };
  const dangerButton = {
    minHeight: 44,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.error,
    borderRadius: radius.control,
  };
  const secondaryText = { color: colors.textSecondary, fontSize: typography.secondary, lineHeight: 19 };
  const captionText = { color: colors.textSecondary, fontSize: typography.caption, lineHeight: 17 };
  const labelText = { color: colors.textPrimary, fontSize: typography.secondary, fontWeight: "600" as const };
  const input = {
    color: colors.textPrimary,
    fontSize: typography.body,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: radius.control,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  };

  const renderButton = (label: string, fn: () => void, variant: "primary" | "secondary" | "danger" = "secondary", flex?: boolean) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => fn()}
      style={[
        variant === "primary" ? primaryButton : variant === "danger" ? dangerButton : secondaryButton,
        flex ? { flex: 1 } : undefined,
      ]}
    >
      <Text
        style={{
          color: variant === "primary" ? colors.onAccent : variant === "danger" ? colors.error : colors.textPrimary,
          fontSize: typography.secondary,
          fontWeight: variant === "primary" ? "700" : "600",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );

  const renderPill = (label: string, active = false) => (
    <View
      style={{
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: radius.pill,
        backgroundColor: active ? colors.accent : colors.raised,
        borderWidth: active ? 0 : 1,
        borderColor: colors.hairline,
      }}
    >
      <Text style={{ color: active ? colors.onAccent : colors.textSecondary, fontSize: typography.caption, fontWeight: "600" }}>
        {label}
      </Text>
    </View>
  );

  const renderToggle = (label: string, value: boolean, update: (v: boolean) => void) => (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      onPress={() => update(!value)}
      style={{
        minHeight: 48,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        backgroundColor: colors.raised,
        borderRadius: radius.control,
        borderWidth: 1,
        borderColor: colors.hairline,
        gap: spacing.sm,
      }}
    >
      <Text style={{ color: colors.textPrimary, fontSize: typography.body, fontWeight: "600", flex: 1 }}>{label}</Text>
      {renderPill(value ? "On" : "Off", value)}
    </Pressable>
  );

  const renderProgressBar = (ratio: number | null) => {
    const clamped = clampRatio(ratio);
    if (clamped === null) return null;
    return (
      <View style={{ height: 6, borderRadius: radius.pill, backgroundColor: colors.hairline, overflow: "hidden" }}>
        <View style={{ height: "100%", width: `${Math.round(clamped * 100)}%`, backgroundColor: colors.accent, borderRadius: radius.pill }} />
      </View>
    );
  };

  const renderInlineAlert = (message: string) => (
    <View
      accessibilityRole="alert"
      style={{
        padding: spacing.md,
        borderRadius: radius.control,
        backgroundColor: colors.raised,
        borderWidth: 1,
        borderColor: colors.error,
      }}
    >
      <Text style={{ color: colors.error, fontSize: typography.secondary, lineHeight: 19 }}>{message}</Text>
    </View>
  );

  const renderInlineMessage = (message: string) => (
    <View
      style={{
        padding: spacing.md,
        borderRadius: radius.control,
        backgroundColor: colors.raised,
        borderWidth: 1,
        borderColor: colors.hairline,
      }}
    >
      <Text accessibilityLiveRegion="polite" style={secondaryText}>{message}</Text>
    </View>
  );

  const setPreference = (key: "lastFmEnabled" | "musicBrainzEnabled" | "observationEnabled", value: boolean) => {
    const owner = session;
    if (!owner?.active) return;
    const next = { lastFmEnabled: lastFm, musicBrainzEnabled: musicBrainz, observationEnabled: observation, [key]: value };
    try {
      owner.library.setIntegrationPreferences(next);
      if (key === "lastFmEnabled") setLastFm(value);
      else if (key === "musicBrainzEnabled") setMusicBrainz(value);
      else setObservation(value);
      setScreenError("");
    } catch {
      setScreenError("Could not save integration preferences.");
    }
  };

  const tracked = async <T,>(
    owner: LibrarySession,
    task: () => Promise<T>,
    done: (value: T) => void,
    onError: (message: string) => void,
  ) => {
    incrementPending(owner);
    try {
      const value = await task();
      if (owner.active) done(value);
    } catch {
      if (owner.active) onError("The integration request failed. Please try again.");
    } finally {
      decrementPending(owner);
      if (owner.closeRequested && owner.pending === 0) owner.library.close();
    }
  };

  const saveCredentials = () => {
    const owner = session;
    if (!owner?.active) return;
    setLastFmError("");
    const trimmedUser = username.trim();
    void tracked(
      owner,
      () => owner.library.saveLastFmCredentials({ username: trimmedUser, apiKey }),
      () => {
        setSavedUsername(trimmedUser);
        setApiKey("");
        setLastFmMessage(`Credentials saved for ${trimmedUser}.`);
      },
      setLastFmError,
    );
  };

  const clearCredentials = () => {
    const owner = session;
    if (!owner?.active) return;
    setLastFmError("");
    void tracked(
      owner,
      () => owner.library.clearLastFmCredentials(),
      () => {
        setSavedUsername("");
        setUsername("");
        setApiKey("");
        setLastFmMessage("Last.fm credentials cleared.");
      },
      setLastFmError,
    );
  };

  const sync = (resume: boolean) => {
    const owner = session;
    if (!owner?.active || syncing || lastFmAbortRef.current) return;
    const controller = new AbortController();
    lastFmAbortRef.current = controller;
    setSyncing(true);
    setLastFmError("");
    setLastFmMessage("");
    setLastFmProgress("Syncing Last.fm…");
    setLastFmProgressRatio(null);
    void runSyncJobExclusive("lastfm", () => tracked(
      owner,
      async () => {
        let response = await owner.library.syncLastFmHistory({
          signal: controller.signal,
          ...(resume && continuation ? { continuation, ...(priorRecords ? { priorRecords } : {}) } : {}),
        });
        while (response.status === "incomplete" && !controller.signal.aborted && owner.active) {
          setContinuation(response.continuation);
          setPriorRecords(response.priorRecords);
          setSyncStatus(owner.library.getLastFmSyncStatus());
          const completedPages = response.continuation.nextPage - 1;
          const totalPages = response.continuation.totalPages;
          const fetchedCount = response.priorRecords.length;
          const totalCount = response.continuation.total;
          setLastFmProgress(`Syncing Last.fm… page ${completedPages} of ${totalPages} (${fetchedCount} / ${totalCount} scrobbles)…`);
          setLastFmProgressRatio(totalCount > 0 ? fetchedCount / totalCount : totalPages > 0 ? completedPages / totalPages : null);
          response = await owner.library.syncLastFmHistory({
            signal: controller.signal,
            continuation: response.continuation,
            priorRecords: response.priorRecords,
          });
        }
        return response;
      },
      response => {
        setSyncStatus(owner.library.getLastFmSyncStatus());
        setLastFmProgress("");
        setLastFmProgressRatio(null);
        if (response.status === "incomplete") {
          setContinuation(response.continuation);
          setPriorRecords(response.priorRecords);
          setLastFmMessage("Last.fm sync paused. Tap Continue Last.fm sync to resume.");
        } else if (response.status === "cancelled") {
          setLastFmMessage("Last.fm sync cancelled.");
        } else if (response.status === "failed") {
          if (response.code !== "rate-limited" && response.code !== "temporary-unavailable") {
            setContinuation(undefined);
            setPriorRecords(undefined);
          }
          setLastFmError(response.message);
        } else {
          setContinuation(undefined);
          setPriorRecords(undefined);
          setLastFmMessage(
            response.status === "complete"
              ? `Last.fm sync complete: imported ${response.imported}; matched ${response.matched}; unmatched ${response.unmatched}.`
              : response.reason === "opt_in_required"
                ? "Enable Last.fm read-only history first."
                : "Save your Last.fm username and API key first.",
          );
        }
      },
      message => {
        setLastFmProgress("");
        setLastFmProgressRatio(null);
        setLastFmError(message);
      },
    )).then(started => {
      if (lastFmAbortRef.current === controller) lastFmAbortRef.current = undefined;
      if (owner.active) {
        setSyncing(false);
        if (!started) setLastFmError("A Last.fm sync is already running. Try again when it finishes.");
      }
    });
  };

  const enrich = () => {
    const owner = session;
    if (!owner?.active || enriching || musicBrainzAbortRef.current) return;
    const controller = new AbortController();
    musicBrainzAbortRef.current = controller;
    setEnriching(true);
    setMusicBrainzError("");
    setMusicBrainzMessage("");
    setMusicBrainzProgress("Starting MusicBrainz enrichment…");
    setMusicBrainzProgressRatio(null);
    const initialDatePending = pendingEnrichment ?? 0;
    const initialLabelPending = pendingLabelEnrichment ?? 0;
    void runSyncJobExclusive("musicbrainz", () => tracked(
      owner,
      async () => {
        let dateProcessed = 0;
        let dateResponse;
        while (initialDatePending > 0) {
          dateResponse = await owner.library.enrichAlbumReleaseDates({
            maxItems: 25,
            signal: controller.signal,
            onProgress: value => {
              const currentCount = dateProcessed + value.processed;
              const total = Math.max(initialDatePending + initialLabelPending, currentCount + initialLabelPending, value.total + initialLabelPending);
              setMusicBrainzProgress(`Release dates: ${currentCount}: ${value.currentAlbum}…`);
              setMusicBrainzProgressRatio(total > 0 ? currentCount / total : null);
              setCoverage(owner.library.getReleaseDateCoverage());
              setPendingEnrichment(owner.library.getPendingEnrichmentCount());
            },
          });
          dateProcessed += dateResponse.status === "completed" || dateResponse.status === "cancelled" ? dateResponse.processed : 0;
          const dateRemaining = dateResponse.status === "skipped" ? 0 : dateResponse.remaining;
          const total = Math.max(initialDatePending + initialLabelPending, dateProcessed + dateRemaining + initialLabelPending);
          setMusicBrainzProgress(`Release dates: ${dateProcessed} processed; ${dateRemaining} pending.`);
          setMusicBrainzProgressRatio(total > 0 ? dateProcessed / total : null);
          setCoverage(owner.library.getReleaseDateCoverage());
          setPendingEnrichment(owner.library.getPendingEnrichmentCount());
          if (dateResponse.status !== "completed" || dateResponse.remaining <= 0 || dateResponse.processed === 0 || controller.signal.aborted || !owner.active) break;
        }
        if (initialDatePending > 0 && !dateResponse) {
          throw new Error("Release-date enrichment did not produce a result.");
        }
        if (dateResponse?.status === "failed" || dateResponse?.status === "cancelled") {
          return dateResponse;
        }

        let labelProcessed = 0;
        let labelResponse;
        do {
          labelResponse = await owner.library.enrichAlbumLabels({
            maxItems: 25,
            signal: controller.signal,
            onProgress: value => {
              const currentCount = labelProcessed + value.processed;
              const total = Math.max(initialDatePending + initialLabelPending, dateProcessed + currentCount + value.total);
              setMusicBrainzProgress(`Record labels: ${currentCount}: ${value.currentAlbum}…`);
              setMusicBrainzProgressRatio(total > 0 ? (dateProcessed + currentCount) / total : null);
              setLabelCoverage(owner.library.getLabelCoverage());
              setPendingLabelEnrichment(owner.library.getPendingLabelEnrichmentCount());
            },
          });
          labelProcessed += labelResponse.status === "completed" || labelResponse.status === "cancelled" ? labelResponse.processed : 0;
          const labelRemaining = labelResponse.status === "skipped" ? 0 : labelResponse.remaining;
          const total = Math.max(initialDatePending + initialLabelPending, dateProcessed + labelProcessed + labelRemaining);
          setMusicBrainzProgress(`Record labels: ${labelProcessed} processed; ${labelRemaining} pending.`);
          setMusicBrainzProgressRatio(total > 0 ? (dateProcessed + labelProcessed) / total : null);
          setLabelCoverage(owner.library.getLabelCoverage());
          setPendingLabelEnrichment(owner.library.getPendingLabelEnrichmentCount());
        } while (labelResponse.status === "completed" && labelResponse.remaining > 0 && labelResponse.processed > 0 && !controller.signal.aborted && owner.active);
        return labelResponse;
      },
      response => {
        setMusicBrainzProgress("");
        setMusicBrainzProgressRatio(null);
        if (response.status === "failed") {
          setMusicBrainzError(response.message);
        } else {
          setMusicBrainzMessage(
            response.status === "cancelled"
              ? "MusicBrainz enrichment cancelled."
              : response.status === "skipped"
                ? "MusicBrainz enrichment skipped."
                : "MusicBrainz enrichment complete.",
          );
        }
      },
      message => {
        setMusicBrainzProgress("");
        setMusicBrainzProgressRatio(null);
        setMusicBrainzError(message);
      },
    )).then(started => {
      if (musicBrainzAbortRef.current === controller) musicBrainzAbortRef.current = undefined;
      if (owner.active) {
        setEnriching(false);
        setCoverage(owner.library.getReleaseDateCoverage());
        setLabelCoverage(owner.library.getLabelCoverage());
        setPendingLabelEnrichment(owner.library.getPendingLabelEnrichmentCount());
        setPendingEnrichment(owner.library.getPendingEnrichmentCount());
        if (!started) setMusicBrainzError("MusicBrainz enrichment is already running. Try again when it finishes.");
      }
    });
  };

  const importFile = async (format: "json" | "csv", contents: string) => {
    const owner = session;
    if (!owner?.active) {
      setPortableError("Local library is not ready.");
      return;
    }
    setPortableError("");
    incrementPending(owner);
    try {
      const counts = await owner.library.importPortableHistory(format, contents);
      if (owner.active) {
        setPortableMessage(`Imported ${counts.imported}; matched ${counts.matched}; unmatched ${counts.unmatched}.`);
        setPortableError("");
      }
    } catch (e) {
      if (owner.active) setPortableError(e instanceof Error ? e.message : "Could not import history.");
    } finally {
      decrementPending(owner);
      if (owner.closeRequested && owner.pending === 0) owner.library.close();
    }
  };

  const choosePortableFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: ["text/csv", "application/json", "text/plain"], copyToCacheDirectory: true });
      if (result.canceled) return;
      const file = new File(result.assets[0]!.uri);
      if (file.size > 10_000_000) throw new Error("Portable history files must be 10 MB or smaller.");
      const contents = await file.text();
      const name = result.assets[0]!.name.toLowerCase();
      await importFile(name.endsWith(".csv") ? "csv" : "json", contents);
    } catch (e) {
      setPortableError(e instanceof Error ? e.message : "Could not read the selected file.");
    }
  };

  const importPortableUrl = async () => {
    let parsed: URL;
    try { parsed = new URL(portableUrl.trim()); } catch { setPortableError("Enter a valid HTTPS URL."); return; }
    if (parsed.protocol !== "https:") { setPortableError("Only HTTPS URLs are allowed."); return; }
    setPortableError("");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const response = await fetch(parsed.toString(), { signal: controller.signal, redirect: "error" });
      if (!response.ok) throw new Error(`Download failed (${response.status}).`);
      const length = Number(response.headers.get("content-length"));
      if (Number.isFinite(length) && length > 10_000_000) throw new Error("Portable history downloads must be 10 MB or smaller.");
      let contents: string;
      if (response.body?.getReader) {
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let bytesRead = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            bytesRead += value.byteLength;
            if (bytesRead > 10_000_000) {
              await reader.cancel();
              throw new Error("Portable history downloads must be 10 MB or smaller.");
            }
            chunks.push(value);
          }
        } finally {
          reader.releaseLock();
        }
        const bytes = new Uint8Array(bytesRead);
        let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
        contents = new TextDecoder().decode(bytes);
      } else {
        contents = await response.text();
        if (new TextEncoder().encode(contents).length > 10_000_000) throw new Error("Portable history downloads must be 10 MB or smaller.");
      }
      await importFile(parsed.pathname.toLowerCase().endsWith(".csv") ? "csv" : "json", contents);
    } catch (e) {
      setPortableError(e instanceof Error ? e.message : "Could not download portable history.");
    } finally { clearTimeout(timeout); }
  };

  const saveDate = () => {
    try {
      if (!session?.active || !selected) throw new Error("Choose an album first.");
      session.library.setManualReleaseDateOverride(selected, date);
      setCoverage(session.library.getReleaseDateCoverage());
      setPendingEnrichment(session.library.getPendingEnrichmentCount());
      setOverrideMessage("Release date override saved.");
      setOverrideError("");
    } catch (e) {
      setOverrideError(e instanceof Error ? e.message : "Could not save release date.");
    }
  };

  const lastFmPill = !lastFm
    ? { label: "Off", active: false }
    : syncing
      ? { label: "Syncing…", active: true }
      : !savedUsername && mode !== "demo"
        ? { label: "Needs key", active: false }
        : continuation
          ? { label: "Paused", active: false }
          : syncStatus?.lastSyncedAt
            ? { label: "Synced", active: false }
            : { label: "Ready", active: false };

  const musicBrainzPill = !musicBrainz
    ? { label: "Off", active: false }
    : enriching
      ? { label: "Enriching…", active: true }
      : pendingEnrichment === 0 && pendingLabelEnrichment === 0
        ? { label: "All checked", active: false }
        : pendingEnrichment !== undefined || pendingLabelEnrichment !== undefined
          ? { label: `${(pendingEnrichment ?? 0) + (pendingLabelEnrichment ?? 0)} pending`, active: false }
          : { label: "Ready", active: false };

  const coverageRatio = coverage && coverage.totalAlbums > 0 ? coverage.knownOriginalDate / coverage.totalAlbums : null;
  const labelCoverageRatio = labelCoverage && labelCoverage.totalAlbums > 0 ? labelCoverage.knownLabel / labelCoverage.totalAlbums : null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.lg }}>
        <View style={{ gap: spacing.sm }}>
          <View style={{ alignSelf: "flex-start" }}>
            {renderButton("Back", () => (router.canGoBack() ? router.back() : router.replace("/settings")), "secondary")}
          </View>
          <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typography.page, fontWeight: "700" }}>
            History & enrichment
          </Text>
          <Text style={secondaryText}>
            All integrations are off until you opt in. Imported history and overrides stay in this local library; no credentials or secrets are stored in SQLite.
          </Text>
        </View>

        {!!screenError && renderInlineAlert(screenError)}

        {/* Last.fm Card */}
        <View style={cardStyle}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm }}>
            <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typography.section, fontWeight: "700" }}>
              Last.fm
            </Text>
            {renderPill(lastFmPill.label, lastFmPill.active)}
          </View>

          {renderToggle("Last.fm read-only history", lastFm, value => setPreference("lastFmEnabled", value))}

          {lastFm && (
            <View style={{ gap: spacing.md }}>
              <Text style={captionText}>
                Opt-in read-only user.getRecentTracks requests use your username and API key. Credentials are stored in OS Secure Storage, never SQLite or backups.
              </Text>

              {mode === "demo" ? (
                <Text style={secondaryText}>Live Last.fm sync and credential storage are disabled in demo mode.</Text>
              ) : (
                <>
                  {/* Status & Sync Controls — right at the top of the Last.fm card */}
                  {!!syncStatus && (syncStatus.lastSyncedAt || syncStatus.updatedAt || syncStatus.status || syncStatus.totalObservations > 0) && (
                    <View style={{ padding: spacing.md, borderRadius: radius.control, backgroundColor: colors.raised, gap: spacing.sm }}>
                      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: spacing.sm }}>
                        <View style={{ flex: 1 }}>
                          <Text style={{ color: colors.textPrimary, fontSize: typography.section, fontWeight: "700" }}>{syncStatus.matchedCount}</Text>
                          <Text style={captionText}>Matched</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={{ color: colors.textPrimary, fontSize: typography.section, fontWeight: "700" }}>{syncStatus.unmatchedCount}</Text>
                          <Text style={captionText}>Not in library</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={{ color: colors.textPrimary, fontSize: typography.section, fontWeight: "700" }}>{syncStatus.totalObservations}</Text>
                          <Text style={captionText}>Total</Text>
                        </View>
                      </View>
                      {!!syncStatus.portableObservations && <Text style={captionText}>{syncStatus.portableObservations} portable file-import observations</Text>}
                      <Text style={captionText}>
                        {syncStatus.lastSyncedAt
                          ? `Last full sync: ${syncStatus.lastSyncedAt} · ${syncStatus.matchedCount} matched in library · ${syncStatus.unmatchedCount} not in library (${syncStatus.totalObservations} total)`
                          : continuation
                            ? `Sync paused at page ${continuation.nextPage - 1} of ${continuation.totalPages} · ${syncStatus.matchedCount} matched in library · ${syncStatus.unmatchedCount} not in library (${syncStatus.totalObservations} imported so far)`
                            : `Sync ${syncStatus.status ?? "incomplete"} · ${syncStatus.matchedCount} matched in library · ${syncStatus.unmatchedCount} not in library (${syncStatus.totalObservations} imported so far)`}
                      </Text>
                      {!!syncStatus.updatedAt && (
                        <Text style={captionText}>Last recorded attempt: {syncStatus.updatedAt}</Text>
                      )}
                    </View>
                  )}

                  {syncing && (
                    <View style={{ padding: spacing.md, borderRadius: radius.control, backgroundColor: colors.raised, gap: spacing.sm }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
                        <ActivityIndicator size="small" color={colors.accent} />
                        <Text accessibilityLiveRegion="polite" style={[secondaryText, { flex: 1, color: colors.textPrimary }]}>
                          {lastFmProgress || "Syncing Last.fm…"}
                        </Text>
                      </View>
                      {renderProgressBar(lastFmProgressRatio)}
                    </View>
                  )}

                  {!!lastFmMessage && !syncing && renderInlineMessage(lastFmMessage)}
                  {!!lastFmError && renderInlineAlert(lastFmError)}

                  {syncing ? (
                    <Pressable accessibilityRole="button" accessibilityLabel="Cancel Last.fm sync" onPress={() => { lastFmAbortRef.current?.abort(); }} style={dangerButton}><Text style={{ color: colors.error, fontSize: typography.secondary, fontWeight: "600" }}>Cancel Last.fm sync</Text></Pressable>
                  ) : (
                    <View style={{ gap: spacing.sm }}>
                      {continuation && <Pressable accessibilityRole="button" accessibilityLabel="Continue Last.fm sync" onPress={() => sync(true)} style={primaryButton}><Text style={{ color: colors.onAccent, fontSize: typography.secondary, fontWeight: "700" }}>Continue Last.fm sync</Text></Pressable>}
                      <Pressable accessibilityRole="button" accessibilityLabel="Sync Last.fm now" onPress={() => sync(false)} style={continuation ? secondaryButton : primaryButton}><Text style={{ color: continuation ? colors.textPrimary : colors.onAccent, fontSize: typography.secondary, fontWeight: continuation ? "600" : "700" }}>Sync Last.fm now</Text></Pressable>
                    </View>
                  )}

                  {!!syncStatus?.unmatchedCount && (
                    <View style={{ gap: spacing.sm }}>
                      <Text style={captionText}>
                        Tracks not in library are scrobbles with no exact match in your local Sonos catalogue (for example streaming plays or different titles/editions). They are not errors and are kept for future matching.
                      </Text>
                      {renderButton(showUnmatched ? "Hide unmatched sample" : "Show unmatched sample", () => {
                        if (!showUnmatched && session?.active) setUnmatchedSample(session.library.listUnmatchedLastFmTracks(15));
                        setShowUnmatched(!showUnmatched);
                      })}
                      {showUnmatched && (
                        <View style={{ padding: spacing.md, borderRadius: radius.control, backgroundColor: colors.raised, gap: spacing.xs }}>
                          {unmatchedSample.map((track, index) => (
                            <Text key={`${track.artist}-${track.track}-${index}`} style={captionText}>
                              {track.artist} — {track.track}{track.album ? ` (${track.album})` : ""} · {track.plays} plays
                            </Text>
                          ))}
                        </View>
                      )}
                    </View>
                  )}

                  <View style={subSectionDivider} />

                  {/* Credentials sub-section */}
                  <View style={{ gap: spacing.sm }}>
                    <Text style={labelText}>Credentials</Text>
                    {!!savedUsername && <Text style={secondaryText}>Credentials saved for {savedUsername}.</Text>}
                    <Text style={captionText}>Last.fm username</Text>
                    <TextInput
                      accessibilityLabel="Last.fm username"
                      placeholder="Enter your Last.fm username"
                      placeholderTextColor={colors.textSecondary}
                      autoCapitalize="none"
                      autoCorrect={false}
                      value={username}
                      onChangeText={setUsername}
                      style={[input, { minHeight: 44 }]}
                    />
                    <Text style={captionText}>Last.fm API key</Text>
                    <TextInput
                      accessibilityLabel="Last.fm API key"
                      placeholder="Enter your Last.fm API key"
                      placeholderTextColor={colors.textSecondary}
                      secureTextEntry
                      autoCapitalize="none"
                      autoCorrect={false}
                      value={apiKey}
                      onChangeText={setApiKey}
                      style={[input, { minHeight: 44 }]}
                    />
                    <View style={{ flexDirection: "row", gap: spacing.sm }}>
                      {renderButton("Save Last.fm credentials", saveCredentials, savedUsername ? "secondary" : "primary", true)}
                      {!!savedUsername && renderButton("Clear Last.fm credentials", clearCredentials, "secondary", true)}
                    </View>
                  </View>
                </>
              )}

              <View style={subSectionDivider} />

              {/* Offline portable import sub-section */}
              <View style={{ gap: spacing.sm }}>
                <Text style={labelText}>Offline portable import</Text>
                <Text style={captionText}>Import a portable history file or download one from an HTTPS URL. This import makes no Last.fm network request.</Text>
                <Text style={captionText}>JSON and CSV format: https://github.com/rick-roche/revolve/blob/main/docs/portable-history-import.md</Text>
                {renderButton("Choose history file", () => void choosePortableFile())}
                <TextInput accessibilityLabel="Portable history HTTPS URL" placeholder="https://example.com/history.json" placeholderTextColor={colors.textSecondary} autoCapitalize="none" autoCorrect={false} value={portableUrl} onChangeText={setPortableUrl} style={[input, { minHeight: 44 }]} />
                {renderButton("Import from HTTPS URL", () => void importPortableUrl())}
                {renderButton("Open portable format documentation", () => void Linking.openURL("https://github.com/rick-roche/revolve/blob/main/docs/portable-history-import.md"))}
                {!!portableMessage && renderInlineMessage(portableMessage)}
                {!!portableError && renderInlineAlert(portableError)}
              </View>
            </View>
          )}
        </View>

        {/* MusicBrainz & Release Dates Card */}
        <View style={cardStyle}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm }}>
            <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typography.section, fontWeight: "700" }}>
              MusicBrainz
            </Text>
            {renderPill(musicBrainzPill.label, musicBrainzPill.active)}
          </View>

          {renderToggle("MusicBrainz album data", musicBrainz, value => setPreference("musicBrainzEnabled", value))}

          {/* Coverage */}
          <View style={{ padding: spacing.md, borderRadius: radius.control, backgroundColor: colors.raised, gap: spacing.sm }}>
            <Text accessibilityRole="header" style={labelText}>Release date coverage</Text>
            {renderProgressBar(coverageRatio)}
            <Text style={secondaryText}>
              {loading
                ? "Loading coverage…"
                : coverageError
                  ? "Release date coverage unavailable. Try again when the local library is available."
                  : coverage
                    ? `${coverage.knownOriginalDate} / ${coverage.totalAlbums} known original dates · ${coverage.unknownOriginalDate} unknown · ${coverage.overriddenCount} overridden · ${coverage.cachedNegativeOrAmbiguous} cached negative or ambiguous`
                    : "No local album coverage available."}
            </Text>
            {coverageError && renderButton("Retry coverage", () => setRetry(value => value + 1), "secondary")}
          </View>

          <View style={{ padding: spacing.md, borderRadius: radius.control, backgroundColor: colors.raised, gap: spacing.sm }}>
            <Text accessibilityRole="header" style={labelText}>Record label coverage</Text>
            {renderProgressBar(labelCoverageRatio)}
            <Text style={secondaryText}>
              {loading ? "Loading label coverage…" : coverageError ? "Record label coverage unavailable." : labelCoverage
                ? `${labelCoverage.knownLabel} / ${labelCoverage.totalAlbums} known labels · ${labelCoverage.unknownLabel} unknown · ${labelCoverage.overriddenCount} overridden · ${labelCoverage.cachedNegativeOrAmbiguous} cached negative or ambiguous`
                : "No local record label coverage available."}
            </Text>
          </View>

          {musicBrainz && (
            <View style={{ gap: spacing.md }}>
              <Text style={captionText}>
                Opt-in lookup sends only artist and album titles to MusicBrainz, at no more than one request per second. No file paths, credentials, or listening history are sent.
              </Text>
              <Text style={secondaryText}>{pendingEnrichment ?? 0} release dates · {pendingLabelEnrichment ?? 0} record labels pending lookup.</Text>
              <Text style={captionText}>Enrichment runs only when requested while this screen is open; no background sync is scheduled.</Text>

              {mode === "demo" ? (
                <Text style={secondaryText}>Live MusicBrainz enrichment is disabled in demo mode.</Text>
              ) : (
                <>
                  {enriching && (
                    <View style={{ padding: spacing.md, borderRadius: radius.control, backgroundColor: colors.raised, gap: spacing.sm }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
                        <ActivityIndicator size="small" color={colors.accent} />
                        <Text accessibilityLiveRegion="polite" style={[secondaryText, { flex: 1, color: colors.textPrimary }]}>
                          {musicBrainzProgress || "Enriching album data…"}
                        </Text>
                      </View>
                      {renderProgressBar(musicBrainzProgressRatio)}
                    </View>
                  )}

                  {!!musicBrainzMessage && !enriching && renderInlineMessage(musicBrainzMessage)}
                  {!!musicBrainzError && renderInlineAlert(musicBrainzError)}

                  {enriching
                    ? <Pressable accessibilityRole="button" accessibilityLabel="Cancel enrichment" onPress={() => { musicBrainzAbortRef.current?.abort(); }} style={dangerButton}><Text style={{ color: colors.error, fontSize: typography.secondary, fontWeight: "600" }}>Cancel enrichment</Text></Pressable>
                    : <Pressable accessibilityRole="button" accessibilityLabel="Enrich album data" onPress={() => enrich()} style={primaryButton}><Text style={{ color: colors.onAccent, fontSize: typography.secondary, fontWeight: "700" }}>Enrich album data</Text></Pressable>}
                </>
              )}
            </View>
          )}

          <Text style={captionText}>
            Opening this screen makes no provider request; enrichment runs only in the foreground when you tap Enrich album data.
          </Text>

          <View style={subSectionDivider} />

          {/* Manual release-date override */}
          <View style={{ gap: spacing.sm }}>
            <Text accessibilityRole="header" style={labelText}>Manual release-date override</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ flexDirection: "row", gap: spacing.sm }}>
                {albums.map(album => {
                  const isSelected = selected === album.id;
                  return (
                    <Pressable
                      key={album.id}
                      accessibilityRole="button"
                      accessibilityLabel={album.title}
                      accessibilityState={{ selected: isSelected }}
                      onPress={() => setSelected(album.id)}
                      style={{
                        minHeight: 44,
                        justifyContent: "center",
                        paddingHorizontal: spacing.md,
                        paddingVertical: spacing.sm,
                        borderRadius: radius.pill,
                        backgroundColor: isSelected ? colors.accent : colors.raised,
                        borderWidth: 1,
                        borderColor: isSelected ? colors.accent : colors.hairline,
                      }}
                    >
                      <Text style={{ color: isSelected ? colors.onAccent : colors.textPrimary, fontSize: typography.secondary, fontWeight: isSelected ? "700" : "500" }}>
                        {album.title}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
            <TextInput
              accessibilityLabel="Release date"
              placeholder="YYYY, YYYY-MM, or YYYY-MM-DD"
              placeholderTextColor={colors.textSecondary}
              value={date}
              onChangeText={setDate}
              style={[input, { minHeight: 44 }]}
            />
            {renderButton("Save release date", saveDate, "secondary")}
            {!!overrideMessage && renderInlineMessage(overrideMessage)}
            {!!overrideError && renderInlineAlert(overrideError)}
          </View>
        </View>

        {/* Foreground Playback Observation Card */}
        <View style={cardStyle}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm }}>
            <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typography.section, fontWeight: "700" }}>
              Playback observation
            </Text>
            {renderPill(observation ? "On" : "Off", observation)}
          </View>
          {renderToggle("Foreground playback observation", observation, value => setPreference("observationEnabled", value))}
          <Text style={captionText}>Foreground only; explicit room attribution required; no background service.</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
