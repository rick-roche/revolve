import { createArtworkCache, expoArtworkTransport } from "../providers/artwork/artwork-cache";
import { createExpoArtworkStorage } from "../providers/artwork/expo-artwork-storage";

export function createMobileArtwork(downloadsEnabled: boolean, speakerHost?: string | null) {
  return createArtworkCache({
    storage: createExpoArtworkStorage(),
    transport: expoArtworkTransport,
    host: speakerHost ?? null,
    enabled: () => downloadsEnabled && !!speakerHost,
  }).get;
}
