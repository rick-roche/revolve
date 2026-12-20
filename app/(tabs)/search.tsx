import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { openMobileLibrary } from "../../src/application/mobile-library";
import {
  getActiveLibraryMode,
  resolveSearchLibraryMode,
  subscribeToActiveLibraryMode,
} from "../../src/navigation/active-library-mode";
import { libraryGenreHref } from "../../src/navigation/library-routes";
import { acquireSearchLibrary, resolveSearchLibraryState } from "../../src/navigation/search-library-state";

type Library = ReturnType<typeof openMobileLibrary>;

export default function SearchScreen() {
  const router = useRouter();
  const genreSelectionId = useRef(0);
  const activeMode = useSyncExternalStore(subscribeToActiveLibraryMode, getActiveLibraryMode);
  const mode = resolveSearchLibraryMode(activeMode, __DEV__);
  const [libraryState, setLibraryState] = useState<ReturnType<typeof acquireSearchLibrary<Library>>>();
  const currentLibraryState = resolveSearchLibraryState(mode, libraryState);
  const library = currentLibraryState && "library" in currentLibraryState ? currentLibraryState.library : undefined;
  const error = currentLibraryState && "error" in currentLibraryState ? currentLibraryState.error : undefined;
  const [query, setQuery] = useState("");
  const [settledQuery, setSettledQuery] = useState("");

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
    { title: "Albums", items: results.albums.map(item => ({ key: item.id, label: `${item.title} · ${item.artistName ?? "Unknown artist"}`, route: () => ({ pathname: "/library" as const, params: { mode, albumId: item.id } }) })) },
    { title: "Artists", items: results.artists.map(item => ({ key: item.id, label: item.name, route: () => ({ pathname: "/library" as const, params: { mode, artistId: item.id } }) })) },
    { title: "Tracks", items: results.tracks.map(item => ({ key: item.id, label: `${item.title} · ${item.albumTitle}`, route: () => ({ pathname: "/library" as const, params: { mode, albumId: item.albumId } }) })) },
    { title: "Genres", items: results.genres.map(item => ({ key: item.id, label: item.name, route: () => libraryGenreHref(mode, item.id, String(++genreSelectionId.current)) })) },
  ];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#f8f8fb" }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
        <Text accessibilityRole="header" style={{ fontSize: 26, fontWeight: "700" }}>Search</Text>
        <TextInput
          accessibilityLabel="Search local library"
          placeholder="Albums, artists, tracks, genres"
          returnKeyType="search"
          value={query}
          onChangeText={setQuery}
          style={{ minHeight: 48, backgroundColor: "white", borderRadius: 10, paddingHorizontal: 14 }}
        />
        {!library && !error && <ActivityIndicator accessibilityLabel="Opening local library" />}
        {error && <Text accessibilityRole="alert">{error}</Text>}
        {library && !library.getRevision() && <Text>Your local library is empty. Import music from the Library tab to search it.</Text>}
        {settledQuery.length > 0 && groups.every(group => group.items.length === 0) && Boolean(library?.getRevision()) && (
          <Text>No results found</Text>
        )}
        {groups.map(group => group.items.length > 0 && (
          <View key={group.title} style={{ gap: 6 }}>
            <Text accessibilityRole="header" style={{ fontSize: 18, fontWeight: "700" }}>{group.title}</Text>
            {group.items.map(item => (
              <Pressable
                key={item.key}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                onPress={() => router.push(item.route())}
                style={{ minHeight: 48, justifyContent: "center", backgroundColor: "white", borderRadius: 10, padding: 12 }}
              >
                <Text>{item.label}</Text>
              </Pressable>
            ))}
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
