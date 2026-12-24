import Constants from "expo-constants";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Appearance, Pressable, ScrollView, Text, useColorScheme } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { openMobileLibrary } from "../src/application/mobile-library";
import type { ColorSchemePreference } from "../src/domain/appearance";
import { radius, resolveColorScheme, spacing, theme, typography } from "../src/components/theme";

type CatalogueStatus =
  | { kind: "loading" }
  | { kind: "empty" }
  | { kind: "published"; publishedAt: string; albumCount: number; artistCount: number; trackCount: number }
  | { kind: "error" };

export default function Settings() {
  const router = useRouter();
  const version = Constants.expoConfig?.version;
  const [appearance, setAppearance] = useState<ColorSchemePreference>("system");
  const [appearanceMessage, setAppearanceMessage] = useState<string | null>(null);
  const colors = theme[resolveColorScheme(appearance, useColorScheme())];
  const [catalogueStatus, setCatalogueStatus] = useState<CatalogueStatus>({ kind: "loading" });

  useFocusEffect(useCallback(() => {
    let appearanceLoaded = false;
    let appearanceCloseFailed = false;
    let loadedAppearance: ColorSchemePreference | undefined;
    try {
      const library = openMobileLibrary("sonos");
      try {
        try {
          loadedAppearance = library.getAppearancePreference();
          appearanceLoaded = true;
        } catch {
          setAppearanceMessage("Appearance could not be loaded.");
        }
        const revision = library.getCatalogueRevision();
        if (!revision) {
          setCatalogueStatus({ kind: "empty" });
        } else if (
          typeof revision.publishedAt === "string" &&
          Number.isFinite(Date.parse(revision.publishedAt)) &&
          new Date(revision.publishedAt).toISOString() === revision.publishedAt &&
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
        try {
          library.close();
        } catch {
          appearanceCloseFailed = true;
        }
      }
    } catch {
      setCatalogueStatus({ kind: "error" });
      setAppearanceMessage("Appearance could not be loaded.");
    }
    if (appearanceLoaded && loadedAppearance) {
      setAppearance(loadedAppearance);
      try {
        Appearance.setColorScheme(loadedAppearance === "system" ? "unspecified" : loadedAppearance);
        setAppearanceMessage(appearanceCloseFailed ? "Appearance applied, but could not be finalized." : null);
      } catch {
        setAppearanceMessage("Appearance could not be applied.");
      }
    }
  }, []));

  const selectAppearance = (preference: ColorSchemePreference) => {
    let library: ReturnType<typeof openMobileLibrary> | undefined;
    let persisted = false;
    let closeFailed = false;
    try {
      library = openMobileLibrary("sonos");
      library.setAppearancePreference(preference);
      persisted = true;
      setAppearance(preference);
    } catch {
      setAppearanceMessage("Appearance could not be saved.");
    }
    try {
      library?.close();
    } catch {
      closeFailed = true;
      if (!persisted) setAppearanceMessage("Appearance could not be saved.");
    }
    if (!persisted) return;
    try {
      Appearance.setColorScheme(preference === "system" ? "unspecified" : preference);
      setAppearanceMessage(closeFailed ? "Appearance applied, but could not be finalized." : "Appearance saved.");
    } catch {
      setAppearanceMessage("Appearance saved, but could not be applied.");
    }
  };

  const link = (label: string, onPress: () => void) => (
    <Pressable
      accessibilityRole="link"
      onPress={onPress}
      style={{ minHeight: 48, justifyContent: "center", padding: spacing.lg, backgroundColor: colors.surface, borderRadius: radius.sheet }}
    >
      <Text style={{ color: colors.textPrimary, fontSize: typography.body }}>{label}</Text>
    </Pressable>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
          style={{
            alignSelf: "flex-start",
            minHeight: 44,
            justifyContent: "center",
            paddingHorizontal: spacing.md,
            borderRadius: radius.control,
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.hairline,
          }}
        >
          <Text style={{ color: colors.textPrimary, fontSize: typography.secondary, fontWeight: "600" }}>Back</Text>
        </Pressable>
        <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typography.page, fontWeight: "700" }}>Settings</Text>
        <Text style={{ color: colors.textSecondary, fontSize: typography.body }}>
          Version: {version || "Version unavailable"}
        </Text>
        <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typography.body, fontWeight: "700" }}>
          Local diagnostics
        </Text>
        <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typography.body, fontWeight: "700" }}>
          Appearance
        </Text>
        {(["system", "light", "dark"] as const).map(preference => (
          <Pressable
            key={preference}
            accessibilityRole="radio"
            accessibilityState={{ checked: appearance === preference }}
            onPress={() => selectAppearance(preference)}
            style={{
              minHeight: 48, justifyContent: "center", padding: 16,
              backgroundColor: appearance === preference ? colors.elevated : colors.surface,
              borderColor: appearance === preference ? colors.accent : colors.border,
              borderWidth: 1, borderRadius: 8,
            }}
          >
            <Text style={{ color: colors.textPrimary, fontSize: typography.body }}>
              {preference === "system" ? "System" : preference === "light" ? "Light" : "Dark"}
            </Text>
          </Pressable>
        ))}
        {appearanceMessage ? (
          <Text accessibilityLiveRegion="polite" style={{ color: colors.textSecondary, fontSize: typography.body }}>
            {appearanceMessage}
          </Text>
        ) : null}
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
        {link("Open Library to import or refresh", () => router.push("/library"))}
        {link("History & enrichment", () => router.push("/integrations"))}
        {link("Personal data", () => router.push("/personal-data"))}
        {link("Edit Home", () => router.push("/home-editor"))}
        {__DEV__ && link("Playback Demo", () => router.push("/playback-demo"))}
      </ScrollView>
    </SafeAreaView>
  );
}
