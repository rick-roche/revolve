import Constants from "expo-constants";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { openMobileLibrary } from "../src/application/mobile-library";
import { theme, typography } from "../src/components/theme";

type CatalogueStatus =
  | { kind: "loading" }
  | { kind: "empty" }
  | { kind: "published"; publishedAt: string; albumCount: number; artistCount: number; trackCount: number }
  | { kind: "error" };

export default function Settings() {
  const router = useRouter();
  const version = Constants.expoConfig?.version;
  const colors = theme.light;
  const [catalogueStatus, setCatalogueStatus] = useState<CatalogueStatus>({ kind: "loading" });

  useFocusEffect(useCallback(() => {
    try {
      const library = openMobileLibrary("sonos");
      try {
        const revision = library.getCatalogueRevision();
        if (!revision) {
          setCatalogueStatus({ kind: "empty" });
        } else if (
          typeof revision.publishedAt === "string" &&
          Number.isSafeInteger(revision.albumCount) && Number(revision.albumCount) >= 0 &&
          Number.isSafeInteger(revision.artistCount) && Number(revision.artistCount) >= 0 &&
          Number.isSafeInteger(revision.trackCount) && Number(revision.trackCount) >= 0
        ) {
          setCatalogueStatus({
            kind: "published",
            publishedAt: revision.publishedAt,
            albumCount: Number(revision.albumCount),
            artistCount: Number(revision.artistCount),
            trackCount: Number(revision.trackCount),
          });
        } else {
          setCatalogueStatus({ kind: "error" });
        }
      } finally {
        library.close();
      }
    } catch {
      setCatalogueStatus({ kind: "error" });
    }
  }, []));

  const link = (label: string, onPress: () => void) => (
    <Pressable
      accessibilityRole="link"
      onPress={onPress}
      style={{ minHeight: 48, justifyContent: "center", padding: 16, backgroundColor: colors.surface, borderRadius: 8 }}
    >
      <Text style={{ color: colors.textPrimary, fontSize: typography.body }}>{label}</Text>
    </Pressable>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
        <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typography.page, fontWeight: "700" }}>Settings</Text>
        <Text style={{ color: colors.textSecondary, fontSize: typography.body }}>
          Version: {version || "Version unavailable"}
        </Text>
        <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typography.body, fontWeight: "700" }}>
          Last local catalogue
        </Text>
        {catalogueStatus.kind === "published" ? (
          <>
            <Text style={{ color: colors.textSecondary, fontSize: typography.body }}>Published: {catalogueStatus.publishedAt}</Text>
            <Text style={{ color: colors.textSecondary, fontSize: typography.body }}>
              Albums: {catalogueStatus.albumCount} · Artists: {catalogueStatus.artistCount} · Tracks: {catalogueStatus.trackCount}
            </Text>
          </>
        ) : catalogueStatus.kind === "empty" ? (
          <Text style={{ color: colors.textSecondary, fontSize: typography.body }}>No local catalogue has been published yet.</Text>
        ) : catalogueStatus.kind === "error" ? (
          <Text style={{ color: colors.textSecondary, fontSize: typography.body }}>Catalogue status unavailable. Try again when the local library is available.</Text>
        ) : (
          <Text style={{ color: colors.textSecondary, fontSize: typography.body }}>Loading local catalogue status…</Text>
        )}
        {link("History & enrichment", () => router.push("/integrations"))}
        {link("Personal data", () => router.push("/personal-data"))}
      </ScrollView>
    </SafeAreaView>
  );
}
