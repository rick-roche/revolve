import { describe, expect, it } from "vitest";
import { contentMargin, minimumTouchTarget, railCardWidth, resolveColorScheme, spacing, theme, typography } from "./theme";

function contrastRatio(foreground: string, background: string): number {
  const luminance = (hex: string) => {
    const channels = hex.slice(1).match(/.{2}/g)?.map(channel => {
      const value = Number.parseInt(channel, 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    if (!channels || channels.length !== 3) throw new Error(`Invalid RGB color: ${hex}`);
    return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
  };
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

describe("native theme foundation", () => {
  it("resolves explicit and system appearance preferences", () => {
    expect(resolveColorScheme("light", "dark")).toBe("light");
    expect(resolveColorScheme("dark", "light")).toBe("dark");
    expect(resolveColorScheme("system", "dark")).toBe("dark");
    expect(resolveColorScheme("system", null)).toBe("light");
  });

  it("provides the design spec palettes and scalable layout scales", () => {
    expect(theme.light.canvas).toBe("#F7F5EF");
    expect(theme.dark.canvas).toBe("#141613");
    expect(theme.light.accent).toBe("#365C3E");
    expect(theme.dark.accent).toBe("#C9DDB8");
    expect(typography).toMatchObject({ caption: 12, secondary: 14, body: 16, section: 20, page: 30 });
    expect(Object.values(spacing)).toEqual([4, 8, 12, 16, 24, 32]);
    expect(minimumTouchTarget).toEqual({ ios: 44, android: 48 });
    expect(theme.dark).toMatchObject({ raised: "#292D25", hairline: "#3B4136", textTertiary: "#979F91", error: "#F5B0A6", focus: "#DCECB8" });
    expect(contentMargin(320)).toBe(16);
    expect(contentMargin(375)).toBe(20);
    expect(contentMargin(430)).toBe(20);
    expect(contentMargin(480)).toBe(24);
    expect(railCardWidth(320)).toBe(124);
    expect(railCardWidth(375)).toBeCloseTo(144.5);
    expect(railCardWidth(430)).toBeCloseTo(172);
  });

  it("keeps all text and placeholder roles readable on rendered surfaces in both schemes", () => {
    for (const palette of [theme.light, theme.dark]) {
      for (const background of [palette.canvas, palette.surface, palette.elevated]) {
        expect(contrastRatio(palette.textPrimary, background)).toBeGreaterThanOrEqual(7);
        expect(contrastRatio(palette.textSecondary, background)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
