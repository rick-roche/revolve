import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { theme, typography } from "../src/components/theme";

export default function Settings() {
  const router = useRouter();
  const version = Constants.expoConfig?.version;
  const colors = theme.light;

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
        {link("History & enrichment", () => router.push("/integrations"))}
        {link("Personal data", () => router.push("/personal-data"))}
      </ScrollView>
    </SafeAreaView>
  );
}
