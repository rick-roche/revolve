import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { AlbumDto } from "../../application/library-queries";
import { radius, theme } from "../theme";
import { ChevronIcon, HeartIcon, IconButton, PlayIcon } from "../ui";

type Props = {
  albumId: string;
  detail: AlbumDto;
  palette: (typeof theme)[keyof typeof theme];
  width: number;
  trackAlbumReturn: boolean;
  searchOrigin: boolean;
  page: { genreId?: string };
  artistDetailId: string | undefined;
  onBack: () => void;
  renderArtwork?: ((album: { title: string; artworkUri: string | null; artworkUris?: readonly string[]; circular?: boolean; size?: number }) => ReactNode) | undefined;
  onPlayAlbum?: ((albumId: string) => void) | undefined;
  isFavourite: boolean;
  favourites?: { isFavourite: (id: string) => boolean; setFavourite: (id: string, value: boolean) => void } | undefined;
  setFavouriteError: (error: boolean) => void;
  setFavouriteVersion: (update: (value: number) => number) => void;
};

export function AlbumDetailHeader({
  albumId, detail, palette, width, trackAlbumReturn, searchOrigin, page,
  artistDetailId, onBack, renderArtwork, onPlayAlbum, isFavourite, favourites,
  setFavouriteError, setFavouriteVersion,
}: Props) {
  const secondaryText = { color: palette.textSecondary };
  return <View style={{ paddingBottom: 12 }}>
    <View style={{ paddingVertical: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Pressable accessibilityRole="button" onPress={onBack} style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 }}>
          <ChevronIcon direction="left" color={palette.accent} size={9} />
          <Text style={{ color: palette.accent, fontSize: 15, fontWeight: "600" }}>{trackAlbumReturn ? "Back to track" : searchOrigin ? "Back to search results" : page.genreId ? "Back to genre" : artistDetailId ? "Back to artist" : "Back to library"}</Text>
        </Pressable>
      </View>
      <View style={{ alignItems: "center", paddingTop: 10, paddingBottom: 16 }}>
        {renderArtwork?.({ title: detail.title, artworkUri: detail.artworkUri, size: Math.min(244, width - 80) })}
      </View>
      <Text accessibilityRole="header" style={{ color: palette.textPrimary, fontSize: 26, lineHeight: 32, letterSpacing: -0.4, fontWeight: "700", textAlign: "center" }}>{detail.title}</Text>
      <Text style={[secondaryText, { fontSize: 15, lineHeight: 22, marginTop: 4, textAlign: "center" }]}>{detail.artistName ?? "Unknown artist"} · {detail.trackCount} tracks</Text>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12, marginTop: 16 }}>
        {onPlayAlbum && <Pressable accessibilityRole="button" accessibilityLabel={`Play album ${detail.title}`} onPress={() => onPlayAlbum(albumId)}
          style={({ pressed }) => ({ minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, backgroundColor: palette.accent, paddingHorizontal: 28, borderRadius: radius.pill, opacity: pressed ? 0.8 : 1 })}>
          <PlayIcon color={palette.onAccent} size={15} />
          <Text style={{ color: palette.onAccent, fontSize: 16, fontWeight: "700" }}>Play album</Text>
        </Pressable>}
        {favourites && <IconButton variant="outlined" accessibilityLabel={isFavourite ? "Remove from favourites" : "Add to favourites"} accessibilityState={{ selected: isFavourite }}
          onPress={() => {
            try {
              favourites.setFavourite(albumId, !isFavourite);
              setFavouriteError(false);
              setFavouriteVersion(value => value + 1);
            } catch {
              setFavouriteError(true);
            }
          }}>
          <HeartIcon filled={isFavourite} color={isFavourite ? palette.accent : palette.textPrimary} size={20} />
        </IconButton>}
      </View>
    </View>
  </View>;
}
