import { fetch as expoFetch } from "expo/fetch";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, useColorScheme, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { createAlbumSession, createDemoAlbumSession, type AlbumSession } from "../../src/application/album-session";
import { prepareLibraryMixPlayback, prepareLibraryPlayback } from "../../src/application/library-playback";
import { openMobileLibrary, type LibraryMode } from "../../src/application/mobile-library";
import { useOptionalSonosActions, useOptionalSonosSelector } from "../../src/application/sonos-session-context";
import type { SonosSessionSnapshot } from "../../src/application/sonos-session-coordinator";
import { SonosArtwork } from "../../src/components/SonosArtwork";
import { useLibraryArtworkDownload } from "../../src/components/library/use-library-artwork-download";
import { LibraryExplorer } from "../../src/components/library-explorer";
import { PlaylistBrowser } from "../../src/components/playlist-browser";
import { librarySelectionKey } from "../../src/navigation/library-routes";
import { rejectsLibraryDemoRoute, resolveLibraryScreenMode, resolveLibraryScreenSelection, type LibraryScreenSelection } from "../../src/navigation/library-screen-mode";
import { radius, theme } from "../../src/components/theme";
import { BottomSheet, ListIcon, SlidersIcon } from "../../src/components/ui";
import NowPlayingBar from "../../src/components/NowPlayingBar";

type MobileLibrary = ReturnType<typeof openMobileLibrary>;

function LibraryButton({ title, onPress, disabled = false, palette }: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  palette?: typeof theme.light | typeof theme.dark;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, palette && { backgroundColor: palette.elevated }, disabled && styles.disabled]}
    >
      <Text style={[styles.buttonText, palette && { color: palette.textPrimary }]}>{title}</Text>
    </Pressable>
  );
}

const selectSonosStatus = (snapshot: SonosSessionSnapshot) => snapshot.status;
const selectPlaybackStatus = (snapshot: SonosSessionSnapshot) => snapshot.playbackState?.status ?? null;
const selectPlaybackSource = (snapshot: SonosSessionSnapshot) => snapshot.playbackState?.source ?? null;
const selectActiveRoomHost = (snapshot: SonosSessionSnapshot) => snapshot.activeRoom?.host ?? null;

