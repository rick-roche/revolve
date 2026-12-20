import type { LibraryMode } from "../application/mobile-library";

export type LibraryScreenSelection = {
  key: string;
  mode: LibraryMode;
  showSelection: boolean;
};

export type LibraryRouteMode = string | string[] | undefined;

export function rejectsLibraryDemoRoute(routeMode: LibraryRouteMode, isDevelopment: boolean): boolean {
  return !isDevelopment && (Array.isArray(routeMode) ? routeMode.includes("demo") : routeMode === "demo");
}

export function resolveLibraryScreenMode(routeMode: LibraryRouteMode, isDevelopment: boolean): LibraryMode {
  const requestsDemo = Array.isArray(routeMode) ? routeMode.includes("demo") : routeMode === "demo";
  return isDevelopment && requestsDemo ? "demo" : "sonos";
}

export function resolveLibraryScreenSelection(
  key: string,
  requestedMode: LibraryMode,
  previous: LibraryScreenSelection,
): LibraryScreenSelection {
  return previous.key === key
    ? previous
    : { key, mode: requestedMode, showSelection: true };
}
