import { requireOptionalNativeModule } from "expo";

interface SonosDiscoveryNativeModule {
  discoverSpeakers(timeoutMs: number): Promise<string[]>;
}

const nativeModule = requireOptionalNativeModule<SonosDiscoveryNativeModule>("SonosDiscovery");

export async function discoverSonosHostsNative(timeoutMs = 2500): Promise<string[]> {
  if (!nativeModule) return [];
  return nativeModule.discoverSpeakers(timeoutMs);
}
