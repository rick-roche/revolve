import { Image, Text, View } from "react-native";

export function AlbumArtwork({ uri, label, size = 56 }: { uri: string | null; label: string; size?: number }) {
  if (uri) {
    return <Image source={{ uri }} accessibilityLabel={`${label} album artwork`} style={{ width: size, height: size }} />;
  }
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`${label} artwork unavailable`}
      style={{ width: size, height: size, alignItems: "center", justifyContent: "center", backgroundColor: "#e5e7eb" }}>
      <Text accessibilityElementsHidden>♪</Text>
    </View>
  );
}
