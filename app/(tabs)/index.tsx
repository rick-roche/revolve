import { fetch as expoFetch } from "expo/fetch";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  useColorScheme,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { createAlbumSession, createDemoAlbumSession, type AlbumSession, type AlbumSessionAlbum } from "../../src/application/album-session";
import { loadSavedSonosConnection, saveSonosConnection } from "../../src/application/sonos-connection-store";
import { discoverSonosHousehold } from "../../src/application/sonos-discovery";
import { HomeRails } from "../../src/components/home-rails";
import { theme } from "../../src/components/theme";
import { setActiveLibraryMode } from "../../src/navigation/active-library-mode";
import type { SonosMember, SonosTopology } from "../../src/providers/sonos/upnp-topology";

type AlbumDetails = Awaited<ReturnType<AlbumSession["getAlbum"]>>;
type PlayerState = Awaited<ReturnType<AlbumSession["getState"]>>;

const buttonStyle = {
  minHeight: 48,
  alignItems: "center" as const,
  justifyContent: "center" as const,
  borderRadius: 10,
  paddingHorizontal: 16,
  paddingVertical: 8,
};

function ActionButton({
  label,
  onPress,
  disabled = false,
  primary = false,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
  accessibilityLabel?: string;
}) {
  const palette = theme[useColorScheme() === "dark" ? "dark" : "light"];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        buttonStyle,
        { backgroundColor: primary ? palette.accent : palette.elevated, opacity: disabled ? 0.55 : 1 },
      ]}
    >
      <Text style={{ color: primary ? palette.onAccent : palette.textPrimary, fontSize: 16, fontWeight: "600", textAlign: "center" }}>
        {label}
      </Text>
    </Pressable>
  );
}

