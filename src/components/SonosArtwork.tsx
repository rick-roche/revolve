import { useCallback } from "react";
import { useOptionalSonosSession } from "../application/sonos-session-context";
import { createMobileArtwork } from "../application/mobile-artwork";
import { CachedAlbumArtwork } from "./AlbumArtwork";

export function useSonosArtworkResolver() {
  const session = useOptionalSonosSession();
  const host = session?.status === "connected" ? session.activeRoom?.host : null;
  return useCallback((path: string, signal: AbortSignal) => createMobileArtwork(true, host)(path, signal), [host]);
}

export function SonosArtwork({ path, label, size = 56, seed, circular = false }: {
  path: string | null;
  label: string;
  size?: number;
  seed?: string;
  circular?: boolean;
}) {
  const resolve = useSonosArtworkResolver();
  return <CachedAlbumArtwork path={path} label={label} resolve={resolve} size={size} {...(seed !== undefined ? { seed } : {})} circular={circular} />;
}
