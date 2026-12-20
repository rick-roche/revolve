import type { LibraryMode } from "../application/mobile-library";

export type SearchLibraryState<T> =
  | { mode: LibraryMode; library: T; close: () => void }
  | { mode: LibraryMode; error: string; close: () => void };

export function resolveSearchLibraryState<T>(
  mode: LibraryMode,
  state: SearchLibraryState<T> | undefined,
): SearchLibraryState<T> | undefined {
  return state?.mode === mode ? state : undefined;
}

export function acquireSearchLibrary<T extends { close: () => void }>(
  mode: LibraryMode,
  open: () => T,
): SearchLibraryState<T> {
  try {
    const library = open();
    let closed = false;
    return {
      mode,
      library,
      close: () => {
        if (closed) return;
        closed = true;
        library.close();
      },
    };
  } catch (reason) {
    return {
      mode,
      error: reason instanceof Error ? reason.message : "Could not open the local library.",
      close: () => {},
    };
  }
}
