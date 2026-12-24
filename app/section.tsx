import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useColorScheme, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { openMobileLibrary, type LibraryMode } from "../src/application/mobile-library";
import { SonosArtwork } from "../src/components/SonosArtwork";
import { isDemoModeBlocked, isDemoModeInput } from "../src/routes/demo-mode";
import { TAB_BAR_CLEARANCE, theme } from "../src/components/theme";

type RailId = "recently-added" | "new" | "rediscover" | "random-albums" | "random-artists" | "random-labels" | "favourite-albums";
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
  const { width: screenWidth } = useWindowDimensions();
  const margin = screenWidth < 375 ? 16 : screenWidth < 480 ? 20 : 24;
  const cardWidth = (screenWidth - 2 * margin - 14) / 2;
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
  useEffect(() => {
    let live = true;
    void Promise.resolve().then(() => { if (live) loadFirst(); });
    return () => { live = false; };
  }, [loadFirst]);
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
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={[styles.button, { backgroundColor: palette.surface, borderColor: palette.hairline }]}><Text style={[styles.buttonText, { color: palette.textPrimary }]}>Back</Text></Pressable>
        {railId && ["rediscover", "random-albums", "random-artists", "random-labels"].includes(railId) && <Pressable accessibilityRole="button" onPress={refresh} style={[styles.refresh, { borderColor: palette.hairline }]}><Text style={{ color: palette.textSecondary, fontSize: 14 }}>Refresh</Text></Pressable>}
      </View>
      <Text accessibilityRole="header" style={[styles.heading, { color: palette.textPrimary }]}>{page?.title ?? "Section"}</Text>
      {page && <Text style={[styles.copy, { color: palette.textSecondary }]}>{page.totalMatches} matches</Text>}
      {loading && <ActivityIndicator accessibilityLabel="Loading section" />}
      {error && <><Text accessibilityRole="alert" style={[styles.copy, { color: palette.textSecondary }]}>This section changed or could not be loaded.</Text><Pressable accessibilityRole="button" onPress={loadFirst} style={[styles.button, { backgroundColor: palette.surface }]}><Text style={[styles.buttonText, { color: palette.textPrimary }]}>Reload section</Text></Pressable></>}
      {!loading && !error && items.length === 0 && <Text style={[styles.copy, { color: palette.textSecondary }]}>No matching items in this section.</Text>}
      <View style={styles.grid}>
      {items.map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={[item.title, item.subtitle, item.detail].filter(Boolean).join(", ")} style={[styles.item, { width: cardWidth }]} onPress={() => router.push({ pathname: "/library", params: { mode: mode === "demo" ? "demo" : "cached", [item.entity === "album" ? "albumId" : item.entity === "artist" ? "artistId" : item.entity === "label" ? "labelId" : "trackId"]: item.id, ...(item.entity === "label" ? { selectionId: String(Date.now()) } : {}) } })}>
        <SonosArtwork path={item.artworkUri} {...(item.artworkUris ? { paths: item.artworkUris } : {})} label={item.title} seed={item.id} size={cardWidth} circular={item.entity === "artist"} demo={mode === "demo"} />
        <Text numberOfLines={2} style={[styles.itemTitle, { color: palette.textPrimary }]}>{item.title}</Text>
        {item.subtitle && <Text numberOfLines={1} style={[styles.subtitle, { color: palette.textSecondary }]}>{item.subtitle}</Text>}
        {item.detail && <Text numberOfLines={1} style={[styles.detail, { color: palette.textTertiary }]}>{item.detail}</Text>}
      </Pressable>)}
      </View>
      {!loading && !error && cursor && <Pressable accessibilityRole="button" onPress={loadMore} style={[styles.button, { backgroundColor: palette.surface }]}><Text style={[styles.buttonText, { color: palette.textPrimary }]}>Load more</Text></Pressable>}
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, content: { paddingHorizontal: 20, paddingTop: 12, gap: 8 },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  heading: { fontSize: 28, lineHeight: 34, fontWeight: "700" }, copy: { fontSize: 13, lineHeight: 18 },
  button: { minHeight: 44, justifyContent: "center", paddingHorizontal: 14, borderRadius: 999, borderWidth: 1 },
  refresh: { minHeight: 40, justifyContent: "center", paddingHorizontal: 14, borderRadius: 999, borderWidth: 1 },
  buttonText: { fontSize: 15, fontWeight: "600" }, grid: { flexDirection: "row", flexWrap: "wrap", gap: 14, marginTop: 8 },
  item: { gap: 3 }, itemTitle: { fontSize: 14, lineHeight: 19, fontWeight: "600", marginTop: 4 },
  subtitle: { fontSize: 13, lineHeight: 18 }, detail: { fontSize: 12, lineHeight: 17 },
});
