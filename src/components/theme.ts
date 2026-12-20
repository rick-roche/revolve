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
    canvas: "#F7F5EF", surface: "#FFFFFF", raised: "#EDEBE3", hairline: "#D7D8CF",
    textPrimary: "#20251E", textSecondary: "#535A50", textTertiary: "#62695F", accent: "#365C3E",
    onAccent: "#FFFFFF", error: "#9F3028", focus: "#275B3A",
    elevated: "#EDEBE3", border: "#D7D8CF", danger: "#9F3028",
  },
  dark: {
    canvas: "#141613", surface: "#1E211C", raised: "#292D25", hairline: "#3B4136",
    textPrimary: "#F5F2E9", textSecondary: "#B9BEB2", textTertiary: "#979F91", accent: "#C9DDB8",
    onAccent: "#192317", error: "#F5B0A6", focus: "#DCECB8",
    elevated: "#292D25", border: "#3B4136", danger: "#F5B0A6",
  },
} as const;

export const typography = {
  caption: 12, secondary: 14, body: 16, section: 20, page: 30, nowPlayingTitle: 30,
} as const;

export const typeScale = {
  brand: { size: 30, line: 34, weight: 700 },
  page: { size: 30, line: 36, weight: 700 },
  section: { size: 20, line: 26, weight: 650 },
  albumTitle: { size: 28, line: 33, weight: 700 },
  body: { size: 16, line: 22, weight: 400 },
  railTitle: { size: 14, line: 19, weight: 550 },
  artist: { size: 13, line: 18, weight: 400 },
  caption: { size: 12, line: 17, weight: 400 },
} as const;

export const radius = { artwork: 6, control: 10, sheet: 16, miniPlayer: 12, pill: 999 } as const;
export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const minimumTouchTarget = { ios: 44, android: 48 } as const;
export const contentMargin = (width: number) => width < 375 ? 16 : width < 480 ? 20 : 24;
export const railCardWidth = (width: number, gap = 12) => Math.max(124, Math.min(188, (width - 2 * contentMargin(width) - 2 * gap - 22) / 2));
export const TAB_BAR_CLEARANCE = 88;
