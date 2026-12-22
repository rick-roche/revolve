import { useCallback, useEffect, useState } from "react";
import { Image, View, useColorScheme } from "react-native";
import { useOptionalSonosSelector } from "../application/sonos-session-context";
import { createMobileArtwork } from "../application/mobile-artwork";
import { AlbumArtwork, CachedAlbumArtwork } from "./AlbumArtwork";
import { radius, resolveColorScheme, theme } from "./theme";
import type { SonosSessionSnapshot } from "../application/sonos-session-coordinator";

const selectConnectedHost = (snapshot: SonosSessionSnapshot) => snapshot.status === "connected" ? snapshot.activeRoom?.host ?? null : null;

function MosaicTile({ path, demo, resolve, width, height }: { path: string; demo: boolean; resolve: ReturnType<typeof useSonosArtworkResolver>; width: number; height: number }) {
  const [resolved, setResolved] = useState<{ path: string; demo: boolean; uri: string | null }>();
  const uri = resolved?.path === path && resolved.demo === demo ? resolved.uri : demo ? path : null;
  useEffect(() => {
    if (demo) return;
    const controller = new AbortController();
    void resolve(path, controller.signal).then(value => { if (!controller.signal.aborted) setResolved({ path, demo, uri: value }); });
    return () => controller.abort();
  }, [demo, path, resolve]);
  return <View style={{ width, height, backgroundColor: "#777" }}>
    {uri && <Image source={{ uri }} resizeMode="cover" accessibilityElementsHidden importantForAccessibility="no" style={{ width, height }} />}
  </View>;
}

function useSonosArtworkResolver(hostOverride?: string | null, downloadsEnabled = true) {
  const host = useOptionalSonosSelector(selectConnectedHost, null);
  const effectiveHost = hostOverride ?? host;
  return useCallback((path: string, signal: AbortSignal) => {
    const cache = artworkCache(downloadsEnabled, effectiveHost);
    return cache(path, signal);
  }, [downloadsEnabled, effectiveHost]);
}

const artworkCaches = new Map<string, ReturnType<typeof createMobileArtwork>>();
function artworkCache(enabled: boolean, host: string | null | undefined) {
  const key = `${enabled}:${host ?? ""}`;
  let cache = artworkCaches.get(key);
  if (!cache) {
    cache = createMobileArtwork(enabled, host);
    artworkCaches.set(key, cache);
  }
  return cache;
}

export function SonosArtwork({ path, paths, label, size = 56, seed, circular = false, demo = false, host, downloadsEnabled = true }: {
  path: string | null;
  paths?: readonly string[];
  label: string;
  size?: number;
  seed?: string;
  circular?: boolean;
  demo?: boolean;
  host?: string | null;
  downloadsEnabled?: boolean;
}) {
  const resolve = useSonosArtworkResolver(host, downloadsEnabled);
  const colorScheme = useColorScheme();
  const normalizedPaths = [...new Set((paths ?? []).filter((value) => value.trim()).map((value) => value.trim()))].slice(0, 4);
  if (normalizedPaths.length >= 2) {
    const colors = theme[resolveColorScheme("system", colorScheme)];
    const half = (size - 1) / 2;
    const tile = (value: string, width: number, height: number) => <MosaicTile key={value} path={value} demo={demo} resolve={resolve} width={width} height={height} />;
    return <View testID="artist-artwork-mosaic" accessible accessibilityRole="image" accessibilityLabel={`${label} artwork`}
      style={{ width: size, height: size, borderRadius: circular ? size / 2 : radius.artwork, overflow: "hidden", flexDirection: "row", gap: 1, backgroundColor: colors.canvas }}>
      {normalizedPaths.length === 2 ? normalizedPaths.map(value => tile(value, half, size))
        : normalizedPaths.length === 3
          ? <>{tile(normalizedPaths[0]!, half, size)}<View style={{ flexDirection: "column", gap: 1 }}>{normalizedPaths.slice(1).map(value => tile(value, half, half))}</View></>
          : <View style={{ flex: 1, gap: 1 }}>{[0, 2].map(start => <View key={start} style={{ flex: 1, flexDirection: "row", gap: 1 }}>{normalizedPaths.slice(start, start + 2).map(value => tile(value, half, half))}</View>)}</View>}
    </View>;
  }
  if (normalizedPaths.length === 1) path = normalizedPaths[0]!;
  if (demo) return <AlbumArtwork label={label} uri={null} size={size} {...(seed !== undefined ? { seed } : {})} circular={circular} />;
  return <CachedAlbumArtwork path={path} label={label} resolve={resolve} size={size} {...(seed !== undefined ? { seed } : {})} circular={circular} />;
}
