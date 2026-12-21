import { useCallback, useRef, useState } from "react";

import { collectAlbumArtworkPaths, createMobileArtwork, downloadArtworkBatch, type ArtworkDownloadProgress } from "../../application/mobile-artwork";
import type { openMobileLibrary } from "../../application/mobile-library";

type MobileLibrary = ReturnType<typeof openMobileLibrary>;

export function useLibraryArtworkDownload(library: MobileLibrary | undefined, activeHost: string | null) {
  const [downloadArtwork, setDownloadArtwork] = useState(false);
  const [artworkProgress, setArtworkProgress] = useState<ArtworkDownloadProgress | null>(null);
  const [artworkSummary, setArtworkSummary] = useState<string>();
  const [artworkRefresh, setArtworkRefresh] = useState(0);
  const artworkRequest = useRef<AbortController | null>(null);

  const downloadAllArtwork = async () => {
    if (!library || artworkRequest.current) return;
    const controller = new AbortController();
    artworkRequest.current = controller;
    setArtworkSummary(undefined);
    setArtworkProgress(null);
    try {
      const paths = collectAlbumArtworkPaths((offset, limit) => library.queries.listAlbums(offset, limit));
      const artwork = { get: createMobileArtwork(true, activeHost) };
      const result = await downloadArtworkBatch(artwork, paths, {
        signal: controller.signal,
        onProgress: setArtworkProgress,
      });
      setArtworkSummary(result.aborted
        ? `Artwork download cancelled (${result.completed} / ${result.total}).`
        : `Artwork saved: ${result.cached} / ${result.total}${result.failed ? ` (${result.failed} failed)` : ""}.`);
      setArtworkRefresh(count => count + 1);
    } finally {
      if (artworkRequest.current === controller) artworkRequest.current = null;
    }
  };

  const cancelArtwork = useCallback(() => artworkRequest.current?.abort(), []);
  const abortArtwork = useCallback(() => artworkRequest.current?.abort(), []);
  const artworkDownloadInProgress = useCallback(() => !!artworkRequest.current, []);

  return {
    downloadArtwork,
    setDownloadArtwork,
    artworkProgress,
    artworkSummary,
    artworkRefresh,
    downloadAllArtwork,
    cancelArtwork,
    abortArtwork,
    artworkDownloadInProgress,
  };
}
