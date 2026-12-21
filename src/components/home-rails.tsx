import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useColorScheme, useWindowDimensions } from "react-native";
import { createMobileArtwork } from "../application/mobile-artwork";
import { useOptionalSonosSession } from "../application/sonos-session-context";
import { openMobileLibrary, type LibraryMode } from "../application/mobile-library";
import { AlbumArtwork, CachedAlbumArtwork } from "./AlbumArtwork";
import { railCardWidth, resolveColorScheme, theme, typeScale } from "./theme";
import { CompactEmptyState, SectionHeader } from "./ui";

type Rails = NonNullable<ReturnType<ReturnType<typeof openMobileLibrary>["getHomeRails"]>>;
const emptyCopy: Record<string, string> = {
  "recently-added": "No known addition dates yet. Albums detected after your first import can appear here as First seen.",
  new: "No albums with a known original release date on or before today.",
  rediscover: "No albums with a last recorded play more than 90 days ago. Try Random albums below.",
  "random-albums": "No albums in this library.",
  "random-artists": "No artists in this library.",
  "favourite-albums": "No favourite albums yet.",
};

function RailsForLibrary({ mode, retry }: { mode: LibraryMode; retry: () => void }) {
  const session = useOptionalSonosSession();
  const router = useRouter();
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  const styles = createStyles(colors);
  const { width } = useWindowDimensions();
  const cardWidth = railCardWidth(width, 12);
  const artworkHost = session?.status === "connected" ? session.activeRoom?.host ?? null : null;
  const resolveArtwork = useMemo(() => createMobileArtwork(!!artworkHost, artworkHost), [artworkHost]);
  const [rails, setRails] = useState<Rails | null>();
  const [failed, setFailed] = useState(false);

  useFocusEffect(useCallback(() => {
    const request = new AbortController();
    async function load() {
      try {
        const library = openMobileLibrary(mode);
        try {
          let preview = library.getHomeRails();
          if (preview === null && mode === "demo") {
            await library.refresh(request.signal);
            if (request.signal.aborted) return;
            preview = library.getHomeRails();
          }
          if (!request.signal.aborted) {
            setRails(preview);
            setFailed(false);
          }
        } finally {
          library.close();
        }
      } catch {
        if (!request.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => request.abort();
  }, [mode]));

  return (
    <>
      {failed && (
        <View style={styles.section}>
          <Text accessibilityRole="alert" style={styles.copy}>Couldn’t open the Home previews.</Text>
          <Pressable accessibilityRole="button" onPress={retry} style={styles.button}>
            <Text style={styles.buttonText}>Retry Home previews</Text>
          </Pressable>
        </View>
      )}
      {!failed && rails === undefined && <ActivityIndicator accessibilityLabel="Loading Home previews" />}
      {!failed && rails === null && (
        <Text style={styles.copy}>No catalogue is saved yet. Open the offline library to import from Sonos.</Text>
      )}
      {rails?.map(rail => (
        <View key={rail.id} style={styles.section}>
          <SectionHeader title={rail.title} {...(rail.isRandom && rail.items.length > 0 ? { onRefresh: () => {
              try {
                const library = openMobileLibrary(mode);
                try {
                  library.refreshHomeRail(rail.id);
                  setRails(current => current?.map(item => item.id === rail.id ? library.getHomeRails()?.find(next => next.id === rail.id) ?? item : item) ?? current);
                } finally {
                  library.close();
                }
              } catch {
                setFailed(true);
              }
            } } : {})} {...(rail.items.length > 0 ? { onViewAll: () => router.push({
            pathname: "/section", params: { mode: mode === "demo" ? "demo" : "cached", railId: rail.id },
          }) } : {})} />
          {rail.items.length === 0 ? <CompactEmptyState message={emptyCopy[rail.id] ?? "Nothing here yet."} /> : (
            <ScrollView horizontal contentContainerStyle={styles.cards} showsHorizontalScrollIndicator={false}>
              {rail.items.map(item => (
                <Pressable key={item.id} accessibilityRole="button" style={[styles.card, { width: cardWidth }]}
                  accessibilityLabel={[item.title, item.subtitle, item.detail].filter(Boolean).join(", ")}
                  onPress={() => router.push({
                    pathname: "/library", params: { mode, [item.entity === "album" ? "albumId" : item.entity === "artist" ? "artistId" : "trackId"]: item.id },
                  })}>
                  {mode === "demo"
                    ? <AlbumArtwork label={item.title} uri={null} seed={item.id} size={cardWidth} circular={item.entity === "artist"} />
                    : <CachedAlbumArtwork path={item.artworkUri} label={item.title} resolve={resolveArtwork} size={cardWidth} />}
                  <Text numberOfLines={2} style={styles.title}>{item.title}</Text>
                  {item.subtitle && <Text numberOfLines={1} style={styles.copy}>{item.subtitle}</Text>}
                  {item.detail && <Text numberOfLines={1} style={styles.copy}>{item.detail}</Text>}
                </Pressable>
              ))}
            </ScrollView>
          )}
        </View>
      ))}
    </>
  );
}

export function HomeRails({ allowDemo }: { allowDemo: boolean }) {
  const [mode, setMode] = useState<LibraryMode>("sonos");
  const [attempt, setAttempt] = useState(0);
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  const styles = createStyles(colors);
  return (
    <View style={styles.section}>
      {allowDemo && (
        <Pressable accessibilityRole="button" onPress={() => setMode(mode === "demo" ? "sonos" : "demo")} style={styles.button}>
          <Text style={styles.buttonText}>{mode === "demo" ? "Show saved Sonos previews" : "Show demo previews"}</Text>
        </Pressable>
      )}
      {mode === "demo" && <Text style={styles.copy}>Demo library · No speaker connected</Text>}
      <RailsForLibrary key={`${mode}:${attempt}`} mode={mode} retry={() => setAttempt(value => value + 1)} />
    </View>
  );
}

function createStyles(colors: typeof theme.light | typeof theme.dark) {
  return StyleSheet.create({
    section: { gap: 12 },
    heading: { color: colors.textPrimary, fontSize: typeScale.section.size, lineHeight: typeScale.section.line, fontWeight: "600" },
    copy: { color: colors.textSecondary, fontSize: 15 },
    button: { minHeight: 48, justifyContent: "center", padding: 12, borderRadius: 10, backgroundColor: colors.elevated },
    buttonText: { color: colors.textPrimary, fontSize: 16, fontWeight: "600" },
    cards: { gap: 12, paddingBottom: 4 },
    card: { gap: 4 },
    title: { color: colors.textPrimary, fontSize: typeScale.railTitle.size, lineHeight: typeScale.railTitle.line, fontWeight: "500" },
  });
}