export default function HomeScreen() {
  const router = useRouter();
  const palette = theme[useColorScheme() === "dark" ? "dark" : "light"];
  const [albums, setAlbums] = useState<AlbumSessionAlbum[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [selectedAlbum, setSelectedAlbum] = useState<AlbumDetails | null>(null);
  const [playerState, setPlayerState] = useState<PlayerState | null>(null);
  const [mode, setMode] = useState<"demo" | "sonos" | null>(null);
  const [topology, setTopology] = useState<SonosTopology | null>(null);
  const [selectedRoom, setSelectedRoom] = useState<SonosMember | null>(null);
  const [showManualIp, setShowManualIp] = useState(false);
  const [manualIp, setManualIp] = useState("");
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sessionRef = useRef<ReturnType<typeof createAlbumSession> | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const runExclusive = useCallback(async (operation: () => Promise<void>, refreshingNow = false) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setLoading(true);
    setRefreshing(refreshingNow);
    setError(null);
    try {
      await operation();
    } catch (caught) {
      if (mountedRef.current) {
        setError(caught instanceof Error ? caught.message : "Could not reach the speaker.");
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  const ensureSession = useCallback(() => {
    if (!sessionRef.current) throw new Error("Connect to Sonos or open the demo library first.");
    return sessionRef.current;
  }, []);

  const refreshState = useCallback(async () => {
    const session = ensureSession();
    const state = await session.getState();
    if (mountedRef.current) setPlayerState(state);
  }, [ensureSession]);

  const loadAlbums = useCallback(async (cursor: string | null, replace: boolean) => {
    const session = ensureSession();
    const page = await session.listAlbums(cursor);
    if (mountedRef.current) {
      setAlbums((previous) => replace ? page.albums : [...previous, ...page.albums]);
      setNextCursor(page.nextCursor);
    }
  }, [ensureSession]);

  const resetLibrary = () => {
    sessionRef.current = null;
    setActiveLibraryMode(null);
    setMode(null);
    setTopology(null);
    setSelectedRoom(null);
    setAlbums([]);
    setNextCursor(null);
    setSelectedAlbum(null);
    setPlayerState(null);
    setError(null);
  };

  const connectAndLoad = (nextMode: "demo" | "sonos", explicitHost?: string) => runExclusive(async () => {
    resetLibrary();
    if (nextMode === "demo") {
      sessionRef.current = createDemoAlbumSession();
      setActiveLibraryMode("demo");
      setMode("demo");
      await loadAlbums(null, true);
      await refreshState();
      return;
    }

    const saved = loadSavedSonosConnection();
    const trimmedManual = explicitHost?.trim() || "";
    const discovered = await discoverSonosHousehold({
      fetchFn: expoFetch,
      savedHosts: saved.knownHosts,
      ...(trimmedManual ? { manualHost: trimmedManual } : {}),
    });

    const chosenRoom =
      discovered.topology.visibleRooms.find(room => room.host === saved.selectedHost)
      ?? discovered.topology.visibleRooms.find(room => room.host === discovered.seedHost)
      ?? discovered.topology.visibleRooms[0];
    if (!chosenRoom) {
      throw new Error("No visible Sonos rooms were found in your household.");
    }

    saveSonosConnection({
      selectedHost: chosenRoom.host,
      selectedRoomName: chosenRoom.name,
      knownHosts: discovered.topology.visibleRooms.map(room => room.host),
    });

    sessionRef.current = createAlbumSession(chosenRoom.host, expoFetch);
    setActiveLibraryMode("sonos");
    if (mountedRef.current) {
      setTopology(discovered.topology);
      setSelectedRoom(chosenRoom);
      setMode("sonos");
    }
    await loadAlbums(null, true);
    await refreshState();
  });

  const switchRoom = (room: SonosMember) => runExclusive(async () => {
    if (!topology) return;
    saveSonosConnection({
      selectedHost: room.host,
      selectedRoomName: room.name,
      knownHosts: topology.visibleRooms.map(member => member.host),
    });
    sessionRef.current = createAlbumSession(room.host, expoFetch);
    if (mountedRef.current) {
      setSelectedRoom(room);
      setPlayerState(null);
    }
    await refreshState();
  });

  const refreshAll = () => runExclusive(async () => {
    if (selectedAlbum) {
      const details = await ensureSession().getAlbum(selectedAlbum.id);
      if (mountedRef.current) setSelectedAlbum(details);
    } else {
      await loadAlbums(null, true);
    }
    await refreshState();
  }, true);

  const selectAlbum = (album: AlbumSessionAlbum) => runExclusive(async () => {
    const details = await ensureSession().getAlbum(album.id);
    if (mountedRef.current) {
      setSelectedAlbum(details);
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    }
  });

  const loadMore = () => {
    if (nextCursor) void runExclusive(() => loadAlbums(nextCursor, false));
  };

  const runPlaybackAction = (session: AlbumSession, action: () => Promise<void>) =>
    runExclusive(async () => {
      if (sessionRef.current !== session) return;
      setPlayerState(null);
      await action();
      await refreshState();
    });

  const confirmPlay = (album: AlbumDetails, trackId?: string) => {
    const session = ensureSession();
    Alert.alert(
      trackId ? "Play from this track?" : "Play this album?",
      mode === "demo"
        ? "This replaces the demo queue with the full album."
        : "This replaces the Sonos queue with the full album and turns off shuffle and repeat before playing.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Play",
          style: "destructive",
          onPress: () => void runPlaybackAction(session, () => session.playAlbum(album.id, trackId)),
        },
      ],
    );
  };

  const confirmAppend = (album: AlbumDetails) => {
    const session = ensureSession();
    Alert.alert("Add album to queue?", `Append “${album.title}” to the ${mode === "demo" ? "demo" : "Sonos"} queue?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Add to queue",
        onPress: () => void runPlaybackAction(session, () => session.appendAlbum(album.id)),
      },
    ]);
  };

  const control = (action: "play" | "pause" | "stop") => {
    const session = ensureSession();
    return runPlaybackAction(session, () => session.control(action));
  };

  const canEditQueue = !!playerState && (mode === "demo" || playerState.status === "stopped");

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas }}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={{ padding: 22, gap: 18 }}
        refreshControl={mode ? <RefreshControl refreshing={refreshing} onRefresh={refreshAll} /> : undefined}
      >
        <View style={{ gap: 5 }}>
          <Text accessibilityRole="header" style={{ fontSize: 32, fontWeight: "800", color: palette.textPrimary }}>revolve.</Text>
          <Text style={{ color: palette.textSecondary, fontSize: 16 }}>Your local music library</Text>
        </View>
        <ActionButton label="Open offline library" onPress={() => router.push("/library")} disabled={loading} />
        <ActionButton label="Open mixes & playlists" onPress={() => router.push({ pathname: "/mixes", params: mode === "demo" ? { mode: "demo" } : {} })} disabled={loading} />
        <ActionButton label="Edit Home" onPress={() => router.push({ pathname: "/home-editor", params: mode === "demo" ? { mode: "demo" } : { mode: "cached" } })} disabled={loading} />
        <ActionButton label="History & enrichment" onPress={() => router.push({ pathname: "/integrations", params: mode === "demo" ? { mode: "demo" } : { mode: "cached" } })} disabled={loading} />
        <ActionButton label="Personal data backup" onPress={() => router.push("/personal-data")} disabled={loading} />
        <ActionButton label="App Settings" onPress={() => router.push("/settings")} />
        {__DEV__ && <ActionButton label="Open playback demo" onPress={() => router.push("/playback-demo")} disabled={loading} />}
        {!mode && <HomeRails allowDemo={__DEV__} />}

        {!mode && (
          <View style={{ gap: 10 }}>
            <Text style={{ fontSize: 16, fontWeight: "600", color: palette.textPrimary }}>Sonos on local Wi-Fi</Text>
            <Text style={{ color: palette.textSecondary, lineHeight: 20 }}>
              Allow Revolve to access your local network when iOS asks. Revolve discovers your Sonos household automatically—solo rooms, grouped rooms, stereo pairs, and bonded home theatre speakers all work.
            </Text>
            <ActionButton label="Discover Sonos and browse albums" primary onPress={() => connectAndLoad("sonos")} disabled={loading} />
            <ActionButton
              label={showManualIp ? "Hide manual IP option" : "Enter speaker IP manually"}
              onPress={() => setShowManualIp(open => !open)}
              disabled={loading}
            />
            {showManualIp && (
              <View style={{ gap: 8, backgroundColor: palette.surface, borderRadius: 12, padding: 14 }}>
                <Text style={{ color: palette.textSecondary, fontSize: 14 }}>
                  Optional fallback for multi-VLAN networks where Bonjour does not cross subnets:
                </Text>
                <TextInput
                  accessibilityLabel="Sonos speaker IP address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="numbers-and-punctuation"
                  onChangeText={setManualIp}
                  placeholder="e.g. 192.168.1.50"
                  style={{
                    borderColor: palette.border,
                    borderRadius: 8,
                    borderWidth: 1,
                    minHeight: 44,
                    paddingHorizontal: 12,
                    color: palette.textPrimary,
                    backgroundColor: palette.elevated,
                  }}
                  value={manualIp}
                />
                <ActionButton
                  label="Connect using IP"
                  onPress={() => connectAndLoad("sonos", manualIp)}
                  disabled={loading || manualIp.trim().length === 0}
                />
              </View>
            )}
            {__DEV__ && <ActionButton label="Open demo library" onPress={() => connectAndLoad("demo")} disabled={loading} />}
          </View>
        )}

        {mode && (
          <View style={{ gap: 8 }}>
            <Text style={{ color: palette.textSecondary }}>
              {mode === "demo"
                ? "Demo library · No speaker connected"
                : selectedRoom
                  ? `Sonos · ${selectedRoom.name} (${selectedRoom.host})`
                  : "Sonos · Connected"}
            </Text>
            {mode === "sonos" && topology && topology.visibleRooms.length > 1 && (
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 14, fontWeight: "600", color: palette.textPrimary }}>Rooms in your household</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {topology.visibleRooms.map(room => {
                    const active = selectedRoom?.uuid === room.uuid;
                    return (
                      <Pressable
                        key={room.uuid}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active, disabled: loading }}
                        disabled={loading || active}
                        onPress={() => void switchRoom(room)}
                        style={{
                          minHeight: 40,
                          justifyContent: "center",
                          paddingHorizontal: 12,
                          paddingVertical: 6,
                          borderRadius: 999,
                          backgroundColor: active ? palette.accent : palette.elevated,
                        }}
                      >
                        <Text style={{ color: active ? palette.onAccent : palette.textPrimary, fontWeight: "600", fontSize: 14 }}>
                          {room.name}{room.isCoordinator ? "" : " · grouped"}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}
            <ActionButton label={selectedAlbum ? "Back to albums" : "Connection options"} disabled={loading} onPress={() => {
              if (busyRef.current) return;
              if (selectedAlbum) setSelectedAlbum(null);
              else resetLibrary();
            }} />
          </View>
        )}

        {playerState && (
          <View accessibilityLiveRegion="polite" style={{ backgroundColor: palette.surface, borderRadius: 12, padding: 16, gap: 8 }}>
            <Text accessibilityRole="header" style={{ fontSize: 18, fontWeight: "700", color: palette.textPrimary }}>Now playing</Text>
            <Text style={{ color: palette.textPrimary }}>{playerState.title ?? "Nothing playing"}</Text>
            <Text style={{ color: palette.textSecondary }}>State: {playerState.status} · Queue: {playerState.queueCount}</Text>
            {playerState.playMode && <Text style={{ color: palette.textSecondary }}>Play mode: {playerState.playMode}</Text>}
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}><ActionButton label="Play" onPress={() => control("play")} disabled={loading || playerState.queueCount === 0 || playerState.status === "playing"} /></View>
              <View style={{ flex: 1 }}><ActionButton label="Pause" onPress={() => control("pause")} disabled={loading || playerState.status !== "playing"} /></View>
              <View style={{ flex: 1 }}><ActionButton label="Stop" onPress={() => control("stop")} disabled={loading} /></View>
            </View>
            <ActionButton label="Refresh player state" onPress={() => void runExclusive(refreshState)} disabled={loading} />
          </View>
        )}

        {error && (
          <View accessibilityRole="alert" style={{ backgroundColor: palette.elevated, borderRadius: 10, padding: 14, gap: 6 }}>
            <Text style={{ color: palette.danger, fontWeight: "700" }}>Couldn’t complete the request</Text>
            <Text style={{ color: palette.danger }}>{error}</Text>
            {mode === "sonos" && !selectedAlbum && albums.length === 0 &&
              <Text style={{ color: palette.danger }}>Check Wi-Fi and Revolve’s Local Network permission in Settings.</Text>}
            {mode && <ActionButton label="Refresh" onPress={refreshAll} disabled={loading} />}
          </View>
        )}

        {loading && (
          <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <ActivityIndicator />
            <Text>{refreshing ? "Refreshing library and player…" : "Loading…"}</Text>
          </View>
        )}

        {!selectedAlbum && albums.length > 0 && (
          <View style={{ gap: 12 }}>
            <Text accessibilityRole="header" style={{ fontSize: 23, fontWeight: "700", color: palette.textPrimary }}>Albums</Text>
            {albums.map((album) => (
              <Pressable
                key={album.id}
                accessibilityRole="button"
                accessibilityLabel={`${album.title} by ${album.artist}`}
                accessibilityState={{ disabled: loading }}
                disabled={loading}
                onPress={() => selectAlbum(album)}
                style={{ backgroundColor: palette.surface, borderRadius: 12, padding: 15, borderWidth: 1, borderColor: palette.border }}
              >
                <Text style={{ fontSize: 17, fontWeight: "700", color: palette.textPrimary }}>{album.title}</Text>
                <Text style={{ marginTop: 4, color: palette.textSecondary }}>{album.artist}</Text>
              </Pressable>
            ))}
            {nextCursor && <ActionButton label="Load more albums" onPress={loadMore} disabled={loading} />}
          </View>
        )}

        {!loading && mode && albums.length === 0 && !error && (
          <View style={{ backgroundColor: palette.surface, borderRadius: 12, padding: 16, gap: 6 }}>
            <Text style={{ fontSize: 18, fontWeight: "700", color: palette.textPrimary }}>No albums found</Text>
            <Text style={{ color: palette.textSecondary }}>Pull down to refresh the library.</Text>
          </View>
        )}

        {selectedAlbum && (
          <View style={{ backgroundColor: palette.surface, borderRadius: 14, padding: 16, gap: 12 }}>
            <Text accessibilityRole="header" style={{ fontSize: 24, fontWeight: "800", color: palette.textPrimary }}>{selectedAlbum.title}</Text>
            <Text style={{ color: palette.textSecondary, fontSize: 16 }}>{selectedAlbum.artist}</Text>
            {mode === "sonos" && playerState && !canEditQueue && <Text style={{ color: palette.textSecondary }}>Stop Sonos before editing its queue.</Text>}
            <ActionButton label="Play album" primary onPress={() => confirmPlay(selectedAlbum)} disabled={loading || !canEditQueue || selectedAlbum.tracks.length === 0} />
            <ActionButton label="Add album to queue" onPress={() => confirmAppend(selectedAlbum)} disabled={loading || !canEditQueue || selectedAlbum.tracks.length === 0} />
            <Text style={{ fontWeight: "700", marginTop: 4, color: palette.textPrimary }}>Tracks ({selectedAlbum.tracks.length})</Text>
            {selectedAlbum.tracks.map((track) => (
              <View key={track.id} style={{ borderTopWidth: 1, borderColor: palette.border, paddingTop: 10, gap: 8 }}>
                <Text style={{ fontSize: 16, color: palette.textPrimary }}>{track.disc}.{track.position}  {track.title}</Text>
                <ActionButton label={`Play ${track.title}`} accessibilityLabel={`Play ${track.title}, disc ${track.disc}, track ${track.position}`} onPress={() => confirmPlay(selectedAlbum, track.id)} disabled={loading || !canEditQueue} />
              </View>
            ))}
            {selectedAlbum.tracks.length === 0 && <Text style={{ color: palette.textSecondary }}>No tracks in this album.</Text>}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
