import { useCallback } from "react";
import { useOptionalSonosSession } from "../application/sonos-session-context";
import { createMobileArtwork } from "../application/mobile-artwork";
import { AlbumArtwork, CachedAlbumArtwork } from "./AlbumArtwork";

export function useSonosArtworkResolver(hostOverride?: string | null, downloadsEnabled = true) {
  const session = useOptionalSonosSession();
  const host = session?.status === "connected" ? session.activeRoom?.host : null;
  const effectiveHost = hostOverride ?? host;
  return useCallback((path: string, signal: AbortSignal) => createMobileArtwork(downloadsEnabled, effectiveHost)(path, signal), [downloadsEnabled, effectiveHost]);
}

export function SonosArtwork({ path, label, size = 56, seed, circular = false, demo = false, host, downloadsEnabled = true }: {
  path: string | null;
  label: string;
  size?: number;
  seed?: string;
  circular?: boolean;
  demo?: boolean;
  host?: string | null;
  downloadsEnabled?: boolean;
}) {
  const resolve = useSonosArtworkResolver(host, downloadsEnabled);
  if (demo) return <AlbumArtwork label={label} uri={null} size={size} {...(seed !== undefined ? { seed } : {})} circular={circular} />;
  return <CachedAlbumArtwork path={path} label={label} resolve={resolve} size={size} {...(seed !== undefined ? { seed } : {})} circular={circular} />;
}
