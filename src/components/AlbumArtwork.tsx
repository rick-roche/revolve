import { useEffect, useState } from "react";
import { Image, Text, View, useColorScheme } from "react-native";
import { radius, resolveColorScheme, theme } from "./theme";

function fallbackTone(seed: string, colors: typeof theme.light | typeof theme.dark) {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) hash = (hash * 31 + seed.charCodeAt(index)) | 0;
  const tones = [colors.raised, colors.surface, colors.hairline];
  return tones[Math.abs(hash) % tones.length]!;
}
export function AlbumArtwork({ uri, label, seed, size = 56, circular = false, onError }: {
  uri: string | null;
  label: string;
  seed?: string;
  size?: number;
  circular?: boolean;
  onError?: () => void;
}) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const failed = uri !== null && failedUri === uri;
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  const placeholder = () => {
    const stableSeed = seed || label || "Revolve";
    return <View testID="artwork-placeholder" accessible accessibilityRole="image" accessibilityLabel={`${label} artwork unavailable`}
      style={{ width: size, height: size, alignItems: "center", justifyContent: "center", backgroundColor: fallbackTone(stableSeed, colors), borderRadius: circular ? size / 2 : radius.artwork, overflow: "hidden" }}>
      <View accessibilityElementsHidden style={{ position: "absolute", width: size * 0.62, height: size * 0.62, borderRadius: size, borderWidth: Math.max(1, size * 0.035), borderColor: colors.textTertiary, alignItems: "center", justifyContent: "center", opacity: 0.55 }}>
        <View style={{ width: size * 0.16, height: size * 0.16, borderRadius: size, backgroundColor: colors.textTertiary }} />
      </View>
      <Text accessibilityElementsHidden style={{ color: colors.textPrimary, fontWeight: "600", fontSize: Math.max(12, size * 0.25) }}>{stableSeed.trim().charAt(0).toLocaleUpperCase() || "R"}</Text>
    </View>;
  };
  if (uri && !failed) {
    return <Image source={{ uri }} accessibilityLabel={`${label} album artwork`} style={{ width: size, height: size, borderRadius: circular ? size / 2 : radius.artwork }}
      onError={() => { setFailedUri(uri); onError?.(); }} />;
  }
  return placeholder();
}

export function CachedAlbumArtwork({ path, label, resolve, size = 56, seed, circular = false }: {
  path: string | null;
  label: string;
  resolve: (path: string, signal: AbortSignal) => Promise<string | null>;
  size?: number;
  seed?: string;
  circular?: boolean;
}) {
  const [result, setResult] = useState<{ path: string; uri: string }>();
  const [failedUri, setFailedUri] = useState<string>();

  useEffect(() => {
    if (!path) return;
    const request = new AbortController();
    void resolve(path, request.signal).then((uri) => {
      if (!request.signal.aborted && uri) setResult({ path, uri });
    });
    return () => request.abort();
  }, [path, resolve]);

  const uri = result?.path === path && result.uri !== failedUri ? result.uri : null;
  return <AlbumArtwork uri={uri} label={label} size={size} {...(seed !== undefined ? { seed } : {})} circular={circular} onError={() => {
    if (uri) setFailedUri(uri);
  }} />;
}
