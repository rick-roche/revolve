import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, useColorScheme, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { resolveColorScheme, TAB_BAR_CLEARANCE, theme } from "../../src/components/theme";
import NowPlayingBar from "../../src/components/NowPlayingBar";
import { SonosArtwork } from "../../src/components/SonosArtwork";
import { CompactEmptyState, SearchIcon } from "../../src/components/ui";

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
    let active = true;
    queueMicrotask(() => {
      if (active) setLibraryState(lease);
    });
    return () => {
      active = false;
      lease.close();
    };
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
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 20, gap: 16, paddingBottom: TAB_BAR_CLEARANCE + 84 }}>
        <Text accessibilityRole="header" style={{ fontSize: 30, lineHeight: 36, letterSpacing: -0.5, fontWeight: "700", color: colors.textPrimary }}>Search</Text>
        <View style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.surface, borderRadius: 10, borderWidth: 1, borderColor: colors.hairline, paddingHorizontal: 12 }}>
          <SearchIcon color={colors.textTertiary} />
          <TextInput
            accessibilityLabel="Search local library"
            placeholder="Albums, artists, tracks, genres"
            returnKeyType="search"
            value={query}
            onChangeText={setQuery}
            placeholderTextColor={colors.textSecondary}
            style={{ minHeight: 42, flex: 1, color: colors.textPrimary }}
          />
          {query.length > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setQuery("")} style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}><Text style={{ color: colors.textSecondary, fontSize: 20 }}>×</Text></Pressable>}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" contentContainerStyle={{ gap: 8 }}>
          {(["All", "Albums", "Artists", "Tracks", "Genres"] as const).map(option => (
            <Pressable key={option} accessibilityRole="button" accessibilityState={{ selected: category === option }} onPress={() => setCategory(option)}
              style={{ minHeight: 40, justifyContent: "center", paddingHorizontal: 16, borderRadius: 20, backgroundColor: category === option ? colors.accent : colors.surface, borderWidth: category === option ? 0 : 1, borderColor: colors.hairline }}>
              <Text style={{ color: category === option ? colors.onAccent : colors.textPrimary, fontWeight: category === option ? "700" : "500" }}>{option}</Text>
            </Pressable>
          ))}
        </ScrollView>
        {!library && !error && <ActivityIndicator color={colors.accent} accessibilityLabel="Opening local library" />}
        {error && <Text accessibilityRole="alert" style={{ color: colors.textPrimary }}>{error}</Text>}
        {library && !library.getRevision() && <CompactEmptyState message="Your local library is empty. Import music from the Library tab to search it." />}
        {settledQuery.length > 0 && visibleGroups.every(group => group.items.length === 0) && Boolean(library?.getRevision()) && (
          <CompactEmptyState message={`No matches for “${settledQuery}”`} />
        )}
        {visibleGroups.map(group => group.items.length > 0 && (
          <View key={group.title} style={{ gap: 0 }}>
            <Text accessibilityRole="header" style={{ fontSize: 18, lineHeight: 24, fontWeight: "600", color: colors.textPrimary, paddingBottom: 8 }}>{group.title}</Text>
            {group.items.map(item => (
              <Pressable
                key={item.key}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                onPress={() => router.push(item.route())}
                style={{ minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.hairline }}
              >
                {group.title !== "Genres" && <SonosArtwork path={item.artworkUri} {...(item.artworkUris ? { paths: item.artworkUris } : {})} label={item.label} seed={item.key} size={48} circular={group.title === "Artists"} demo={mode === "demo"} />}
                <Text numberOfLines={2} style={{ flex: 1, color: colors.textPrimary, fontSize: 15, lineHeight: 20, fontWeight: "500" }}>{item.label}</Text>
              </Pressable>
            ))}
          </View>
        ))}
      </ScrollView>
      <NowPlayingBar />
    </SafeAreaView>
  );
}