function LibraryContent({ mode, toggleMode, allowDemo, albumId, artistId, genreId, labelId, onManageMixes }: {
  mode: LibraryMode; toggleMode: () => void; allowDemo: boolean; albumId: string | undefined; artistId: string | undefined; genreId: string | undefined; labelId: string | undefined; onManageMixes: () => void;
}) {
  const sonosStatus = useOptionalSonosSelector(selectSonosStatus, "disconnected");
  const playbackStatus = useOptionalSonosSelector(selectPlaybackStatus, null);
  const playbackSource = useOptionalSonosSelector(selectPlaybackSource, null);
  const activeRoomHost = useOptionalSonosSelector(selectActiveRoomHost, null);
  const sonosActions = useOptionalSonosActions();
  const palette = theme[useColorScheme() === "dark" ? "dark" : "light"];
  const [library, setLibrary] = useState<MobileLibrary>();
  const [sonosHost, setSonosHost] = useState<string | null>(null);
  const [revision, setRevision] = useState<string | null>(null);
  const [opening, setOpening] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string>();
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (message !== "Sonos confirmed playback." && message !== "Playing in demo.") return;
    const timer = setTimeout(() => { setMessage(undefined); }, 2500);
    return () => { clearTimeout(timer); };
  }, [message]);
  const [playlistsMode, setPlaylistsMode] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const playbackBusy = useRef(false);
  const alive = useRef(true);
  const demoSession = useRef<AlbumSession | null>(null);
  const request = useRef<AbortController | null>(null);
  const activeHost = activeRoomHost ?? sonosHost ?? (library?.getSelectedSonosConnection().selectedHost ?? null);
  const artworkHost = activeHost;
  const artwork = useLibraryArtworkDownload(library, activeHost);
  const { downloadArtwork, setDownloadArtwork, artworkProgress, artworkSummary, artworkRefresh, downloadAllArtwork, cancelArtwork, abortArtwork, artworkDownloadInProgress } = artwork;
  const loadArtwork = (downloadArtwork || sonosStatus === "connected") && !!artworkHost;

  const refresh = useCallback(async (current: MobileLibrary) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setSyncing(true);
    setMessage(undefined);
    try {
      const nextRevision = await current.refresh(controller.signal);
      if (!controller.signal.aborted) {
        setRevision(nextRevision);
        setSonosHost(current.getActiveSonosHost());
      }
    } catch (caught) {
      if (!controller.signal.aborted) {
        const detail = caught instanceof Error ? caught.message : null;
        setMessage(mode === "demo"
          ? "Couldn’t load the demo library."
          : detail ?? "Couldn’t refresh from Sonos. Check that you’re on the speaker’s Wi-Fi and that Revolve has Local Network access in Settings.");
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setSyncing(false);
      }
    }
  }, [mode]);

  useEffect(() => {
    alive.current = true;
    let opened: MobileLibrary | undefined;
    try {
      opened = openMobileLibrary(mode);
      const cachedRevision = opened.getRevision();
      const current = opened;
      queueMicrotask(() => {
        if (!alive.current) return;
        setRevision(cachedRevision);
        setSonosHost(current.getActiveSonosHost());
        setLibrary(current);
        if (mode === "demo" && cachedRevision === null) void refresh(current);
      });
    } catch {
      queueMicrotask(() => {
        if (alive.current) setMessage("Couldn’t open the local library. Your existing data has been kept.");
      });
    } finally {
      queueMicrotask(() => {
        if (alive.current) setOpening(false);
      });
    }
    return () => {
      alive.current = false;
      request.current?.abort();
      request.current = null;
      abortArtwork();
      opened?.close();
    };
  }, [abortArtwork, mode, refresh]);

  const cancel = useCallback(() => {
    request.current?.abort();
    setMessage("Refresh cancelled.");
  }, []);
  const demo = mode === "demo";
  const play = useCallback(async (albumId: string, trackId?: string) => {
    if (!library || playbackBusy.current) return;
    playbackBusy.current = true;
    setPlaying(true);
    setMessage(undefined);
    let startedPlayback = false;
    try {
      const source = library.getPlaybackSource(albumId, trackId);
      const connection = demo ? null : library.getSelectedSonosConnection();
      const playbackHost = activeRoomHost ?? connection?.selectedHost;
      if (!demo && !playbackHost) throw new Error("Connect to a Sonos room on Home first.");
      const session = demo
        ? (demoSession.current ??= createDemoAlbumSession())
        : createAlbumSession(playbackHost!, expoFetch);
      const prepared = await prepareLibraryPlayback(mode, source, session);
      if (!alive.current) return;
      const beginPlayback = () => {
        if (!alive.current || playbackBusy.current) return;
        playbackBusy.current = true;
        setPlaying(true);
        void prepared.play().then(() => {
          if (!demo) void sonosActions?.refresh().catch(() => undefined);
          if (alive.current) setMessage(demo ? "Playing in demo." : "Sonos confirmed playback.");
        }).catch(error => {
          if (alive.current) setMessage(error instanceof Error ? error.message : "Could not start playback.");
        }).finally(() => {
          playbackBusy.current = false;
          if (alive.current) setPlaying(false);
        });
      };
      if (demo || (sonosStatus === "connected" &&
          (playbackStatus === "stopped" || playbackSource === "local"))) {
        startedPlayback = true;
        playbackBusy.current = false;
        beginPlayback();
        return;
      }
      Alert.alert(trackId ? "Play from this track?" : "Play this album?",
        demo ? "This replaces the demo queue with the full album."
          : `This stops current playback in ${prepared.rooms.join(", ")}, replaces the Sonos queue with the full album, and turns off shuffle and repeat.`,
        [
          { text: "Cancel", style: "cancel" },
          { text: "Play", style: "destructive", onPress: beginPlayback },
        ]);
    } catch (error) {
      if (alive.current) setMessage(error instanceof Error ? error.message : "Could not prepare playback.");
    } finally {
      if (!startedPlayback) {
        playbackBusy.current = false;
        if (alive.current) setPlaying(false);
      }
    }
  }, [library, playbackBusy, demo, mode, activeRoomHost, sonosActions, alive, sonosStatus, playbackStatus, playbackSource]);
  const playLabel = useCallback(async (targetLabelId: string) => {
    if (!library || playbackBusy.current) return;
    playbackBusy.current = true;
    setPlaying(true);
    setMessage(undefined);
    let startedPlayback = false;
    try {
      if (demo) throw new Error("Playing all albums from a label requires a Sonos speaker.");
      const connection = library.getSelectedSonosConnection();
      const playbackHost = activeRoomHost ?? connection?.selectedHost;
      if (!playbackHost) throw new Error("Connect to a Sonos room on Home first.");
      const maxQueueTracks = 500;
      const albums: { id: string }[] = [];
      for (let offset = 0; ; offset += 500) {
        const page = library.queries.listAlbums(offset, 500, { labelId: targetLabelId });
        albums.push(...page.items);
        if (page.items.length < 500 || albums.length >= 500) break;
      }
      const tracks: { albumId: string; id: string }[] = [];
      let truncated = false;
      for (const album of albums) {
        for (let offset = 0; ; offset += 500) {
          const page = library.queries.listTracks(offset, 500, { albumId: album.id });
          for (const track of page.items) {
            if (tracks.length >= maxQueueTracks) {
              truncated = true;
              break;
            }
            tracks.push({ albumId: album.id, id: track.id });
          }
          if (truncated || page.items.length < 500) break;
        }
        if (truncated) break;
      }
      if (tracks.length === 0) throw new Error("No playable tracks found for this record label.");
      const session = createAlbumSession(playbackHost, expoFetch);
      const prepared = await prepareLibraryMixPlayback(tracks, library.getPlaybackSource, session);
      if (!alive.current) return;
      const beginPlayback = () => {
        if (!alive.current || playbackBusy.current) return;
        playbackBusy.current = true;
        setPlaying(true);
        void prepared.play().then(() => {
          void sonosActions?.refresh().catch(() => undefined);
          if (alive.current) {
            setMessage(truncated ? "Sonos confirmed playback (first 500 tracks queued)." : "Sonos confirmed playback.");
          }
        }).catch(error => {
          if (alive.current) setMessage(error instanceof Error ? error.message : "Could not start playback.");
        }).finally(() => {
          playbackBusy.current = false;
          if (alive.current) setPlaying(false);
        });
      };
      if (sonosStatus === "connected" && (playbackStatus === "stopped" || playbackSource === "local")) {
        startedPlayback = true;
        playbackBusy.current = false;
        beginPlayback();
        return;
      }
      Alert.alert(
        "Play all albums from this label?",
        `This stops current playback in ${prepared.rooms.join(", ")}, replaces the Sonos queue with ${tracks.length} ${tracks.length === 1 ? "track" : "tracks"} across ${albums.length} ${albums.length === 1 ? "album" : "albums"}, and turns off shuffle and repeat.`,
        [
          { text: "Cancel", style: "cancel" },
          { text: "Play", style: "destructive", onPress: beginPlayback },
        ],
      );
    } catch (error) {
      if (alive.current) setMessage(error instanceof Error ? error.message : "Could not prepare playback.");
    } finally {
      if (!startedPlayback) {
        playbackBusy.current = false;
        if (alive.current) setPlaying(false);
      }
    }
  }, [library, playbackBusy, demo, activeRoomHost, sonosActions, alive, sonosStatus, playbackStatus, playbackSource]);
  const playlistCount = (() => {
    if (!library || !revision || playlistsMode) return undefined;
    try { return library.countPlaylists(); } catch { return undefined; }
  })();
  const favourites = useMemo(() => library ? ({ isFavourite: library.isFavourite, setFavourite: library.setFavourite }) : undefined, [library]);
  const renderArtwork = useCallback(({ title, artworkUri, artworkUris, circular, size = 56 }: { title: string; artworkUri: string | null; artworkUris?: readonly string[]; circular?: boolean; size?: number }) => (
            <SonosArtwork path={artworkUri} {...(artworkUris ? { paths: artworkUris } : {})} label={title} size={size} {...(circular !== undefined ? { circular } : {})} demo={demo} host={artworkHost} downloadsEnabled={loadArtwork} />
          ), [demo, artworkHost, loadArtwork]);
  const onPlayAlbum = useCallback((id: string) => { void play(id); }, [play]);
  const onPlayTrack = useCallback((id: string, selectedAlbumId: string) => { void play(selectedAlbumId, id); }, [play]);
  const onPlayLabel = useCallback((id: string) => { void playLabel(id); }, [playLabel]);
  const hasLibraryView = Boolean(library && revision);
  return (
    <View style={styles.screen}>
      <View style={[styles.controls, { backgroundColor: palette.canvas, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 2, gap: 6 }]}>
        <BottomSheet visible={optionsOpen} title="Library options" onRequestClose={() => setOptionsOpen(false)}>
          <View style={{ gap: 10 }}>
            {demo ? <Text style={[styles.copy, { color: palette.textSecondary }]}>Demo library · No speaker connected</Text>
              : null}
            {!demo && !revision && !opening && <Text style={[styles.copy, { color: palette.textSecondary }]}>Import over Wi-Fi. Allow Local Network access if prompted. Your imported library is available offline.</Text>}
            {!demo && revision && <Text style={[styles.copy, { color: palette.textSecondary }]}>Saved on this device. You can browse without Wi-Fi.</Text>}
            {!demo && revision && <LibraryButton title="Download all artwork over Wi-Fi" onPress={() => void downloadAllArtwork()} disabled={artworkDownloadInProgress()} palette={palette} />}
            {artworkProgress && artworkDownloadInProgress() && <View accessibilityLiveRegion="polite" style={{ gap: 8 }}>
              <Text style={[styles.copy, { color: palette.textSecondary }]}>Downloading artwork {artworkProgress.completed} / {artworkProgress.total}</Text>
              <View style={{ height: 4, backgroundColor: palette.border, borderRadius: 2, overflow: "hidden" }}>
                <View style={{ height: 4, width: `${artworkProgress.completed / artworkProgress.total * 100}%`, backgroundColor: palette.accent }} />
              </View>
              <LibraryButton title="Cancel artwork download" onPress={cancelArtwork} palette={palette} />
            </View>}
            {artworkSummary && <Text accessibilityLiveRegion="polite" style={[styles.copy, { color: palette.textSecondary }]}>{artworkSummary}</Text>}
            {!syncing && library && <LibraryButton title={demo ? "Reload demo library" : revision ? "Refresh from Sonos" : "Import from Sonos"} onPress={() => void refresh(library)} palette={palette} />}
            {!demo && revision && <LibraryButton title={downloadArtwork ? "Stop artwork downloads" : "Load Sonos artwork over Wi-Fi"} onPress={() => setDownloadArtwork(enabled => !enabled)} palette={palette} />}
            {allowDemo && <LibraryButton title={demo ? "Back to Sonos library" : "Open demo library"} onPress={toggleMode} palette={palette} />}
          </View>
        </BottomSheet>
        {library && !playlistsMode && (
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            {revision ? (
              <Pressable accessibilityRole="button" onPress={() => setPlaylistsMode(true)}
                style={({ pressed }) => ({ minHeight: 38, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.hairline, opacity: pressed ? 0.72 : 1 })}>
                <ListIcon color={palette.textSecondary} size={15} />
                <Text style={{ color: palette.textPrimary, fontSize: 13, fontWeight: "600" }}>{playlistCount === undefined ? "Playlists" : `Playlists (${playlistCount})`}</Text>
              </Pressable>
            ) : <View />}
            <Pressable accessibilityRole="button" accessibilityLabel={optionsOpen ? "Hide Library options" : "Library options"} onPress={() => setOptionsOpen(value => !value)}
              style={({ pressed }) => ({ minHeight: 38, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.hairline, opacity: pressed ? 0.72 : 1 })}>
              <SlidersIcon color={palette.textSecondary} size={15} />
              <Text style={{ color: palette.textSecondary, fontSize: 13, fontWeight: "600" }}>{optionsOpen ? "Hide Library options" : "Library options"}</Text>
            </Pressable>
          </View>
        )}
        {message && !hasLibraryView && <Text accessibilityRole="alert" style={[styles.copy, { color: palette.textPrimary }]}>{message}</Text>}
        {(opening || syncing) && (
          <View accessibilityLiveRegion="polite" style={styles.progress}>
            <ActivityIndicator />
            <Text style={[styles.copy, { color: palette.textSecondary }]}>{opening ? "Opening library…" : "Importing library…"}</Text>
          </View>
        )}
        {!demo && syncing && <LibraryButton title="Cancel import" onPress={cancel} palette={palette} />}
      </View>
      {artworkProgress && artworkDownloadInProgress() && <View style={{ height: 4, backgroundColor: palette.border }}>
        <View style={{ height: 4, width: `${artworkProgress.completed / artworkProgress.total * 100}%`, backgroundColor: palette.accent }} />
      </View>}
      {library && revision && (
        playlistsMode
          ? <View style={{ padding: 20, gap: 12 }}>
            <LibraryButton title="Back to Library" onPress={() => setPlaylistsMode(false)} palette={palette} />
            <PlaylistBrowser library={library} />
            <LibraryButton title="Manage playlists in Mixes" onPress={onManageMixes} palette={palette} />
          </View>
          :
        <View style={{ flex: 1 }}>
        <LibraryExplorer key={`${revision}:${artworkRefresh}`} queries={library.queries} initialAlbumId={albumId} initialArtistId={artistId} initialGenreId={genreId} initialLabelId={labelId}
          onPlayAlbum={onPlayAlbum} onPlayTrack={onPlayTrack} onPlayLabel={onPlayLabel}
          {...(favourites ? { favourites } : {})}
          renderArtwork={renderArtwork} />
        </View>
      )}
      {hasLibraryView && (playing || message) && (
        <View pointerEvents="none" style={styles.statusOverlay}>
          <View
            accessibilityLiveRegion="polite"
            style={[styles.statusPill, { backgroundColor: palette.elevated, borderColor: palette.hairline }]}
          >
            {playing && <ActivityIndicator size="small" color={palette.textSecondary} />}
            <Text
              accessibilityRole={playing ? undefined : "alert"}
              numberOfLines={2}
              style={[styles.statusText, { color: playing ? palette.textSecondary : palette.textPrimary }]}
            >
              {playing ? "Preparing playback…" : message}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

type LibraryRouteParams = {
  mode?: string | string[];
  albumId?: string;
  artistId?: string;
  genreId?: string;
  labelId?: string;
  selectionId?: string;
};

export default function LibraryScreen() {
  const params = useLocalSearchParams<LibraryRouteParams>();
  const router = useRouter();
  const palette = theme[useColorScheme() === "dark" ? "dark" : "light"];
  if (rejectsLibraryDemoRoute(params.mode, __DEV__)) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: palette.canvas }]}>
        <View style={styles.navigation}>
          <Text accessibilityRole="header" style={[styles.copy, { color: palette.textPrimary }]}>Demo mode is unavailable in this build</Text>
          <LibraryButton palette={palette} title="Open cached library" onPress={() => router.replace("/(tabs)/library?mode=cached")} />
        </View>
      </SafeAreaView>
    );
  }
  return <LibraryScreenContent params={params} />;
}

