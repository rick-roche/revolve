import React, { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, FlatList, Pressable, ScrollView, Text, TextInput, useColorScheme, useWindowDimensions, View } from "react-native";
import type { createLibraryQueries, AlbumDto, ArtistDto, TrackDto } from "../application/library-queries";
import { radius, TAB_BAR_CLEARANCE, theme } from "./theme";
import { ChevronIcon, HeartIcon, IconButton, SearchIcon } from "./ui";
import { AlbumDetailHeader } from "./library-explorer/AlbumDetailHeader";
import { AlbumFilterHeader } from "./library-explorer/AlbumFilterHeader";

type Queries = ReturnType<typeof createLibraryQueries>;
type Props = {
  queries: Queries;
  initialAlbumId?: string | undefined;
  initialArtistId?: string | undefined;
  initialGenreId?: string | undefined;
  initialLabelId?: string | undefined;
  loading?: boolean;
  renderArtwork?: (album: { title: string; artworkUri: string | null; artworkUris?: readonly string[]; circular?: boolean; size?: number }) => ReactNode;
  onPlayTrack?: (trackId: string, albumId: string) => void;
  onPlayAlbum?: (albumId: string) => void;
  onPlayLabel?: (labelId: string) => void;
  favourites?: { isFavourite: (id: string) => boolean; setFavourite: (id: string, value: boolean) => void };
};
type PageState = { entity: "albums" | "artists" | "genres" | "tracks"; offset: number; artistId?: string; genreId?: string; labelId?: string };
type SearchType = "all" | "albums" | "artists" | "genres" | "tracks";
type GenreLoad = { status: "loaded"; name: string; albums: AlbumDto[]; tracks: TrackDto[] } | { status: "missing" } | { status: "error" };
type ArtistLoad = { status: "loaded"; artist: ArtistDto; albums: AlbumDto[]; tracks: TrackDto[] } | { status: "missing" } | { status: "error" };
type TrackLoad = { status: "loaded"; track: TrackDto } | { status: "missing" } | { status: "error" };
type Row = { key: string; label: string; action?: () => void; heading?: boolean; album?: AlbumDto; albums?: AlbumDto[]; artist?: ArtistDto; favouriteId?: string; unavailable?: boolean };
const size = 50;

