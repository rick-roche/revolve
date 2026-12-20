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
      opacity: disabled ? 0.55 : pressed ? 0.78 : 1,
    })}>
    <Text style={{ color: variant === "primary" ? colors.onAccent : colors.textPrimary, fontSize: typeScale.body.size }}>{children}</Text>
  </Pressable>;
}

export function SectionHeader({ title, onRefresh, onViewAll, viewAllLabel = "View all" }: {
  title: string; onRefresh?: () => void; onViewAll?: () => void; viewAllLabel?: string;
}) {
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  return <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: spacing.xs }}>
    <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typeScale.section.size, lineHeight: typeScale.section.line, fontWeight: "600" }}>{title}</Text>
    <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.xs }}>
      {onRefresh ? <ActionButton variant="inline" onPress={onRefresh} accessibilityLabel={`Refresh ${title}`}>Refresh</ActionButton> : null}
      {onViewAll ? <ActionButton variant="inline" onPress={onViewAll}>{viewAllLabel}</ActionButton> : null}
    </View>
  </View>;
}

export function CompactEmptyState({ message, actionLabel, onAction }: {
  message: string; actionLabel?: string; onAction?: () => void;
}) {
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  return <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.xs, paddingVertical: spacing.sm }}>
    <Text style={{ color: colors.textSecondary, fontSize: typeScale.body.size }}>{message}</Text>
    {actionLabel && onAction ? <ActionButton variant="inline" onPress={onAction}>{actionLabel}</ActionButton> : null}
  </View>;
}
