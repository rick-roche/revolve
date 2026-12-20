import type { LibraryMode } from "../application/mobile-library";

let activeLibraryMode: LibraryMode | null = null;
const listeners = new Set<() => void>();

export function getActiveLibraryMode(): LibraryMode | null {
  return activeLibraryMode;
}

export function setActiveLibraryMode(mode: LibraryMode | null): void {
  if (activeLibraryMode === mode) return;
  activeLibraryMode = mode;
  listeners.forEach(listener => listener());
}

export function subscribeToActiveLibraryMode(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function resolveSearchLibraryMode(
  activeMode: LibraryMode | null,
  isDevelopment: boolean,
): LibraryMode {
  return isDevelopment && activeMode === "demo" ? "demo" : "sonos";
}
