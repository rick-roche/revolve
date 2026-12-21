import type { Dispatch, SetStateAction } from "react";
import { Pressable, Text, View } from "react-native";
import type { AlbumDto, ArtistDto } from "../../application/library-queries";
import { radius, theme } from "../theme";
import { FilterIcon, GridIcon, ListIcon } from "../ui";

type PageState = { entity: "albums" | "artists" | "genres" | "tracks"; offset: number; artistId?: string; genreId?: string };
type AlbumBrowse = { items: AlbumDto[] } | { error: true } | undefined;
type ArtistChoices = { items: ArtistDto[] } | { error: true };
type GenreChoices = { items: { id: string; name: string }[] } | { error: true };

type Props = {
  albumSort: "title" | "artist" | "year";
  setAlbumSort: Dispatch<SetStateAction<"title" | "artist" | "year">>;
  albumLayout: "grid" | "list";
  setAlbumLayout: Dispatch<SetStateAction<"grid" | "list">>;
  albumArtistFilter: ArtistDto | undefined;
  setAlbumArtistFilter: Dispatch<SetStateAction<ArtistDto | undefined>>;
  albumArtistPickerOpen: boolean;
  setAlbumArtistPickerOpen: Dispatch<SetStateAction<boolean>>;
  albumArtistOffset: number;
  setAlbumArtistOffset: Dispatch<SetStateAction<number>>;
  albumArtistRetry: Dispatch<SetStateAction<number>>;
  albumArtistChoices: ArtistChoices;
  albumGenreFilter: { id: string; name: string } | undefined;
  setAlbumGenreFilter: Dispatch<SetStateAction<{ id: string; name: string } | undefined>>;
  albumGenrePickerOpen: boolean;
  setAlbumGenrePickerOpen: Dispatch<SetStateAction<boolean>>;
  albumGenreOffset: number;
  setAlbumGenreOffset: Dispatch<SetStateAction<number>>;
  albumGenreRetry: Dispatch<SetStateAction<number>>;
  albumGenreChoices: GenreChoices;
  albumBrowse: AlbumBrowse;
  page: PageState;
  setPage: Dispatch<SetStateAction<PageState>>;
  canNext: boolean;
  palette: (typeof theme)[keyof typeof theme];
  resetBrowseScroll: () => void;
  resetSortScroll: () => void;
  resetLayoutScroll: () => void;
};

