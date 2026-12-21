import { fetch as expoFetch } from "expo/fetch";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, useColorScheme, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { collectAlbumArtworkPaths, createMobileArtwork, downloadArtworkBatch, type ArtworkDownloadProgress } from "../../src/application/mobile-artwork";
import { createAlbumSession, createDemoAlbumSession, type AlbumSession } from "../../src/application/album-session";
import { prepareLibraryPlayback } from "../../src/application/library-playback";
import { openMobileLibrary, type LibraryMode } from "../../src/application/mobile-library";
import { discoverSonosHousehold } from "../../src/application/sonos-discovery";
import { saveSonosConnection } from "../../src/application/sonos-connection-store";
import { useOptionalSonosSession } from "../../src/application/sonos-session-context";
import type { SonosMember } from "../../src/providers/sonos/upnp-topology";
import { SonosArtwork } from "../../src/components/SonosArtwork";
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

function LibraryContent({ mode, toggleMode, allowDemo, albumId, artistId, genreId, onManageMixes }: {
  mode: LibraryMode; toggleMode: () => void; allowDemo: boolean; albumId: string | undefined; artistId: string | undefined; genreId: string | undefined; onManageMixes: () => void;
}) {
  const sonosSession = useOptionalSonosSession();
  const palette = theme[useColorScheme() === "dark" ? "dark" : "light"];
  const [library, setLibrary] = useState<MobileLibrary>();
  const [sonosHost, setSonosHost] = useState<string | null>(null);
  const [revision, setRevision] = useState<string | null>(null);
  const [opening, setOpening] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string>();
  const [downloadArtwork, setDownloadArtwork] = useState(false);
  const [artworkProgress, setArtworkProgress] = useState<ArtworkDownloadProgress | null>(null);
  const [artworkSummary, setArtworkSummary] = useState<string>();
  const [artworkRefresh, setArtworkRefresh] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [playlistsMode, setPlaylistsMode] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [roomName, setRoomName] = useState<string | null>(null);
  const [rooms, setRooms] = useState<SonosMember[]>([]);
  const [roomPickerOpen, setRoomPickerOpen] = useState(false);
  const [roomLoading, setRoomLoading] = useState(false);
  const [roomError, setRoomError] = useState<string>();
  const playbackBusy = useRef(false);
  const alive = useRef(true);
  const demoSession = useRef<AlbumSession | null>(null);
  const request = useRef<AbortController | null>(null);
  const artworkRequest = useRef<AbortController | null>(null);
  const activeHost = sonosSession?.activeRoom?.host ?? sonosHost ?? (library?.getSelectedSonosConnection().selectedHost ?? null);
  const artworkHost = sonosSession?.status === "connected" ? (sonosSession.activeRoom?.host ?? activeHost) : activeHost;
  const loadArtwork = (downloadArtwork || sonosSession?.status === "connected") && !!artworkHost;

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
        if (mode === "sonos") setRoomName(sonosSession?.activeRoom?.name ?? current.getSelectedSonosConnection().selectedRoomName);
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
  }, [mode, sonosSession?.activeRoom?.name]);

  useEffect(() => {
    alive.current = true;
    let opened: MobileLibrary | undefined;
    try {
      opened = openMobileLibrary(mode);
      const cachedRevision = opened.getRevision();
      setRevision(cachedRevision);
      setSonosHost(opened.getActiveSonosHost());
      if (mode === "sonos") setRoomName(sonosSession?.activeRoom?.name ?? opened.getSelectedSonosConnection().selectedRoomName);
      setLibrary(opened);
      if (mode === "demo" && cachedRevision === null) void refresh(opened);
    } catch {
      setMessage("Couldn’t open the local library. Your existing data has been kept.");
    } finally {
      setOpening(false);
    }
    return () => {
      alive.current = false;
      request.current?.abort();
      request.current = null;
      artworkRequest.current?.abort();
      opened?.close();
    };
  }, [mode, refresh, sonosSession?.activeRoom?.name]);

  useFocusEffect(useCallback(() => {
    if (mode !== "sonos" || !library) return;
    try {
      setRoomName(sonosSession?.activeRoom?.name ?? library.getSelectedSonosConnection().selectedRoomName);
    } catch {
      setMessage("Couldn’t read the selected Sonos room.");
    }
  }, [library, mode, sonosSession?.activeRoom?.name]));

  const cancel = () => {
    request.current?.abort();
    setMessage("Refresh cancelled.");
  };
  const downloadAllArtwork = async () => {
    if (!library || artworkRequest.current) return;
    const controller = new AbortController();
    artworkRequest.current = controller;
    setArtworkSummary(undefined);
    setArtworkProgress(null);
    try {
      const paths = collectAlbumArtworkPaths((offset, limit) => library.queries.listAlbums(offset, limit));
      const artwork = { get: createMobileArtwork(true, activeHost) };
      const result = await downloadArtworkBatch(artwork, paths, {
        signal: controller.signal,
        onProgress: setArtworkProgress,
      });
      setArtworkSummary(result.aborted
        ? `Artwork download cancelled (${result.completed} / ${result.total}).`
        : `Artwork saved: ${result.cached} / ${result.total}${result.failed ? ` (${result.failed} failed)` : ""}.`);
      setArtworkRefresh(count => count + 1);
    } finally {
      if (artworkRequest.current === controller) artworkRequest.current = null;
    }
  };
  const cancelArtwork = () => artworkRequest.current?.abort();
  const demo = mode === "demo";
  const discoverRooms = async () => {
    if (!library || roomLoading) return;
    setRoomPickerOpen(true);
    setRoomLoading(true);
    setRoomError(undefined);
    setRooms([]);
    try {
      const saved = library.getSelectedSonosConnection();
      setRoomName(saved.selectedRoomName);
      const result = await discoverSonosHousehold({ fetchFn: expoFetch, savedHosts: saved.knownHosts });
      if (alive.current) setRooms(result.topology.visibleRooms);
    } catch (error) {
      if (alive.current) setRoomError(error instanceof Error ? error.message : "Couldn’t find Sonos rooms.");
    } finally {
      if (alive.current) setRoomLoading(false);
    }
  };
  const selectRoom = (room: SonosMember) => {
    try {
      saveSonosConnection({ selectedHost: room.host, selectedRoomName: room.name, knownHosts: rooms.map(member => member.host) });
      if (sonosSession?.status === "connected") {
        void sonosSession.selectRoom(room.uuid).catch(() => setMessage("Couldn’t select the Sonos room."));
      }
      setRoomName(room.name);
      setRoomPickerOpen(false);
    } catch {
      setRoomError("Couldn’t save the selected room. Please try again.");
    }
  };
  const play = async (albumId: string, trackId?: string) => {
    if (!library || playbackBusy.current) return;
    playbackBusy.current = true;
    setPlaying(true);
    setMessage(undefined);
    try {
      const source = library.getPlaybackSource(albumId, trackId);
      const connection = demo ? null : library.getSelectedSonosConnection();
      const playbackHost = sonosSession?.activeRoom?.host ?? connection?.selectedHost;
      if (!demo && !playbackHost) throw new Error("Connect to a Sonos room on Home first.");
      const session = demo
        ? (demoSession.current ??= createDemoAlbumSession())
        : createAlbumSession(playbackHost!, expoFetch);
      const prepared = await prepareLibraryPlayback(mode, source, session);
      if (!alive.current) return;
      Alert.alert(trackId ? "Play from this track?" : "Play this album?",
        demo ? "This replaces the demo queue with the full album."
          : `This stops current playback in ${prepared.rooms.join(", ")}, replaces the Sonos queue with the full album, and turns off shuffle and repeat.`,
        [
          { text: "Cancel", style: "cancel" },
          { text: "Play", style: "destructive", onPress: () => {
            if (!alive.current || playbackBusy.current) return;
            playbackBusy.current = true;
            setPlaying(true);
            void prepared.play().then(() => {
              if (!demo) void sonosSession?.refresh().catch(() => undefined);
              if (alive.current) setMessage(demo ? "Playing in demo." : "Sonos confirmed playback.");
            }).catch(error => {
              if (alive.current) setMessage(error instanceof Error ? error.message : "Could not start playback.");
            }).finally(() => {
              playbackBusy.current = false;
              if (alive.current) setPlaying(false);
            });
          } },
        ]);
    } catch (error) {
      if (alive.current) setMessage(error instanceof Error ? error.message : "Could not prepare playback.");
    } finally {
      playbackBusy.current = false;
      if (alive.current) setPlaying(false);
    }
  };
  return (
    <>
      <View style={[styles.controls, { backgroundColor: palette.canvas, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 2, gap: 6 }]}>
        <BottomSheet visible={roomPickerOpen} title="Choose a Sonos room" onRequestClose={() => setRoomPickerOpen(false)}>
          <View style={{ gap: 10 }}>
            {roomLoading && <ActivityIndicator accessibilityLabel="Finding Sonos rooms" color={palette.accent} />}
            {roomError && <Text accessibilityRole="alert" style={{ color: palette.danger }}>{roomError}</Text>}
            {!roomLoading && !roomError && rooms.length === 0 && <Text style={{ color: palette.textSecondary }}>No rooms found. Check Wi-Fi and Local Network access.</Text>}
            {rooms.map(room => <LibraryButton key={room.uuid} title={room.name} onPress={() => selectRoom(room)} palette={palette} />)}
            {!roomLoading && <LibraryButton title="Find rooms again" onPress={() => void discoverRooms()} palette={palette} />}
            <LibraryButton title="Close" onPress={() => setRoomPickerOpen(false)} palette={palette} />
          </View>
        </BottomSheet>
        <BottomSheet visible={optionsOpen && !roomPickerOpen} title="Library options" onRequestClose={() => setOptionsOpen(false)}>
          <View style={{ gap: 10 }}>
            {demo ? <Text style={[styles.copy, { color: palette.textSecondary }]}>Demo library · No speaker connected</Text>
              : <LibraryButton title={`Speaker: ${roomName ?? "Choose room"}`} onPress={() => void discoverRooms()} disabled={playing} palette={palette} />}
            {!demo && !revision && !opening && <Text style={[styles.copy, { color: palette.textSecondary }]}>Import over Wi-Fi. Allow Local Network access if prompted. Your imported library is available offline.</Text>}
            {!demo && revision && <Text style={[styles.copy, { color: palette.textSecondary }]}>Saved on this device. You can browse without Wi-Fi.</Text>}
            {!demo && revision && <LibraryButton title="Download all artwork over Wi-Fi" onPress={() => void downloadAllArtwork()} disabled={!!artworkRequest.current} palette={palette} />}
            {artworkProgress && artworkRequest.current && <View accessibilityLiveRegion="polite" style={{ gap: 8 }}>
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
                <Text style={{ color: palette.textPrimary, fontSize: 13, fontWeight: "600" }}>{(() => { try { return `Playlists (${library.countPlaylists()})`; } catch { return "Playlists"; } })()}</Text>
              </Pressable>
            ) : <View />}
            <Pressable accessibilityRole="button" accessibilityLabel={optionsOpen ? "Hide Library options" : "Library options"} onPress={() => setOptionsOpen(value => !value)}
              style={({ pressed }) => ({ minHeight: 38, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.hairline, opacity: pressed ? 0.72 : 1 })}>
              <SlidersIcon color={palette.textSecondary} size={15} />
              <Text style={{ color: palette.textSecondary, fontSize: 13, fontWeight: "600" }}>{optionsOpen ? "Hide Library options" : "Library options"}</Text>
            </Pressable>
          </View>
        )}
        {message && <Text accessibilityRole="alert" style={[styles.copy, { color: palette.textPrimary }]}>{message}</Text>}
        {(opening || syncing || playing) && (
          <View accessibilityLiveRegion="polite" style={styles.progress}>
            <ActivityIndicator />
            <Text style={[styles.copy, { color: palette.textSecondary }]}>{opening ? "Opening library…" : syncing ? "Importing library…" : "Preparing playback…"}</Text>
          </View>
        )}
        {!demo && syncing && <LibraryButton title="Cancel import" onPress={cancel} palette={palette} />}
      </View>
      {artworkProgress && artworkRequest.current && <View style={{ height: 4, backgroundColor: palette.border }}>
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
        <LibraryExplorer key={`${revision}:${artworkRefresh}`} queries={library.queries} initialAlbumId={albumId} initialArtistId={artistId} initialGenreId={genreId}
          onPlayAlbum={id => void play(id)} onPlayTrack={(id, selectedAlbumId) => void play(selectedAlbumId, id)}
          favourites={{ isFavourite: library.isFavourite, setFavourite: library.setFavourite }}
          renderArtwork={({ title, artworkUri, artworkUris, circular, size = 56 }) => (
            <SonosArtwork path={artworkUri} {...(artworkUris ? { paths: artworkUris } : {})} label={title} size={size} {...(circular !== undefined ? { circular } : {})} demo={demo} host={artworkHost} downloadsEnabled={loadArtwork} />
          )} />
        </View>
      )}
    </>
  );
}

type LibraryRouteParams = {
  mode?: string | string[];
  albumId?: string;
  artistId?: string;
  genreId?: string;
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
  button: { minHeight: 48, justifyContent: "center", backgroundColor: "#eef0f5", paddingHorizontal: 16, borderRadius: 10 },
  buttonText: { color: "#202b45", fontSize: 16, fontWeight: "600" },
  disabled: { opacity: 0.55 },
});