function LibraryScreenContent({ params }: { params: LibraryRouteParams }) {
  const router = useRouter();
  const palette = theme[useColorScheme() === "dark" ? "dark" : "light"];
  const requestedMode = resolveLibraryScreenMode(params.mode, __DEV__);
  const routeKey = librarySelectionKey({
    mode: requestedMode,
    ...(typeof params.albumId === "string" ? { albumId: params.albumId } : {}),
    ...(typeof params.artistId === "string" ? { artistId: params.artistId } : {}),
    ...(typeof params.genreId === "string" ? { genreId: params.genreId } : {}),
    ...(typeof params.labelId === "string" ? { labelId: params.labelId } : {}),
    ...(typeof params.selectionId === "string" ? { selectionId: params.selectionId } : {}),
  });
  const [selection, setSelection] = useState<LibraryScreenSelection>(() => ({
    key: routeKey,
    mode: requestedMode,
    showSelection: true,
  }));
  const currentSelection = resolveLibraryScreenSelection(routeKey, requestedMode, selection);
  if (currentSelection !== selection) setSelection(currentSelection);
  const { mode } = currentSelection;
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: palette.canvas }]}>
      <LibraryContent key={`${mode}:${routeKey}`} mode={mode} allowDemo={__DEV__} onManageMixes={() => router.push("/(tabs)/mixes?mode=cached")}
        albumId={currentSelection.showSelection && typeof params.albumId === "string" ? params.albumId : undefined}
        artistId={currentSelection.showSelection && typeof params.artistId === "string" ? params.artistId : undefined}
        genreId={currentSelection.showSelection && typeof params.genreId === "string" ? params.genreId : undefined}
        labelId={currentSelection.showSelection && typeof params.labelId === "string" ? params.labelId : undefined}
        toggleMode={() => {
          setSelection(current => ({
            ...current,
            mode: mode === "demo" ? "sonos" : "demo",
            showSelection: false,
          }));
      }} />
      <NowPlayingBar />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  navigation: { alignItems: "flex-start", paddingHorizontal: 16 },
  controls: { gap: 8, padding: 16 },
  copy: { color: "#515a6d", fontSize: 16 },
  progress: { flexDirection: "row", alignItems: "center", gap: 8 },
  statusOverlay: { position: "absolute", bottom: 12, left: 20, right: 20, alignItems: "center", zIndex: 10 },
  statusPill: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, borderWidth: 1 },
  statusText: { fontSize: 13, fontWeight: "500" },
  button: { minHeight: 48, justifyContent: "center", backgroundColor: "#eef0f5", paddingHorizontal: 16, borderRadius: 10 },
  buttonText: { color: "#202b45", fontSize: 16, fontWeight: "600" },
  disabled: { opacity: 0.55 },
});