/** Cached, local-only library explorer. The composition root supplies query and playback dependencies. */
function LibraryExplorerView({ queries, initialAlbumId, initialArtistId, initialGenreId, initialLabelId, loading = false, renderArtwork, onPlayTrack, onPlayAlbum, onPlayLabel, favourites }: Props) {
  const palette = theme[useColorScheme() === "dark" ? "dark" : "light"];
  const card = { paddingHorizontal: 12, paddingVertical: 8, marginVertical: 3, backgroundColor: palette.surface, borderRadius: 10, borderColor: palette.hairline, borderWidth: 1 };
  const primaryText = { color: palette.textPrimary };
  const secondaryText = { color: palette.textSecondary };
  const { width } = useWindowDimensions();
  const gridColumns = 2;
  const gridGap = 14;
  const gridCellWidth = Math.max(0, (width - 40 - gridGap * (gridColumns - 1)) / gridColumns);
  const gridArtworkSize = Math.max(0, Math.floor(gridCellWidth));
  const [page, setPage] = useState<PageState>({
    entity: "albums", offset: 0, ...(initialArtistId ? { artistId: initialArtistId } : {}), ...(initialGenreId ? { genreId: initialGenreId } : {}), ...(initialLabelId ? { labelId: initialLabelId } : {}),
  });
  const [albumId, setAlbumId] = useState<string | undefined>(initialAlbumId);
  const [trackId, setTrackId] = useState<string | undefined>();
  const [trackOriginSearch, setTrackOriginSearch] = useState(false);
  const [trackOriginPage, setTrackOriginPage] = useState<PageState | null>(null);
  const [trackAlbumReturn, setTrackAlbumReturn] = useState(false);
  const [trackRetryVersion, setTrackRetryVersion] = useState(0);
  const [artistDetailId, setArtistDetailId] = useState<string | undefined>();
  const [artistTracksOffset, setArtistTracksOffset] = useState(0);
  const [artistRetryVersion, setArtistRetryVersion] = useState(0);
  const [artistOriginSearch, setArtistOriginSearch] = useState(false);
  const [artistOriginPage, setArtistOriginPage] = useState<PageState | null>(null);
  const [detailOffset, setDetailOffset] = useState(0);
  const [search, setSearch] = useState("");
  const [searchMode, setSearchMode] = useState(false);
  const [searchType, setSearchType] = useState<SearchType>("all");
  const [searchOrigin, setSearchOrigin] = useState(false);
  const [genreOriginSearch, setGenreOriginSearch] = useState(false);
  const [genreTracksOffset, setGenreTracksOffset] = useState(0);
  const [genreRetryVersion, setGenreRetryVersion] = useState(0);
  const [favouriteVersion, setFavouriteVersion] = useState(0);
  const [favouriteError, setFavouriteError] = useState(false);
  const [favouritesMode, setFavouritesMode] = useState(false);
  const [favouritesOffset, setFavouritesOffset] = useState(0);
  const [albumLayout, setAlbumLayout] = useState<"grid" | "list">("grid");
  const [albumSort, setAlbumSort] = useState<"title" | "artist" | "year">("title");
  const [albumBrowseRetry, setAlbumBrowseRetry] = useState(0);
  const [albumArtistFilter, setAlbumArtistFilter] = useState<ArtistDto | undefined>();
  const [albumArtistPickerOpen, setAlbumArtistPickerOpen] = useState(false);
  const [albumArtistOffset, setAlbumArtistOffset] = useState(0);
  const [albumGenreFilter, setAlbumGenreFilter] = useState<{ id: string; name: string } | undefined>();
  const [albumGenrePickerOpen, setAlbumGenrePickerOpen] = useState(false);
  const [albumGenreOffset, setAlbumGenreOffset] = useState(0);
  const [albumGenreRetry, setAlbumGenreRetry] = useState(0);
  const listRef = useRef<FlatList<Row> | null>(null);
  const browseScrollOffset = useRef(0);
  const [returnToBrowse, setReturnToBrowse] = useState(false);
  const [pendingScroll, setPendingScroll] = useState<{ offset: number } | null>(null);
  const previousGridColumns = useRef(gridColumns);
  useEffect(() => {
    if (previousGridColumns.current === gridColumns) return;
    previousGridColumns.current = gridColumns;
    browseScrollOffset.current = 0;
    setPendingScroll({ offset: 0 });
  }, [gridColumns]);
  const openAlbum = (id: string, fromBrowse: boolean) => {
    setReturnToBrowse(fromBrowse);
    setPendingScroll({ offset: 0 });
    setAlbumId(id);
    setDetailOffset(0);
  };
  const trackLoad: TrackLoad | undefined = useMemo(() => {
    void trackRetryVersion;
    if (!trackId || trackAlbumReturn || loading) return undefined;
    try {
      const track = queries.getTrack(trackId);
      return track ? { status: "loaded", track } : { status: "missing" };
    } catch {
      return { status: "error" };
    }
  }, [queries, trackId, trackAlbumReturn, loading, trackRetryVersion]);
  const openTrack = (track: TrackDto) => {
    setTrackOriginSearch(searchMode);
    setTrackOriginPage(!searchMode ? page : null);
    setTrackAlbumReturn(false);
    setTrackId(track.id);
    setAlbumId(undefined);
    setSearchMode(false);
  };
  const detail = useMemo(() => albumId ? queries.getAlbum(albumId) : undefined, [queries, albumId]);
  const label = useMemo(() => page.labelId ? queries.getLabel(page.labelId) : undefined, [queries, page.labelId]);
  const labelAlbums = useMemo(() => page.labelId ? queries.listAlbums(page.offset, size, { labelId: page.labelId }).items : [], [queries, page.labelId, page.offset]);
  const isFavourite = albumId && favourites ? favourites.isFavourite(albumId) : false;
  const trackIsFavourite = trackId && favourites ? favourites.isFavourite(trackId) : false;
  const detailTracks = useMemo(() => albumId ? queries.listTracks(detailOffset, size, { albumId }).items : [], [queries, albumId, detailOffset]);
  const searchResults = useMemo(() => searchMode && search.trim() ? queries.search(search.trim(), 100) : { albums: [], artists: [], genres: [], tracks: [] }, [queries, search, searchMode]);
  const genreLoad: GenreLoad | undefined = useMemo(() => {
    void genreRetryVersion;
    if (!page.genreId) return undefined;
    try {
      const genre = queries.getGenreHeader(page.genreId);
      if (!genre) return { status: "missing" };
      return {
        status: "loaded",
        name: genre.name,
        albums: queries.listAlbums(page.offset, size, { genreId: page.genreId }).items,
        tracks: queries.listTracks(genreTracksOffset, size, { genreId: page.genreId }).items,
      };
    } catch {
      return { status: "error" };
    }
  }, [queries, page.genreId, page.offset, genreTracksOffset, genreRetryVersion]);
  const artistLoad: ArtistLoad | undefined = useMemo(() => {
    void artistRetryVersion;
    if (!artistDetailId) return undefined;
    try {
      const artist = queries.getArtist(artistDetailId);
      if (!artist) return { status: "missing" };
      return {
        status: "loaded",
        artist,
        albums: queries.listAlbums(page.offset, size, { artistId: artistDetailId }).items,
        tracks: queries.listTracks(artistTracksOffset, size, { artistId: artistDetailId }).items,
      };
    } catch {
      return { status: "error" };
    }
  }, [queries, artistDetailId, page.offset, artistTracksOffset, artistRetryVersion]);
  const favouriteLoad = useMemo(() => {
    void favouriteVersion;
    if (!favouritesMode) return undefined;
    try {
      return { result: queries.listFavourites(favouritesOffset, size) };
    } catch {
      return { error: true as const };
    }
  }, [queries, favouritesMode, favouritesOffset, favouriteVersion]);
  const albumArtistChoices = useMemo(() => {
    if (!albumArtistPickerOpen) return { items: [] as ArtistDto[] };
    try {
      return queries.listAlbumArtists(albumArtistOffset, size);
    } catch {
      return { error: true as const };
    }
  }, [queries, albumArtistPickerOpen, albumArtistOffset]);
  const albumGenreChoices = useMemo(() => {
    void albumGenreRetry;
    if (!albumGenrePickerOpen) return { items: [] as { id: string; name: string }[] };
    try { return queries.listAlbumGenres(albumGenreOffset, size); }
    catch { return { error: true as const }; }
  }, [queries, albumGenrePickerOpen, albumGenreOffset, albumGenreRetry]);
  const albumBrowse = useMemo(() => {
    void albumBrowseRetry;
    if (page.entity !== "albums" || page.artistId || page.genreId) return undefined;
    try {
      return { items: queries.listAlbums(page.offset, size, { ...page, ...(albumArtistFilter ? { artistId: albumArtistFilter.id } : {}), ...(albumGenreFilter ? { genreId: albumGenreFilter.id } : {}), sort: albumSort }).items };
    } catch {
      return { error: true as const };
    }
  }, [queries, page, albumArtistFilter, albumGenreFilter, albumSort, albumBrowseRetry]);
  const list = useMemo(() => {
    if (page.entity === "albums") return {
      albums: page.genreId ? [] : page.artistId ? queries.listAlbums(page.offset, size, { ...page }).items : albumBrowse?.items ?? [],
      artists: [],
      genres: [],
      tracks: page.artistId ? queries.listTracks(page.offset, size, page).items : [],
    };
    if (page.entity === "artists") return { albums: [], artists: queries.listArtists(page.offset, size).items, genres: [], tracks: [] };
    if (page.entity === "genres") return { albums: [], artists: [], genres: queries.listGenres(page.offset, size).items, tracks: [] };
    return { albums: [], artists: [], genres: [], tracks: queries.listTracks(page.offset, size, page).items };
  }, [queries, page, albumBrowse]);
  const rows: Row[] = [];
  const group = (title: string, key: string) => rows.push({ key, label: title, heading: true });
  const albumRow = (album: AlbumDto) => rows.push({ key: `album:${album.id}`, label: `${album.title} · ${album.artistName ?? "Unknown artist"}`, action: () => { setSearchOrigin(searchMode); setSearchMode(false); openAlbum(album.id, !searchMode && !favouritesMode); }, album });
  const trackRow = (track: TrackDto) => rows.push({ key: `track:${track.id}`, label: `${track.title} · ${track.albumTitle}`, action: () => openTrack(track) });
  if (favouritesMode) {
    if (favouriteLoad && "result" in favouriteLoad) {
      const { result } = favouriteLoad;
      group(`Favourites (${result.totalCount})`, "favourites:title");
      for (const favourite of result.items) {
      rows.push({
        key: `favourite:${favourite.id}`,
        label: favourite.label,
        unavailable: !favourite.available,
        ...(!favourite.available ? {} : { favouriteId: favourite.id }),
        ...(!favourite.available ? {} : {
          action: () => {
            setFavouritesMode(false);
            if (favourite.kind === "album") openAlbum(favourite.id, false);
            else if (favourite.kind === "artist") setPage({ entity: "albums", offset: 0, artistId: favourite.id });
            else if (favourite.albumId) openAlbum(favourite.albumId, false);
            if (favourite.kind === "artist") setDetailOffset(0);
          },
        }),
      });
      }
    }
  } else if (searchMode) {
    for (const [heading, key, values] of [["Albums", "albums", searchResults.albums], ["Artists", "artists", searchResults.artists], ["Genres", "genres", searchResults.genres], ["Tracks", "tracks", searchResults.tracks]] as const) {
      if (!values.length || (searchType !== "all" && searchType !== key)) continue;
      group(heading, `heading:${key}`);
      if (key === "albums") for (const item of searchResults.albums) albumRow(item);
       if (key === "artists") for (const item of searchResults.artists) rows.push({ key: `artist:${item.id}`, label: item.name, artist: item, action: () => { setArtistOriginPage(null); setArtistOriginSearch(true); setArtistTracksOffset(0); setPage({ entity: "albums", offset: 0, artistId: item.id }); setArtistDetailId(item.id); setSearchMode(false); } });
      if (key === "genres") for (const item of searchResults.genres) rows.push({ key: `genre:${item.id}`, label: item.name, action: () => { setGenreOriginSearch(true); setGenreTracksOffset(0); setPage({ entity: "albums", offset: 0, genreId: item.id }); setSearchMode(false); } });
      if (key === "tracks") for (const item of searchResults.tracks) trackRow(item);
    }
  } else if (trackId && !trackAlbumReturn) {
    if (trackLoad?.status === "loaded") {
      const track = trackLoad.track;
      group(track.title, "track:title");
      rows.push({ key: "track:album-title", label: `Album · ${track.albumTitle}`, action: () => {
        setTrackAlbumReturn(true);
        setAlbumId(track.albumId);
        setDetailOffset(0);
      } });
      rows.push({ key: "track:artist", label: track.albumArtistName ?? "Unknown artist" });
      rows.push({ key: "track:number", label: `Track ${track.trackNumber ?? "unknown"}` });
      if (track.durationSeconds !== null) rows.push({ key: "track:duration", label: `Duration ${Math.floor(track.durationSeconds / 60)}:${String(track.durationSeconds % 60).padStart(2, "0")}` });
    }
  } else if (albumId) {
    if (detail) {
      rows.push({ key: "detail:artist", label: detail.artistName ?? "Unknown artist", ...(detail.artistId ? { favouriteId: detail.artistId } : {}) });
      rows.push({ key: "detail:count", label: `Tracks (${detail.trackCount})` });
      if (detail.labels?.length) rows.push({ key: "detail:labels", label: `Record label${detail.labels.length === 1 ? "" : "s"} · ${detail.labels.map(label => label.name).join(", ")}` });
      let disc: number | null = null;
      for (const track of detailTracks) {
        if (track.discNumber !== null && track.discNumber !== disc) { disc = track.discNumber; group(`Disc ${disc}`, `disc:${disc}:${detailOffset}`); }
        rows.push({ key: track.id, label: `${track.trackNumber === null ? "" : `${track.trackNumber}. `}${track.title}`, favouriteId: track.id, ...(onPlayTrack ? { action: () => onPlayTrack(track.id, albumId) } : {}) });
      }
    }
  } else if (artistDetailId) {
    if (artistLoad?.status === "loaded") {
      group(artistLoad.artist.name, "artist:title");
      group("Albums", "artist:albums");
      for (const item of artistLoad.albums) albumRow(item);
      if (!artistLoad.albums.length) rows.push({ key: "artist:albums:empty", label: "No albums by this artist" });
      group("Tracks", "artist:tracks");
      for (const item of artistLoad.tracks) trackRow(item);
      if (!artistLoad.tracks.length) rows.push({ key: "artist:tracks:empty", label: "No credited tracks for this artist" });
    }
  } else if (page.genreId) {
    if (genreLoad?.status === "loaded") {
      group(genreLoad.name, "genre:title");
      group("Albums", "genre:albums");
      for (const item of genreLoad.albums) albumRow(item);
      if (!genreLoad.albums.length) rows.push({ key: "genre:albums:empty", label: "No albums in this genre" });
      group("Tracks", "genre:tracks");
      for (const item of genreLoad.tracks) trackRow(item);
      if (!genreLoad.tracks.length) rows.push({ key: "genre:tracks:empty", label: "No tracks in this genre" });
    }
  } else if (page.labelId) {
    if (!label) group("Record label", "label:title");
    for (const item of labelAlbums) albumRow(item);
    if (label && !labelAlbums.length) rows.push({ key: "label:empty", label: "No albums for this label" });
  } else if (page.entity === "albums") {
    group(page.artistId ? "Albums by artist" : page.genreId ? "Albums in genre" : "Albums", "list:title");
    if (!page.artistId && !page.genreId && albumLayout === "grid") {
      for (let index = 0; index < list.albums.length; index += gridColumns) {
        const albums = list.albums.slice(index, index + gridColumns);
        rows.push({ key: `album-grid:${albums[0]!.id}`, label: "", albums });
      }
    } else for (const item of list.albums) albumRow(item);
    if (page.artistId || page.genreId) {
      group("Tracks", "filtered:tracks");
      for (const item of list.tracks) trackRow(item);
    }
  }
  else if (page.entity === "artists") { group("Artists", "list:title"); for (const item of list.artists) rows.push({ key: item.id, label: item.name, artist: item, favouriteId: item.id, action: () => { setArtistOriginPage(page); setArtistOriginSearch(false); setArtistTracksOffset(0); setPage({ entity: "albums", offset: 0, artistId: item.id }); setArtistDetailId(item.id); } }); }
  else if (page.entity === "genres") { group("Genres", "list:title"); for (const item of list.genres) rows.push({ key: item.id, label: item.name, action: () => { setGenreOriginSearch(false); setGenreTracksOffset(0); setPage({ entity: "albums", offset: 0, genreId: item.id }); } }); }
  else { group("Tracks", "list:title"); for (const item of list.tracks) trackRow(item); }
  const back = () => {
    if (albumId && trackAlbumReturn) {
      setAlbumId(undefined);
      setTrackAlbumReturn(false);
      return;
    }
    if (trackId) {
      setTrackId(undefined);
      if (trackOriginSearch) {
        setSearchMode(true);
        setTrackOriginSearch(false);
      } else if (trackOriginPage) {
        setPage(trackOriginPage);
        setTrackOriginPage(null);
      }
      return;
    }
    if (favouritesMode) { setFavouritesMode(false); return; }
    if (artistDetailId && albumId) {
      setAlbumId(undefined);
      setDetailOffset(0);
      return;
    }
    if (artistDetailId) {
      setArtistDetailId(undefined);
      if (artistOriginSearch) {
        setSearchMode(true);
        setArtistOriginSearch(false);
      } else if (artistOriginPage) {
        setPage(artistOriginPage);
        setArtistOriginPage(null);
      } else setPage({ entity: "albums", offset: 0 });
      return;
    }
    if (albumId && searchOrigin) { setReturnToBrowse(false); setPendingScroll({ offset: 0 }); setAlbumId(undefined); setSearchMode(true); setSearchOrigin(false); return; }
    if (albumId) {
      setPendingScroll({ offset: returnToBrowse ? browseScrollOffset.current : 0 });
      setReturnToBrowse(false);
      setAlbumId(undefined);
      setDetailOffset(0);
      return;
    }
    if (page.genreId) {
      setPage({ entity: "genres", offset: 0 });
      if (genreOriginSearch) {
        setSearchMode(true);
        setGenreOriginSearch(false);
      }
      return;
    }
    if (page.labelId) {
      setPage({ entity: "albums", offset: 0 });
      return;
    }
    setSearchMode(false); setSearch(""); setPage({ entity: "albums", offset: 0 });
  };
  const canNext = albumId
    ? detailOffset + detailTracks.length < (detail?.trackCount ?? 0)
    : artistDetailId
      ? Boolean(artistLoad?.status === "loaded" && artistLoad.albums.length === size)
    : page.genreId
      ? Boolean(genreLoad?.status === "loaded" && genreLoad.albums.length === size)
    : page.labelId
      ? labelAlbums.length === size
    : page.entity === "albums"
      ? list.albums.length === size || list.tracks.length === size
        : page.entity === "artists" ? list.artists.length === size
          : page.entity === "genres" ? list.genres.length === size : list.tracks.length === size;
  const favouriteCanNext = favouriteLoad && "result" in favouriteLoad
    ? favouritesOffset + favouriteLoad.result.items.length < favouriteLoad.result.totalCount
    : false;
  const shortcutCount = (entity: "albums" | "artists" | "genres" | "tracks" | "favourites"): number | undefined => {
    try {
      if (entity === "favourites") return queries.countFavourites();
      return queries[entity === "albums" ? "countAlbums" : entity === "artists" ? "countArtists" : entity === "genres" ? "countGenres" : "countTracks"]();
    } catch {
      return undefined;
    }
  };
  const shortcutTitle = (entity: "albums" | "artists" | "genres" | "tracks" | "favourites") => {
    const title = entity[0]!.toUpperCase() + entity.slice(1);
    const count = shortcutCount(entity);
    return count === undefined ? title : `${title} (${count})`;
  };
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
  const albumFilterHeader = !albumId && !searchMode && !favouritesMode && page.entity === "albums" && !page.artistId && !page.genreId && !page.labelId
    ? <AlbumFilterHeader
      albumSort={albumSort} setAlbumSort={setAlbumSort} albumLayout={albumLayout} setAlbumLayout={setAlbumLayout}
      albumArtistFilter={albumArtistFilter} setAlbumArtistFilter={setAlbumArtistFilter}
      albumArtistPickerOpen={albumArtistPickerOpen} setAlbumArtistPickerOpen={setAlbumArtistPickerOpen}
      albumArtistOffset={albumArtistOffset} setAlbumArtistOffset={setAlbumArtistOffset}
      albumArtistRetry={setAlbumBrowseRetry} albumArtistChoices={albumArtistChoices}
      albumGenreFilter={albumGenreFilter} setAlbumGenreFilter={setAlbumGenreFilter}
      albumGenrePickerOpen={albumGenrePickerOpen} setAlbumGenrePickerOpen={setAlbumGenrePickerOpen}
      albumGenreOffset={albumGenreOffset} setAlbumGenreOffset={setAlbumGenreOffset}
      albumGenreRetry={setAlbumGenreRetry} albumGenreChoices={albumGenreChoices}
      albumBrowse={albumBrowse} page={page} setPage={setPage} canNext={canNext} palette={palette}
      resetBrowseScroll={() => { browseScrollOffset.current = 0; setPendingScroll({ offset: 0 }); listRef.current?.scrollToOffset({ offset: 0, animated: false }); }}
      resetSortScroll={() => { browseScrollOffset.current = 0; setPendingScroll(null); listRef.current?.scrollToOffset({ offset: 0, animated: false }); }}
      resetLayoutScroll={() => { browseScrollOffset.current = 0; setPendingScroll({ offset: 0 }); }}
    />
    : null;
  const labelAlbumCount = label?.albumCount ?? labelAlbums.length;
  const labelDetailHeader = !albumId && !searchMode && !favouritesMode && page.labelId && label
    ? <View style={{ gap: 8, paddingTop: 6, paddingBottom: 12 }}>
      <Text accessibilityRole="header" style={{ fontSize: 24, lineHeight: 30, letterSpacing: -0.4, fontWeight: "700", color: palette.textPrimary }}>{label.name}</Text>
      <Text style={{ fontSize: 14, lineHeight: 20, color: palette.textSecondary }}>{`${labelAlbumCount} ${labelAlbumCount === 1 ? "album" : "albums"}`}</Text>
      {onPlayLabel && labelAlbums.length > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Play all albums from ${label.name}`}
          onPress={() => onPlayLabel(page.labelId!)}
          style={({ pressed }) => ({
            minHeight: 44,
            paddingHorizontal: 18,
            borderRadius: radius.pill,
            backgroundColor: palette.accent,
            alignItems: "center",
            justifyContent: "center",
            alignSelf: "flex-start",
            marginTop: 4,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <Text style={{ color: palette.onAccent, fontSize: 15, fontWeight: "600" }}>Play all albums</Text>
        </Pressable>
      )}
    </View>
    : null;
  return <View style={{ flex: 1, paddingHorizontal: 20, paddingTop: 8, backgroundColor: palette.canvas }}>
      {!albumId && <Text accessibilityRole="header" style={{ fontSize: 30, lineHeight: 36, letterSpacing: -0.6, fontWeight: "700", color: palette.textPrimary }}>Library</Text>}
    {!albumId && <View style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: palette.surface, paddingHorizontal: 14, minHeight: 44, borderWidth: 1, borderColor: palette.hairline, borderRadius: radius.control, marginTop: 8, marginBottom: 4 }}>
      <SearchIcon color={palette.textSecondary} size={17} />
      <TextInput accessibilityLabel="Search library" placeholder="Search albums, artists, genres, tracks" placeholderTextColor={palette.textSecondary} value={search} onChangeText={value => { setSearch(value); setSearchMode(true); }} style={{ flex: 1, color: palette.textPrimary, fontSize: 15, minHeight: 40 }} />
    </View>}
      {!albumId && (trackId || artistDetailId || searchMode || favouritesMode || page.genreId || page.labelId) ? <Pressable accessibilityRole="button" onPress={back} style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "flex-start" }}><ChevronIcon direction="left" color={palette.accent} size={9} /><Text style={{ color: palette.accent, fontSize: 15, fontWeight: "600" }}>{trackId ? trackOriginSearch ? "Back to search results" : artistDetailId ? "Back to artist" : page.genreId ? "Back to genre" : "Back to library" : artistDetailId ? artistOriginSearch ? "Back to search results" : "Back to library" : page.genreId && genreOriginSearch ? "Back to search results" : "Back to library"}</Text></Pressable> : null}
      {!albumId && !trackId && !artistDetailId && !searchMode && !favouritesMode && !page.genreId && !page.labelId && <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" style={{ flexGrow: 0, borderBottomWidth: 1, borderBottomColor: palette.hairline, marginTop: 2 }}>
        {(["albums", "artists", "genres", "tracks", "favourites"] as const).map(entity => <Pressable key={entity} accessibilityRole="button" accessibilityState={{ selected: entity === (favouritesMode ? "favourites" : page.entity) }} onPress={() => {
          if (entity === "favourites") {
            setFavouritesOffset(0);
            setFavouriteVersion(value => value + 1);
            setFavouritesMode(true);
          } else {
            setFavouritesMode(false);
            setPage({ entity, offset: 0 });
          }
         }} style={{ paddingHorizontal: 4, paddingVertical: 10, marginRight: 18, borderBottomWidth: entity === page.entity && !favouritesMode ? 2 : 0, borderBottomColor: palette.accent }}><Text style={{ color: entity === page.entity && !favouritesMode ? palette.textPrimary : palette.textSecondary, fontSize: 14, fontWeight: entity === page.entity && !favouritesMode ? "700" : "500" }}>{shortcutTitle(entity)}</Text></Pressable>)}
      </ScrollView>}
    {searchMode && <View accessibilityRole="tablist" style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingVertical: 6 }}>{(["all", "albums", "artists", "genres", "tracks"] as const).map(type => <Pressable key={type} accessibilityRole="button" accessibilityLabel={type === "all" ? "All" : type[0]!.toUpperCase() + type.slice(1)} accessibilityState={{ selected: searchType === type }} onPress={() => setSearchType(type)} style={pill(searchType === type)}><Text style={{ color: searchType === type ? palette.textPrimary : palette.textSecondary, fontSize: 13, fontWeight: searchType === type ? "600" : "500" }}>{type === "all" ? "All" : type[0]!.toUpperCase() + type.slice(1)}</Text></Pressable>)}</View>}
    {trackId && trackLoad?.status === "loaded" && favourites && <Pressable accessibilityRole="button"
      accessibilityState={{ selected: trackIsFavourite }}
      onPress={() => {
        try {
          favourites.setFavourite(trackId, !trackIsFavourite);
          setFavouriteError(false);
          setFavouriteVersion(value => value + 1);
        } catch {
          setFavouriteError(true);
        }
      }} style={card}><Text style={primaryText}>{trackIsFavourite ? "Remove from favourites" : "Add to favourites"}</Text></Pressable>}
     {favouriteError && <Text accessibilityRole="alert" style={primaryText}>Couldn’t update favourite. Please try again.</Text>}
     {loading && <ActivityIndicator color={palette.accent} accessibilityLabel="Loading library" />}
     {!loading && favouritesMode && favouriteLoad && "error" in favouriteLoad && <View><Text accessibilityRole="alert" style={primaryText}>Couldn’t load favourites. Please try again.</Text><Pressable accessibilityRole="button" accessibilityLabel="Retry favourites" onPress={() => setFavouriteVersion(value => value + 1)} style={card}><Text style={primaryText}>Retry</Text></Pressable></View>}
     {!loading && favouritesMode && favouriteLoad && "result" in favouriteLoad && favouriteLoad.result.totalCount === 0 && <Text style={secondaryText}>No favourites yet</Text>}
       {!loading && page.genreId && genreLoad?.status === "error" && <View><Text accessibilityRole="alert" style={primaryText}>Couldn’t load this genre. Please try again.</Text><Pressable accessibilityRole="button" accessibilityLabel="Retry genre" onPress={() => setGenreRetryVersion(value => value + 1)} style={card}><Text style={primaryText}>Retry</Text></Pressable></View>}
       {!loading && page.genreId && genreLoad?.status === "missing" && <Text style={secondaryText}>This genre is no longer available in the local library</Text>}
       {!loading && artistDetailId && artistLoad?.status === "error" && <View><Text accessibilityRole="alert" style={primaryText}>Couldn’t load this artist. Please try again.</Text><Pressable accessibilityRole="button" accessibilityLabel="Retry artist" onPress={() => setArtistRetryVersion(value => value + 1)} style={card}><Text style={primaryText}>Retry</Text></Pressable></View>}
       {!loading && artistDetailId && artistLoad?.status === "missing" && <Text style={secondaryText}>This artist is no longer available in the local library</Text>}
       {!loading && trackId && trackLoad?.status === "error" && <View><Text accessibilityRole="alert" style={primaryText}>Couldn’t load this track. Please try again.</Text><Pressable accessibilityRole="button" accessibilityLabel="Retry track" onPress={() => setTrackRetryVersion(value => value + 1)} style={card}><Text style={primaryText}>Retry</Text></Pressable></View>}
       {!loading && trackId && trackLoad?.status === "missing" && <Text style={secondaryText}>This track is no longer available in the local library</Text>}
        {!loading && page.labelId && !label && <Text style={secondaryText}>This record label is no longer available in the local library</Text>}
        {!loading && !favouritesMode && !page.genreId && !page.labelId && !artistDetailId && !(page.entity === "albums" && !page.artistId && !searchMode) && rows.length === 0 && <Text style={secondaryText}>{searchMode ? searchType === "all" ? "No results found" : `No ${searchType} found` : albumId ? "This album is no longer available in the local library" : "No items in this library"}</Text>}
       <FlatList testID={albumId ? "album-detail-list" : artistDetailId ? "artist-detail-list" : page.genreId ? "genre-library-list" : page.labelId ? "label-library-list" : !searchMode && !favouritesMode && page.entity === "albums" && !page.artistId ? "album-library-list" : undefined} style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: TAB_BAR_CLEARANCE + 84 }} key={albumId ? "detail" : "library"} ref={listRef} data={!albumId && (page.genreId || artistDetailId) && loading ? [] : rows} keyExtractor={row => row.key}
      onScroll={event => {
        if (!albumId && !searchMode && !favouritesMode) browseScrollOffset.current = event.nativeEvent.contentOffset.y;
      }}
      scrollEventThrottle={16}
      onContentSizeChange={() => {
        const offset = pendingScroll?.offset;
        if (offset !== undefined) {
          listRef.current?.scrollToOffset({ offset, animated: false });
          setPendingScroll(null);
        }
      }}
        ListHeaderComponent={albumId && detail
          ? <AlbumDetailHeader
            albumId={albumId} detail={detail} palette={palette} width={width}
            trackAlbumReturn={trackAlbumReturn} searchOrigin={searchOrigin} page={page}
            artistDetailId={artistDetailId} onBack={back} renderArtwork={renderArtwork ? album => renderArtwork(album) ?? undefined : undefined}
            onPlayAlbum={onPlayAlbum} isFavourite={isFavourite} favourites={favourites}
            setFavouriteError={setFavouriteError} setFavouriteVersion={setFavouriteVersion}
          />
          : labelDetailHeader ?? albumFilterHeader ?? undefined}
       renderItem={({ item }) => item.heading
        ? <Text accessibilityRole="header" style={{ color: item.key === "list:title" ? palette.textTertiary : palette.textPrimary, fontWeight: "600", fontSize: item.key === "list:title" ? 13 : 18, lineHeight: item.key === "list:title" ? 18 : 24, letterSpacing: item.key === "list:title" ? 0.5 : -0.2, paddingTop: item.key === "list:title" ? 2 : 14, paddingBottom: 6 }}>{item.label}</Text>
         : item.albums ? <View style={{ flexDirection: "row", gap: gridGap }}>{item.albums.map(album => <View key={album.id} style={{ width: gridCellWidth, paddingBottom: 16 }}>
         <Pressable accessibilityRole="button" accessibilityLabel={`${album.title} · ${album.artistName ?? "Unknown artist"}`} onPress={() => { setSearchOrigin(false); openAlbum(album.id, true); }} style={({ pressed }) => ({ opacity: pressed ? 0.78 : 1 })}>
           {renderArtwork?.({ title: album.title, artworkUri: album.artworkUri, size: gridArtworkSize })}
           <Text numberOfLines={2} style={{ color: palette.textPrimary, fontSize: 14, lineHeight: 19, fontWeight: "600", marginTop: 8 }}>{album.title}</Text>
           <Text numberOfLines={1} style={{ color: palette.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 1 }}>{album.artistName ?? "Unknown artist"}</Text>
         </Pressable>
       </View>)}</View>
          : <View style={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: palette.hairline }}>
            {item.album && renderArtwork?.({ title: item.album.title, artworkUri: item.album.artworkUri, size: 56 })}
            {item.artist && renderArtwork?.({ title: item.artist.name, artworkUri: item.artist.artworkUri, artworkUris: item.artist.artworkUris, circular: true, size: 56 })}
            <View style={{ flex: 1, minWidth: 0 }}>
              {item.action
                ? <Pressable accessibilityRole="button" accessibilityLabel={item.label} onPress={item.action} style={{ minHeight: 44, justifyContent: "center" }}><Text numberOfLines={2} style={{ color: palette.textPrimary, fontSize: 15, lineHeight: 21, fontWeight: "500" }}>{item.label}</Text></Pressable>
                : <Text style={{ color: item.key === "detail:count" ? palette.textTertiary : palette.textPrimary, fontSize: item.key === "detail:count" ? 13 : 15, fontWeight: item.key === "detail:count" ? "600" : "500" }}>{item.label}</Text>}
              {item.unavailable && <Text style={[secondaryText, { fontSize: 12 }]}>This item is no longer available in the local library.</Text>}
            </View>
            {item.favouriteId && favourites && <IconButton accessibilityLabel={`${favourites.isFavourite(item.favouriteId) ? "Remove" : "Add"} ${item.label} favourite`} accessibilityState={{ selected: favourites.isFavourite(item.favouriteId) }} onPress={() => { try { const removing = favourites.isFavourite(item.favouriteId!); favourites.setFavourite(item.favouriteId!, !removing); setFavouriteError(false); if (favouritesMode && removing) setFavouritesOffset(0); setFavouriteVersion(value => value + 1); } catch { setFavouriteError(true); } }}>
              <HeartIcon filled={favourites.isFavourite(item.favouriteId)} color={favourites.isFavourite(item.favouriteId) ? palette.accent : palette.textTertiary} size={18} />
            </IconButton>}
          </View>} />
      {!loading && !searchMode && !albumId && !artistDetailId && !favouritesMode && page.labelId && label && (page.offset > 0 || canNext) && <View style={{ flexDirection: "row" }}>
       {page.offset > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Previous album page" onPress={() => setPage(value => ({ ...value, offset: Math.max(0, value.offset - size) }))} style={card}><Text style={primaryText}>Previous albums</Text></Pressable>}
       {canNext && <Pressable accessibilityRole="button" accessibilityLabel="Next album page" onPress={() => setPage(value => ({ ...value, offset: value.offset + size }))} style={card}><Text style={primaryText}>Next albums</Text></Pressable>}
     </View>}
      {!loading && !searchMode && !albumId && !artistDetailId && !favouritesMode && page.genreId && genreLoad?.status === "loaded" && <View style={{ flexDirection: "row" }}>
       {page.offset > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Previous album page" onPress={() => setPage(value => ({ ...value, offset: Math.max(0, value.offset - size) }))} style={card}><Text style={primaryText}>Previous albums</Text></Pressable>}
       {canNext && <Pressable accessibilityRole="button" accessibilityLabel="Next album page" onPress={() => setPage(value => ({ ...value, offset: value.offset + size }))} style={card}><Text style={primaryText}>Next albums</Text></Pressable>}
       {genreTracksOffset > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Previous track page" onPress={() => setGenreTracksOffset(value => Math.max(0, value - size))} style={card}><Text style={primaryText}>Previous tracks</Text></Pressable>}
       {genreLoad.tracks.length === size && <Pressable accessibilityRole="button" accessibilityLabel="Next track page" onPress={() => setGenreTracksOffset(value => value + size)} style={card}><Text style={primaryText}>Next tracks</Text></Pressable>}
     </View>}
      {!loading && !searchMode && !albumId && !artistDetailId && !favouritesMode && page.artistId && artistLoad?.status === "loaded" && <View style={{ flexDirection: "row" }}>
       {page.offset > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Previous album page" onPress={() => setPage(value => ({ ...value, offset: Math.max(0, value.offset - size) }))} style={card}><Text style={primaryText}>Previous albums</Text></Pressable>}
       {artistLoad.albums.length === size && <Pressable accessibilityRole="button" accessibilityLabel="Next album page" onPress={() => setPage(value => ({ ...value, offset: value.offset + size }))} style={card}><Text style={primaryText}>Next albums</Text></Pressable>}
     </View>}
     {favouritesMode && favouriteLoad && "result" in favouriteLoad && (favouritesOffset > 0 || favouriteCanNext) && <View style={{ flexDirection: "row" }}>
      {favouritesOffset > 0 && <Pressable accessibilityRole="button" onPress={() => setFavouritesOffset(value => Math.max(0, value - size))} style={card}><Text style={primaryText}>Previous page</Text></Pressable>}
      {favouriteCanNext && <Pressable accessibilityRole="button" onPress={() => setFavouritesOffset(value => value + size)} style={card}><Text style={primaryText}>Next page</Text></Pressable>}
    </View>}
       {artistDetailId && artistLoad?.status === "loaded" && !loading && <View style={{ flexDirection: "row" }}>
        {page.offset > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Previous album page" onPress={() => setPage(value => ({ ...value, offset: Math.max(0, value.offset - size) }))} style={card}><Text style={primaryText}>Previous albums</Text></Pressable>}
        {artistLoad.albums.length === size && <Pressable accessibilityRole="button" accessibilityLabel="Next album page" onPress={() => setPage(value => ({ ...value, offset: value.offset + size }))} style={card}><Text style={primaryText}>Next albums</Text></Pressable>}
        {artistTracksOffset > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Previous track page" onPress={() => setArtistTracksOffset(value => Math.max(0, value - size))} style={card}><Text style={primaryText}>Previous tracks</Text></Pressable>}
        {artistLoad.tracks.length === size && <Pressable accessibilityRole="button" accessibilityLabel="Next track page" onPress={() => setArtistTracksOffset(value => value + size)} style={card}><Text style={primaryText}>Next tracks</Text></Pressable>}
      </View>}
    {albumId && !searchMode && detailOffset > 0 && <Pressable accessibilityRole="button" onPress={() => setDetailOffset(value => Math.max(0, value - size))} style={card}><Text style={primaryText}>Previous tracks</Text></Pressable>}
    {albumId && !searchMode && canNext && <Pressable accessibilityRole="button" onPress={() => setDetailOffset(value => value + size)} style={card}><Text style={primaryText}>More tracks</Text></Pressable>}
  </View>;
}

export const LibraryExplorer = React.memo(LibraryExplorerView);
