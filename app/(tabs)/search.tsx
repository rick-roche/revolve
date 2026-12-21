import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, useColorScheme, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { resolveColorScheme, TAB_BAR_CLEARANCE, theme } from "../../src/components/theme";
import NowPlayingBar from "../../src/components/NowPlayingBar";
import { SonosArtwork } from "../../src/components/SonosArtwork";

import { openMobileLibrary } from "../../src/application/mobile-library";
import {
  getActiveLibraryMode,
  resolveSearchLibraryMode,
  subscribeToActiveLibraryMode,
} from "../../src/navigation/active-library-mode";
import { libraryGenreHref } from "../../src/navigation/library-routes";
import { acquireSearchLibrary, resolveSearchLibraryState } from "../../src/navigation/search-library-state";

type Library = ReturnType<typeof openMobileLibrary>;
type SearchCategory = "All" | "Albums" | "Artists" | "Tracks" | "Genres";

export default function SearchScreen() {
  const router = useRouter();
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  const genreSelectionId = useRef(0);
  const activeMode = useSyncExternalStore(subscribeToActiveLibraryMode, getActiveLibraryMode);
  const mode = resolveSearchLibraryMode(activeMode, __DEV__);
  const [libraryState, setLibraryState] = useState<ReturnType<typeof acquireSearchLibrary<Library>>>();
  const currentLibraryState = resolveSearchLibraryState(mode, libraryState);
  const library = currentLibraryState && "library" in currentLibraryState ? currentLibraryState.library : undefined;
  const error = currentLibraryState && "error" in currentLibraryState ? currentLibraryState.error : undefined;
  const [query, setQuery] = useState("");
  const [settledQuery, setSettledQuery] = useState("");
  const [category, setCategory] = useState<SearchCategory>("All");

  useEffect(() => {
    const lease = acquireSearchLibrary(mode, () => openMobileLibrary(mode));
    setLibraryState(lease);
    return lease.close;
  }, [mode]);

  useEffect(() => {
    const timer = setTimeout(() => setSettledQuery(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);

  const results = useMemo(
    () => library && settledQuery ? library.queries.search(settledQuery) : { albums: [], artists: [], genres: [], tracks: [] },
    [library, settledQuery],
  );
  const groups = [
    { title: "Albums", items: results.albums.map(item => ({ key: item.id, label: `${item.title} · ${item.artistName ?? "Unknown artist"}`, artworkUri: item.artworkUri, artworkUris: undefined, route: () => ({ pathname: "/library" as const, params: { mode, albumId: item.id } }) })) },
    { title: "Artists", items: results.artists.map(item => ({ key: item.id, label: item.name, artworkUri: item.artworkUri, artworkUris: item.artworkUris, route: () => ({ pathname: "/library" as const, params: { mode, artistId: item.id } }) })) },
    { title: "Tracks", items: results.tracks.map(item => ({ key: item.id, label: `${item.title} · ${item.albumTitle}`, artworkUri: null, artworkUris: undefined, route: () => ({ pathname: "/library" as const, params: { mode, albumId: item.albumId } }) })) },
    { title: "Genres", items: results.genres.map(item => ({ key: item.id, label: item.name, artworkUri: null, artworkUris: undefined, route: () => libraryGenreHref(mode, item.id, String(++genreSelectionId.current)) })) },
  ];
  const visibleGroups = category === "All" ? groups : groups.filter(group => group.title === category);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: TAB_BAR_CLEARANCE + 84 }}>
        <Text accessibilityRole="header" style={{ fontSize: 26, fontWeight: "700", color: colors.textPrimary }}>Search</Text>
        <TextInput
          accessibilityLabel="Search local library"
          placeholder="Albums, artists, tracks, genres"
          returnKeyType="search"
          value={query}
          onChangeText={setQuery}
          placeholderTextColor={colors.textSecondary}
          style={{ minHeight: 48, backgroundColor: colors.surface, color: colors.textPrimary, borderRadius: 16, paddingHorizontal: 14 }}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" contentContainerStyle={{ gap: 8 }}>
          {(["All", "Albums", "Artists", "Tracks", "Genres"] as const).map(option => (
            <Pressable key={option} accessibilityRole="button" accessibilityState={{ selected: category === option }} onPress={() => setCategory(option)}
              style={{ minHeight: 40, justifyContent: "center", paddingHorizontal: 16, borderRadius: 20, backgroundColor: category === option ? colors.raised : colors.surface, borderWidth: 1, borderColor: category === option ? colors.accent : colors.border }}>
              <Text style={{ color: colors.textPrimary }}>{option}</Text>
            </Pressable>
          ))}
        </ScrollView>
        {!library && !error && <ActivityIndicator color={colors.accent} accessibilityLabel="Opening local library" />}
        {error && <Text accessibilityRole="alert" style={{ color: colors.textPrimary }}>{error}</Text>}
        {library && !library.getRevision() && <Text style={{ color: colors.textSecondary }}>Your local library is empty. Import music from the Library tab to search it.</Text>}
        {settledQuery.length > 0 && visibleGroups.every(group => group.items.length === 0) && Boolean(library?.getRevision()) && (
          <Text style={{ color: colors.textSecondary }}>No matches for “{settledQuery}”</Text>
        )}
        {visibleGroups.map(group => group.items.length > 0 && (
          <View key={group.title} style={{ gap: 6 }}>
            <Text accessibilityRole="header" style={{ fontSize: 18, fontWeight: "700", color: colors.textPrimary }}>{group.title}</Text>
            {group.items.map(item => (
              <Pressable
                key={item.key}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                onPress={() => router.push(item.route())}
                style={{ minHeight: 48, justifyContent: "center", backgroundColor: colors.surface, borderRadius: 16, padding: 12, ...(group.title === "Albums" ? { flexDirection: "row" as const, alignItems: "center" as const, gap: 10 } : {}) }}
              >
                {group.title === "Albums" && <SonosArtwork path={item.artworkUri} label={item.label} seed={item.key} size={44} demo={mode === "demo"} />}
                {group.title === "Artists" && <SonosArtwork path={item.artworkUri} {...(item.artworkUris ? { paths: item.artworkUris } : {})} label={item.label} seed={item.key} size={44} circular demo={mode === "demo"} />}
                <Text style={{ color: colors.textPrimary }}>{item.label}</Text>
              </Pressable>
            ))}
          </View>
        ))}
      </ScrollView>
      <NowPlayingBar />
    </SafeAreaView>
  );
}
