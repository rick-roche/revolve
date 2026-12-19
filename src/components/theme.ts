import type { ColorSchemePreference } from "../domain/appearance";

export type { ColorSchemePreference } from "../domain/appearance";
export type ResolvedColorScheme = "light" | "dark";

export function resolveColorScheme(
  preference: ColorSchemePreference,
  systemScheme: ResolvedColorScheme | null | undefined,
): ResolvedColorScheme {
  return preference === "system" ? systemScheme ?? "light" : preference;
}

export const theme = {
  light: {
    canvas: "#F7F6F2", surface: "#FFFFFF", elevated: "#ECEBE7", border: "#D3D2CD",
    textPrimary: "#1A1A18", textSecondary: "#585B55", accent: "#36563B",
    onAccent: "#FFFFFF", danger: "#9D3030",
  },
  dark: {
    canvas: "#141414", surface: "#202020", elevated: "#292929", border: "#343434",
    textPrimary: "#F2F0EB", textSecondary: "#AAA9A5", accent: "#C5D5B5",
    onAccent: "#141414", danger: "#F2A2A2",
  },
} as const;

export const typography = {
  caption: 12, secondary: 14, body: 16, section: 20, page: 28,
  nowPlayingTitle: 30,
} as const;

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const minimumTouchTarget = { ios: 44, android: 48 } as const;