export function AlbumFilterHeader({
  albumSort, setAlbumSort, albumLayout, setAlbumLayout, albumArtistFilter,
  setAlbumArtistFilter, albumArtistPickerOpen, setAlbumArtistPickerOpen,
  albumArtistOffset, setAlbumArtistOffset, albumArtistRetry, albumArtistChoices,
  albumGenreFilter, setAlbumGenreFilter, albumGenrePickerOpen, setAlbumGenrePickerOpen,
  albumGenreOffset, setAlbumGenreOffset, albumGenreRetry, albumGenreChoices,
  albumBrowse, page, setPage, canNext, palette, resetBrowseScroll, resetSortScroll, resetLayoutScroll,
}: Props) {
  const card = { paddingHorizontal: 12, paddingVertical: 8, marginVertical: 3, backgroundColor: palette.surface, borderRadius: 10, borderColor: palette.hairline, borderWidth: 1 };
  const primaryText = { color: palette.textPrimary };
  const secondaryText = { color: palette.textSecondary };
  const pill = (active = false) => ({
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: active ? palette.raised : palette.surface,
    borderWidth: 1,
    borderColor: active ? palette.accent : palette.hairline,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    gap: 6,
  });
  return <View style={{ gap: 8, paddingTop: 6, paddingBottom: 8 }}>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
      <View accessibilityRole="tablist" style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 }}>
        {(["title", "artist", "year"] as const).map(sort => <Pressable key={sort} accessibilityRole="button" accessibilityLabel={`Sort by ${sort}`} accessibilityState={{ selected: albumSort === sort }}
          onPress={() => { if (albumSort === sort) return; setAlbumSort(sort); setPage(current => ({ ...current, offset: 0 })); resetSortScroll(); }}
          style={pill(albumSort === sort)}>
          <Text style={{ color: albumSort === sort ? palette.textPrimary : palette.textSecondary, fontSize: 13, fontWeight: albumSort === sort ? "600" : "500" }}>{sort[0]!.toUpperCase() + sort.slice(1)}</Text>
        </Pressable>)}
      </View>
      <View accessibilityRole="tablist" style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Grid view" accessibilityState={{ selected: albumLayout === "grid" }}
          onPress={() => { if (albumLayout === "grid") return; setAlbumLayout("grid"); resetLayoutScroll(); }}
          style={({ pressed }) => ({ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.control, backgroundColor: albumLayout === "grid" ? palette.raised : "transparent", borderWidth: albumLayout === "grid" ? 1 : 0, borderColor: palette.hairline, opacity: pressed ? 0.72 : 1 })}>
          <GridIcon color={albumLayout === "grid" ? palette.accent : palette.textSecondary} size={17} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="List view" accessibilityState={{ selected: albumLayout === "list" }}
          onPress={() => { if (albumLayout === "list") return; setAlbumLayout("list"); resetLayoutScroll(); }}
          style={({ pressed }) => ({ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.control, backgroundColor: albumLayout === "list" ? palette.raised : "transparent", borderWidth: albumLayout === "list" ? 1 : 0, borderColor: palette.hairline, opacity: pressed ? 0.72 : 1 })}>
          <ListIcon color={albumLayout === "list" ? palette.accent : palette.textSecondary} size={17} />
        </Pressable>
      </View>
    </View>
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Filter albums by artist" onPress={() => { setAlbumArtistOffset(0); setAlbumArtistPickerOpen(value => !value); }} style={pill(!!albumArtistFilter || albumArtistPickerOpen)}>
        <FilterIcon color={albumArtistFilter ? palette.accent : palette.textSecondary} size={13} />
        <Text style={{ color: albumArtistFilter ? palette.textPrimary : palette.textSecondary, fontSize: 13, fontWeight: albumArtistFilter ? "600" : "500" }}>{albumArtistFilter ? `Album artist: ${albumArtistFilter.name}` : "Artist"}</Text>
      </Pressable>
      {albumArtistFilter && <Pressable accessibilityRole="button" accessibilityLabel="Clear album artist filter" onPress={() => {
        setAlbumArtistFilter(undefined); setAlbumArtistPickerOpen(false); setPage(current => ({ ...current, offset: 0 })); resetBrowseScroll();
      }} style={pill(false)}><Text style={{ color: palette.textSecondary, fontSize: 13 }}>Clear artist</Text></Pressable>}
      <Pressable accessibilityRole="button" accessibilityLabel="Filter albums by genre" onPress={() => { setAlbumGenreOffset(0); setAlbumGenrePickerOpen(value => !value); }} style={pill(!!albumGenreFilter || albumGenrePickerOpen)}>
        <FilterIcon color={albumGenreFilter ? palette.accent : palette.textSecondary} size={13} />
        <Text style={{ color: albumGenreFilter ? palette.textPrimary : palette.textSecondary, fontSize: 13, fontWeight: albumGenreFilter ? "600" : "500" }}>{albumGenreFilter ? `Album genre: ${albumGenreFilter.name}` : "Genre"}</Text>
      </Pressable>
      {albumGenreFilter && <Pressable accessibilityRole="button" accessibilityLabel="Clear album genre filter" onPress={() => {
        setAlbumGenreFilter(undefined); setAlbumGenrePickerOpen(false); setPage(current => ({ ...current, offset: 0 })); resetBrowseScroll();
      }} style={pill(false)}><Text style={{ color: palette.textSecondary, fontSize: 13 }}>Clear genre</Text></Pressable>}
    </View>
    {albumArtistPickerOpen && <View style={{ backgroundColor: palette.surface, borderRadius: radius.control, borderWidth: 1, borderColor: palette.hairline, padding: 10, gap: 6 }}>
      {"error" in albumArtistChoices
        ? <View><Text accessibilityRole="alert" style={primaryText}>Couldn’t load album artists. Please try again.</Text><Pressable accessibilityRole="button" accessibilityLabel="Retry album artists" onPress={() => albumArtistRetry(value => value + 1)} style={card}><Text style={primaryText}>Retry</Text></Pressable></View>
        : <>{albumArtistChoices.items.length === 0 ? <Text style={secondaryText}>No cached album artists</Text> : <View accessibilityLabel="Album artist choices">
          {albumArtistChoices.items.map(artist => <Pressable key={artist.id} accessibilityRole="button" accessibilityLabel={artist.name} accessibilityState={{ selected: albumArtistFilter?.id === artist.id }} onPress={() => {
            setAlbumArtistFilter(artist); setAlbumArtistPickerOpen(false); setPage(current => ({ ...current, offset: 0 })); resetBrowseScroll();
          }} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: palette.hairline }}><Text style={{ color: albumArtistFilter?.id === artist.id ? palette.accent : palette.textPrimary, fontWeight: albumArtistFilter?.id === artist.id ? "600" : "400" }}>{artist.name}</Text></Pressable>)}
        </View>}
        <View style={{ flexDirection: "row", gap: 8 }}>
          {albumArtistOffset > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Previous album artist choices" onPress={() => setAlbumArtistOffset(value => Math.max(0, value - 50))} style={pill(false)}><Text style={primaryText}>Previous artists</Text></Pressable>}
          {albumArtistChoices.items.length === 50 && <Pressable accessibilityRole="button" accessibilityLabel="Next album artist choices" onPress={() => setAlbumArtistOffset(value => value + 50)} style={pill(false)}><Text style={primaryText}>More artists</Text></Pressable>}
        </View></>}
    </View>}
    {albumGenrePickerOpen && <View style={{ backgroundColor: palette.surface, borderRadius: radius.control, borderWidth: 1, borderColor: palette.hairline, padding: 10, gap: 6 }}>
      {"error" in albumGenreChoices
        ? <View><Text accessibilityRole="alert" style={primaryText}>Couldn’t load album genres. Please try again.</Text><Pressable accessibilityRole="button" accessibilityLabel="Retry album genres" onPress={() => albumGenreRetry(value => value + 1)} style={card}><Text style={primaryText}>Retry</Text></Pressable></View>
        : <>{albumGenreChoices.items.length === 0 ? <Text style={secondaryText}>No cached album genres</Text> : <View accessibilityLabel="Album genre choices">
          {albumGenreChoices.items.map(genre => <Pressable key={genre.id} accessibilityRole="button" accessibilityLabel={genre.name} accessibilityState={{ selected: albumGenreFilter?.id === genre.id }} onPress={() => {
            setAlbumGenreFilter(genre); setAlbumGenrePickerOpen(false); setPage(current => ({ ...current, offset: 0 })); resetBrowseScroll();
          }} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: palette.hairline }}><Text style={{ color: albumGenreFilter?.id === genre.id ? palette.accent : palette.textPrimary, fontWeight: albumGenreFilter?.id === genre.id ? "600" : "400" }}>{genre.name}</Text></Pressable>)}
        </View>}
        <View style={{ flexDirection: "row", gap: 8 }}>
          {albumGenreOffset > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Previous album genre choices" onPress={() => setAlbumGenreOffset(value => Math.max(0, value - 50))} style={pill(false)}><Text style={primaryText}>Previous genres</Text></Pressable>}
          {albumGenreChoices.items.length === 50 && <Pressable accessibilityRole="button" accessibilityLabel="Next album genre choices" onPress={() => setAlbumGenreOffset(value => value + 50)} style={pill(false)}><Text style={primaryText}>More genres</Text></Pressable>}
        </View></>}
    </View>}
    {albumBrowse && "error" in albumBrowse && <View><Text accessibilityRole="alert" style={primaryText}>Couldn’t load albums. Please try again.</Text><Pressable accessibilityRole="button" accessibilityLabel="Retry albums" onPress={() => albumArtistRetry(value => value + 1)} style={card}><Text style={primaryText}>Retry</Text></Pressable></View>}
    {albumBrowse && "items" in albumBrowse && albumBrowse.items.length === 0 && <Text style={secondaryText}>{albumArtistFilter || albumGenreFilter ? "No albums match these filters" : "No items in this library"}</Text>}
    {(page.offset > 0 || canNext) && <View style={{ flexDirection: "row", gap: 8 }}>
      {page.offset > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Previous page" onPress={() => setPage(value => ({ ...value, offset: Math.max(0, value.offset - 50) }))} style={pill(false)}><Text style={primaryText}>Previous page</Text></Pressable>}
      {canNext && <Pressable accessibilityRole="button" accessibilityLabel="Next page" onPress={() => setPage(value => ({ ...value, offset: value.offset + 50 }))} style={pill(false)}><Text style={primaryText}>Next page</Text></Pressable>}
    </View>}
  </View>;
}
