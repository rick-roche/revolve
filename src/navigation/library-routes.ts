import type { HrefObject } from "expo-router";
import type { LibraryMode } from "../application/mobile-library";

export type LibraryGenreHref = HrefObject & {
  pathname: "/library";
  params: { mode: LibraryMode; genreId: string; selectionId: string };
};

export function libraryGenreHref(mode: LibraryMode, genreId: string, selectionId: string): LibraryGenreHref {
  return { pathname: "/library", params: { mode, genreId, selectionId } };
}

export function librarySelectionKey(params: {
  mode: LibraryMode;
  albumId?: string;
  artistId?: string;
  genreId?: string;
  selectionId?: string;
}): string {
  return `${params.mode}:${params.albumId ?? ""}:${params.artistId ?? ""}:${params.genreId ?? ""}:${params.selectionId ?? ""}`;
}
