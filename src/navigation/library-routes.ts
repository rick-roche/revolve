import type { HrefObject } from "expo-router";
import type { LibraryMode } from "../application/mobile-library";

export type LibraryGenreHref = HrefObject & {
  pathname: "/library";
  params: { mode: LibraryMode; genreId: string; selectionId: string };
};
export type LibraryLabelHref = HrefObject & {
  pathname: "/library";
  params: { mode: LibraryMode; labelId: string; selectionId: string };
};

export function libraryGenreHref(mode: LibraryMode, genreId: string, selectionId: string): LibraryGenreHref {
  return { pathname: "/library", params: { mode, genreId, selectionId } };
}

export function libraryLabelHref(mode: LibraryMode, labelId: string, selectionId: string): LibraryLabelHref {
  return { pathname: "/library", params: { mode, labelId, selectionId } };
}

export function librarySelectionKey(params: {
  mode: LibraryMode;
  albumId?: string;
  artistId?: string;
  genreId?: string;
  labelId?: string;
  selectionId?: string;
}): string {
  return `${params.mode}:${params.albumId ?? ""}:${params.artistId ?? ""}:${params.genreId ?? ""}:${params.labelId ?? ""}:${params.selectionId ?? ""}`;
}
