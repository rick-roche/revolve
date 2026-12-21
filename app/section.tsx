import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useColorScheme } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { openMobileLibrary, type LibraryMode } from "../src/application/mobile-library";
import { SonosArtwork } from "../src/components/SonosArtwork";
import { isDemoModeBlocked, isDemoModeInput } from "../src/routes/demo-mode";
import { TAB_BAR_CLEARANCE, theme } from "../src/components/theme";

type RailId = "recently-added" | "new" | "rediscover" | "random-albums" | "random-artists" | "favourite-albums";
type Page = NonNullable<ReturnType<ReturnType<typeof openMobileLibrary>["getHomeRailPage"]>>;

export default function SectionScreen() {
  const params = useLocalSearchParams<{ mode?: string; railId?: string }>();
  if (isDemoModeBlocked(params.mode)) return <Redirect href="/" />;
  const railId = params.railId as RailId | undefined;
  return <SectionContent mode={isDemoModeInput(params.mode) ? "demo" : "sonos"} {...(railId ? { railId } : {})} />;
}

function SectionContent({ mode, railId }: { mode: LibraryMode; railId?: RailId }) {
  const router = useRouter();
  const palette = theme[useColorScheme() === "dark" ? "dark" : "light"];
  const [page, setPage] = useState<Page>();
  const [items, setItems] = useState<Page["items"]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const loadFirst = useCallback(() => {
    setLoading(true); setError(false);
    try {
      if (!railId) throw new Error("Invalid section");
      const library = openMobileLibrary(mode);
      try {
        const result = library.getHomeRailPage(railId, { pageSize: 20 });
        if (!result) throw new Error("Invalid section");
        setPage(result); setItems(result.items); setCursor(result.nextCursor);
      } finally { library.close(); }
    } catch { setError(true); }
    finally { setLoading(false); }
  }, [mode, railId]);
  useEffect(() => { loadFirst(); }, [loadFirst]);
  const loadMore = () => {
    if (!railId || !cursor || !page) return;
    try {
      const library = openMobileLibrary(mode);
      try {
        const result = library.getHomeRailPage(railId, { pageSize: 20, cursor });
        if (!result || result.revision !== page.revision || result.seed !== page.seed) throw new Error("Stale section");
        setItems(current => [...current, ...result.items]); setCursor(result.nextCursor);
      } finally { library.close(); }
    } catch { setError(true); }
  };
  const refresh = () => {
    if (!railId) return;
    try {
      const library = openMobileLibrary(mode);
      try { library.refreshHomeRail(railId); } finally { library.close(); }
      loadFirst();
    } catch { setError(true); }
  };
  return <SafeAreaView style={[styles.screen, { backgroundColor: palette.canvas }]}>
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: TAB_BAR_CLEARANCE + 84 }]}>
      <Pressable accessibilityRole="button" onPress={() => router.back()} style={[styles.button, { backgroundColor: palette.surface }]}><Text style={[styles.buttonText, { color: palette.textPrimary }]}>Back</Text></Pressable>
      <Text accessibilityRole="header" style={[styles.heading, { color: palette.textPrimary }]}>{page?.title ?? "Section"}</Text>
      {railId && ["rediscover", "random-albums", "random-artists"].includes(railId) && <Pressable accessibilityRole="button" onPress={refresh} style={[styles.button, { backgroundColor: palette.surface }]}><Text style={[styles.buttonText, { color: palette.textPrimary }]}>Refresh</Text></Pressable>}
      {page && <Text style={[styles.copy, { color: palette.textSecondary }]}>{page.totalMatches} matches</Text>}
      {loading && <ActivityIndicator accessibilityLabel="Loading section" />}
      {error && <><Text accessibilityRole="alert" style={[styles.copy, { color: palette.textSecondary }]}>This section changed or could not be loaded.</Text><Pressable accessibilityRole="button" onPress={loadFirst} style={[styles.button, { backgroundColor: palette.surface }]}><Text style={[styles.buttonText, { color: palette.textPrimary }]}>Reload section</Text></Pressable></>}
      {!loading && !error && items.length === 0 && <Text style={[styles.copy, { color: palette.textSecondary }]}>No matching items in this section.</Text>}
      {items.map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={item.title} style={styles.item} onPress={() => router.push({ pathname: "/library", params: { mode: mode === "demo" ? "demo" : "cached", [item.entity === "album" ? "albumId" : item.entity === "artist" ? "artistId" : "trackId"]: item.id } })}>
        <SonosArtwork path={item.artworkUri} {...(item.artworkUris ? { paths: item.artworkUris } : {})} label={item.title} seed={item.id} size={80} circular={item.entity === "artist"} demo={mode === "demo"} />
        <Text style={[styles.buttonText, { color: palette.textPrimary }]}>{item.title}</Text>
      </Pressable>)}
      {!loading && !error && cursor && <Pressable accessibilityRole="button" onPress={loadMore} style={[styles.button, { backgroundColor: palette.surface }]}><Text style={[styles.buttonText, { color: palette.textPrimary }]}>Load more</Text></Pressable>}
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, content: { flex: 1, padding: 16, gap: 12 },
  heading: { fontSize: 22, fontWeight: "700" }, copy: { fontSize: 16 },
  button: { minHeight: 48, justifyContent: "center", paddingHorizontal: 16, borderRadius: 10 },
  buttonText: { fontSize: 16, fontWeight: "600" }, item: { flexDirection: "row", alignItems: "center", gap: 12, padding: 8 },
});
