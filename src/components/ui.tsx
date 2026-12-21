import { type ReactNode } from "react";
import { Platform, Pressable, Text, View, useColorScheme } from "react-native";
import { minimumTouchTarget, radius, resolveColorScheme, spacing, theme, typeScale } from "./theme";

type ActionButtonProps = {
  children: ReactNode;
  onPress?: () => void;
  variant?: "primary" | "secondary" | "ghost" | "inline";
  shape?: "pill" | "control";
  disabled?: boolean;
  accessibilityLabel?: string;
};

export function ActionButton({ children, onPress, variant = "secondary", shape = "control", disabled = false, accessibilityLabel }: ActionButtonProps) {
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  const touchTarget = Platform.OS === "ios" ? minimumTouchTarget.ios : minimumTouchTarget.android;
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled }}
    disabled={disabled} onPress={onPress}
    style={({ pressed }) => ({
      minHeight: touchTarget, minWidth: touchTarget, paddingHorizontal: variant === "inline" ? spacing.xs : spacing.md,
      alignItems: "center", justifyContent: "center",
      borderRadius: shape === "pill" ? radius.pill : radius.control,
      backgroundColor: variant === "primary" ? colors.accent : variant === "secondary" ? colors.raised : pressed ? colors.raised : "transparent",
      borderWidth: variant === "secondary" ? 1 : 0, borderColor: colors.hairline,
      opacity: disabled ? 0.55 : pressed ? 0.72 : 1,
    })}>
    <Text style={{ color: variant === "primary" ? colors.onAccent : colors.textPrimary, fontSize: 15, fontWeight: "600", letterSpacing: -0.1 }}>{children}</Text>
  </Pressable>;
}

export function SectionHeader({ title, onRefresh, onViewAll, viewAllLabel = "View all" }: {
  title: string; onRefresh?: () => void; onViewAll?: () => void; viewAllLabel?: string;
}) {
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  return <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: spacing.xs }}>
    <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typeScale.section.size, lineHeight: typeScale.section.line, fontWeight: "600", letterSpacing: -0.3 }}>{title}</Text>
    <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.xs }}>
      {onRefresh ? <Pressable accessibilityRole="button" onPress={onRefresh} accessibilityLabel={`Refresh ${title}`} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.xs }}><Text style={{ color: colors.textSecondary, fontSize: 14, fontWeight: "500" }}>Refresh</Text></Pressable> : null}
      {onViewAll ? <Pressable accessibilityRole="button" onPress={onViewAll} accessibilityLabel={viewAllLabel} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.xs }}><Text style={{ color: colors.textSecondary, fontSize: 14, fontWeight: "500" }}>{viewAllLabel}</Text></Pressable> : null}
    </View>
  </View>;
}

export function CompactEmptyState({ message, actionLabel, onAction }: {
  message: string; actionLabel?: string; onAction?: () => void;
}) {
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  return <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.xs, padding: spacing.md, borderWidth: 1, borderColor: colors.hairline, borderRadius: radius.control, backgroundColor: colors.surface }}>
    <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{message}</Text>
    {actionLabel && onAction ? <ActionButton variant="inline" onPress={onAction}>{actionLabel}</ActionButton> : null}
  </View>;
}

type IconProps = { color: string; size?: number };
export function PlayIcon({ color, size = 18 }: IconProps) {
  return <View style={{ width: 0, height: 0, borderTopWidth: size / 2, borderBottomWidth: size / 2, borderLeftWidth: size * 0.72, borderTopColor: "transparent", borderBottomColor: "transparent", borderLeftColor: color }} />;
}
export function PauseIcon({ color, size = 18 }: IconProps) {
  return <View style={{ width: size * 0.72, height: size, flexDirection: "row", justifyContent: "space-between" }}><View style={{ width: size * 0.25, backgroundColor: color, borderRadius: 1 }} /><View style={{ width: size * 0.25, backgroundColor: color, borderRadius: 1 }} /></View>;
}
export function NextIcon({ color, size = 18 }: IconProps) {
  return <View style={{ width: size, height: size, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><PlayIcon color={color} size={size * 0.66} /><View style={{ width: 2, height: size * 0.78, backgroundColor: color }} /></View>;
}
export function PrevIcon({ color, size = 18 }: IconProps) { return <View style={{ transform: [{ scaleX: -1 }] }}><NextIcon color={color} size={size} /></View>; }
export function ChevronIcon({ color, size = 8 }: IconProps) { return <View style={{ width: size, height: size, borderRightWidth: 1.5, borderTopWidth: 1.5, borderColor: color, transform: [{ rotate: "45deg" }] }} />; }
export function SettingsIcon({ color, size = 20 }: IconProps) { return <View style={{ width: size, height: size, borderWidth: 1.6, borderColor: color, borderRadius: size / 2, alignItems: "center", justifyContent: "center" }}><View style={{ width: size * 0.32, height: size * 0.32, borderWidth: 1.5, borderColor: color, borderRadius: size / 2 }} /></View>; }
export function ShuffleIcon({ color, size = 20 }: IconProps) { return <View style={{ width: size, height: size, justifyContent: "center", borderTopWidth: 1.5, borderBottomWidth: 1.5, borderColor: color }} />; }
export function HeartIcon({ color, size = 20 }: IconProps) { return <View style={{ width: size * 0.7, height: size * 0.7, borderLeftWidth: 1.5, borderBottomWidth: 1.5, borderColor: color, transform: [{ rotate: "-45deg" }] }} />; }
export function SearchIcon({ color, size = 20 }: IconProps) { return <View style={{ width: size * 0.65, height: size * 0.65, borderWidth: 1.5, borderColor: color, borderRadius: size, marginRight: size * 0.25, marginBottom: size * 0.25 }} />; }
export function SpeakerDot({ color, size = 8 }: IconProps) { return <View style={{ width: size, height: size, borderRadius: size, backgroundColor: color }} />; }
