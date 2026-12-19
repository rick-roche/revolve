import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { createMobileArtwork } from "../src/application/mobile-artwork";
import { openMobileLibrary, type LibraryMode } from "../src/application/mobile-library";
import { AlbumArtwork, CachedAlbumArtwork } from "../src/components/AlbumArtwork";
import { LibraryExplorer } from "../src/components/library-explorer";

type MobileLibrary = ReturnType<typeof openMobileLibrary>;

function LibraryButton({ title, onPress, disabled = false }: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, disabled && styles.disabled]}
    >
      <Text style={styles.buttonText}>{title}</Text>
    </Pressable>
  );
}

function LibraryContent({ mode, toggleMode, albumId, artistId }: {
  mode: LibraryMode; toggleMode: () => void; albumId: string | undefined; artistId: string | undefined;
}) {
  const [library, setLibrary] = useState<MobileLibrary>();
  const [sonosHost, setSonosHost] = useState<string | null>(null);
  const [revision, setRevision] = useState<string | null>(null);
  const [opening, setOpening] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string>();
  const [downloadArtwork, setDownloadArtwork] = useState(false);
  const request = useRef<AbortController | null>(null);
  const resolveArtwork = useMemo(() => createMobileArtwork(downloadArtwork, sonosHost), [downloadArtwork, sonosHost]);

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
    let opened: MobileLibrary | undefined;
    try {
      opened = openMobileLibrary(mode);
      const cachedRevision = opened.getRevision();
      setRevision(cachedRevision);
      setSonosHost(opened.getActiveSonosHost());
      setLibrary(opened);
      if (mode === "demo" && cachedRevision === null) void refresh(opened);
    } catch {
      setMessage("Couldn’t open the local library. Your existing data has been kept.");
    } finally {
      setOpening(false);
    }
    return () => {
      request.current?.abort();
      request.current = null;
      opened?.close();
    };
  }, [mode, refresh]);

  const cancel = () => {
    request.current?.abort();
    setMessage("Refresh cancelled.");
  };
  const demo = mode === "demo";
  return (
    <>
      <View style={styles.controls}>
        <Text style={styles.copy}>
          {demo
            ? "Demo library · No speaker connected"
            : sonosHost
              ? `Sonos library · ${sonosHost}`
              : "Sonos library · Auto-discover on Wi-Fi"}
        </Text>
        {!demo && !revision && !opening && library && (
          <Text style={styles.copy}>Import over Wi-Fi. Allow Local Network access if prompted. Your imported library is available offline.</Text>
        )}
        {!demo && revision && <Text style={styles.copy}>Saved on this device. You can browse without Wi-Fi.</Text>}
        {message && <Text accessibilityRole="alert" style={styles.copy}>{message}</Text>}
        {(opening || syncing) && (
          <View accessibilityLiveRegion="polite" style={styles.progress}>
            <ActivityIndicator />
            <Text style={styles.copy}>{opening ? "Opening library…" : "Importing library…"}</Text>
          </View>
        )}
        {!demo && syncing && <LibraryButton title="Cancel import" onPress={cancel} />}
        {library && !syncing && (
          <LibraryButton
            title={demo ? "Reload demo library" : revision ? "Refresh from Sonos" : "Import from Sonos"}
            onPress={() => void refresh(library)}
          />
        )}
        {!demo && revision && (
          <LibraryButton title={downloadArtwork ? "Stop artwork downloads" : "Load Sonos artwork over Wi-Fi"}
            onPress={() => setDownloadArtwork((enabled) => !enabled)} />
        )}
        <LibraryButton title={demo ? "Back to Sonos library" : "Open demo library"} onPress={toggleMode} />
      </View>
      {library && revision && (
        <LibraryExplorer key={revision} queries={library.queries} initialAlbumId={albumId} initialArtistId={artistId}
          favourites={{ isFavourite: library.isFavourite, setFavourite: library.setFavourite }}
          renderArtwork={({ title, artworkUri }) => (
          demo
            ? <AlbumArtwork label={title} uri={null} />
            : <CachedAlbumArtwork label={title} path={artworkUri} resolve={resolveArtwork} />
        )} />
      )}
    </>
  );
}

export default function LibraryScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const initialMode = params.mode === "demo" ? "demo" : "sonos";
  const [mode, setMode] = useState<LibraryMode>(initialMode);
  const [showSelection, setShowSelection] = useState(true);
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.navigation}>
        <LibraryButton title="Home" onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace("/");
        }} />
      </View>
      <LibraryContent key={mode} mode={mode}
        albumId={showSelection && typeof params.albumId === "string" ? params.albumId : undefined}
        artistId={showSelection && typeof params.artistId === "string" ? params.artistId : undefined}
        toggleMode={() => {
          setShowSelection(false);
          setMode(mode === "demo" ? "sonos" : "demo");
        }} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#f8f8fb" },
  navigation: { alignItems: "flex-start", paddingHorizontal: 16 },
  controls: { gap: 8, padding: 16 },
  copy: { color: "#515a6d", fontSize: 16 },
  progress: { flexDirection: "row", alignItems: "center", gap: 8 },
  button: { minHeight: 48, justifyContent: "center", backgroundColor: "#eef0f5", paddingHorizontal: 16, borderRadius: 10 },
  buttonText: { color: "#202b45", fontSize: 16, fontWeight: "600" },
  disabled: { opacity: 0.55 },
});
