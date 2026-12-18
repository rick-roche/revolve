import { useEffect, useState } from "react";
import { Image, Text, View } from "react-native";

export function AlbumArtwork({ uri, label, size = 56, onError }: {
  uri: string | null;
  label: string;
  size?: number;
  onError?: () => void;
}) {
  if (uri) {
    return <Image source={{ uri }} accessibilityLabel={`${label} album artwork`} style={{ width: size, height: size }}
      {...(onError ? { onError } : {})} />;
  }
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`${label} artwork unavailable`}
      style={{ width: size, height: size, alignItems: "center", justifyContent: "center", backgroundColor: "#e5e7eb" }}>
      <Text accessibilityElementsHidden>♪</Text>
    </View>
  );
}

export function CachedAlbumArtwork({ path, label, resolve, size = 56 }: {
  path: string | null;
  label: string;
  resolve: (path: string, signal: AbortSignal) => Promise<string | null>;
  size?: number;
}) {
  const [result, setResult] = useState<{ path: string; uri: string }>();
  const [failedUri, setFailedUri] = useState<string>();

  useEffect(() => {
    if (!path) return;
    const request = new AbortController();
    void resolve(path, request.signal).then((uri) => {
      if (!request.signal.aborted && uri) setResult({ path, uri });
    });
    return () => request.abort();
  }, [path, resolve]);

  const uri = result?.path === path && result.uri !== failedUri ? result.uri : null;
  return <AlbumArtwork uri={uri} label={label} size={size} onError={() => {
    if (uri) setFailedUri(uri);
  }} />;
}
