import { useEffect, useMemo, useState } from "react";
import { Alert, Platform, Pressable, ScrollView, Text as NativeText, TextInput as NativeTextInput, View, useColorScheme } from "react-native";
import type { ComponentProps } from "react";
import { minimumTouchTarget, resolveColorScheme, spacing, TAB_BAR_CLEARANCE, theme, typography } from "./theme";
import { BottomSheet, DiceIcon, DiscIcon, HistoryIcon, IconButton, ListIcon, MoreIcon, PinIcon, PlayIcon, SheetMenuRow, ShuffleIcon, SlidersIcon } from "./ui";
import type { MusicQuery } from "../contracts/query";
import type { PlaybackProvider } from "../contracts/providers";
import { executeMixPlan } from "../application/mix-play";
import { planAlbumShuffle, planBalancedTrackShuffle, planSurpriseMe, planTrackShuffle, type ShufflePlan, type ShuffleTrack } from "../domain/shuffle";
type Playlist = { id: string; kind: "static"; name: string; trackIds: string[]; pinned: boolean } | { id: string; kind: "smart"; name: string; query: MusicQuery; pinned: boolean };

type Library = {
  previewQuery: (query: unknown, options?: { pageSize?: number }) => { ok: true; totalMatches: number; items: Record<string, unknown>[] } | { ok: false; message: string } | null;
  listPlaylists: () => Playlist[];
  saveSmartPlaylist: (input: { id?: string; name: string; query: unknown }) => unknown;
  saveStaticPlaylist: (input: { id?: string; name: string; trackIds: readonly string[] }) => unknown;
  deletePlaylist: (id: string) => void;
  getHomeRails: () => { id: string; items: { id: string }[] }[] | null;
  pinPlaylistToHome: (id: string) => void;
  unpinPlaylistFromHome: (id: string) => void;
  queries: { listAlbums: (offset?: number, limit?: number) => { items: { id: string; title: string; trackCount: number; artistId: string | null }[] }; listArtists: (offset?: number, limit?: number) => { items: { id: string; name: string }[] }; listGenres: (offset?: number, limit?: number) => { items: { id: string; name: string }[] }; listTracks: (offset?: number, limit?: number, filters?: { albumId?: string }) => { items: { id: string; title: string; albumId: string; discNumber: number | null; trackNumber: number | null; sourceOrder?: number | null; albumTitle: string }[] } };
};
type Group = { all?: Filter[]; any?: Filter[] };
type Leaf = { field: string; operator: string; value: string | number | boolean | string[] };
type Filter = Group | Leaf;
const fieldOperators: Record<string, string[]> = {
  genre: ["in", "notIn"], artist: ["in", "notIn"], albumArtist: ["in", "notIn"],
  title: ["equals", "contains", "notEquals"], albumTitle: ["equals", "contains"],
  releaseYear: ["equals", "between", "before", "after", "isUnknown"],
  releaseDate: ["before", "after", "between", "startedBy", "isUnknown"],
  editionReleaseDate: ["before", "after", "between", "isUnknown"],
  addedAt: ["withinDays", "olderThanDays", "isKnown", "isUnknown"],
  lastPlayedAt: ["withinDays", "olderThanDays", "isUnknown"],
  playCount: ["lt", "gt", "eq", "between"], favourite: ["eq"],
  durationSeconds: ["lt", "gt", "eq", "between", "isUnknown"],
};
const fields = Object.keys(fieldOperators);
function Text(props: ComponentProps<typeof NativeText>) {
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  return <NativeText {...props} style={[{ color: colors.textPrimary, fontSize: typography.body }, props.style]} />;
}
function TextInput(props: ComponentProps<typeof NativeTextInput>) {
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  const touchTarget = minimumTouchTarget[Platform.OS === "ios" ? "ios" : "android"];
  return <NativeTextInput
    placeholderTextColor={colors.textSecondary}
    {...props}
    style={[{
      minHeight: touchTarget,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 8,
      backgroundColor: colors.surface,
      color: colors.textPrimary,
      fontSize: typography.body,
    }, props.style]}
  />;
}
function Button({ title, onPress, variant = "secondary" }: { title: string; onPress: () => void; variant?: "primary" | "secondary" | "ghost" }) {
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  const touchTarget = minimumTouchTarget[Platform.OS === "ios" ? "ios" : "android"];
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: false }} style={({ pressed }) => ({
    minHeight: touchTarget, minWidth: touchTarget, paddingHorizontal: variant === "ghost" ? spacing.sm : spacing.md,
    paddingVertical: spacing.sm, backgroundColor: variant === "primary" ? colors.accent : variant === "secondary" ? colors.raised : "transparent",
    borderWidth: variant === "secondary" ? 1 : 0, borderColor: colors.hairline, borderRadius: variant === "primary" ? 999 : 12,
    justifyContent: "center", alignItems: "center", opacity: pressed ? 0.72 : 1,
  })} onPress={onPress}><Text style={{ color: variant === "primary" ? colors.onAccent : colors.textPrimary, fontSize: 15, lineHeight: 20, fontWeight: variant === "primary" ? "600" : "500" }}>{title}</Text></Pressable>;
}
function allPages<T>(read: (offset: number, limit: number) => { items: T[] }): T[] {
  const items: T[] = [];
  const pageSize = 500;
  for (;;) {
    const page = read(items.length, pageSize).items;
    items.push(...page);
    if (page.length < pageSize) return items;
  }
}
function GroupEditor({ group, change, depth, options }: { group: Group; change: (next: Group) => void; depth: number; options: { artists: {id:string;name:string}[]; genres: {id:string;name:string}[] } }) {
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  const key = "all" in group ? "all" : "any";
  const children = group[key] ?? [];
  const replace = (index: number, item: Filter | null) => change({ [key]: children.flatMap((child, i) => i === index ? item ? [item] : [] : [child]) });
  return <View style={{ gap: spacing.sm, padding: spacing.md, marginLeft: depth * spacing.sm, backgroundColor: colors.surface, borderRadius: 8 }}>
    <Text style={{ fontSize: typography.section, fontWeight: "600" }}>Match</Text><Button title={key === "all" ? "ALL (switch to ANY)" : "ANY (switch to ALL)"} onPress={() => change({ [key === "all" ? "any" : "all"]: children })} />
    {children.map((child, i) => <View key={i} style={{ gap: 5 }}>
      {"field" in child ? <View style={{ gap: spacing.xs }}>
        <Button title={`Field: ${child.field}`} onPress={() => { const field = fields[(fields.indexOf(child.field) + 1) % fields.length]!; replace(i, { field, operator: fieldOperators[field]![0]!, value: field === "artist" || field === "genre" ? [""] : "" }); }} />
        <Button title={`Operator: ${child.operator}`} onPress={() => { const operators = fieldOperators[child.field] ?? ["equals"]; const operator = operators[(operators.indexOf(child.operator) + 1) % operators.length]!; const value = ["isKnown", "isUnknown"].includes(operator) ? undefined : operator === "in" || operator === "notIn" ? [""] : operator === "between" ? [0, 1] : ""; replace(i, { ...child, operator, value: value as Leaf["value"] }); }} />
        {!["isKnown", "isUnknown"].includes(child.operator) && <TextInput accessibilityLabel={`${child.field} value`} value={Array.isArray(child.value) ? child.value.join(", ") : String(child.value ?? "")} onChangeText={value => replace(i, { ...child, value: child.operator === "in" || child.operator === "notIn" ? value.split(",").map(item => item.trim()).filter(Boolean) : value })} style={{ borderWidth: 1, padding: 8 }} />}
        {(child.field === "artist" || child.field === "genre") && (child.field === "artist" ? options.artists : options.genres).map(option => <Button key={option.id} title={`Use ${option.name}`} onPress={() => replace(i, { ...child, value: [option.id] })} />)}
      </View> : <GroupEditor group={child} depth={depth + 1} options={options} change={next => replace(i, next)} />}
      <Button title="Remove condition" onPress={() => replace(i, null)} />
    </View>)}
    {depth < 8 && children.length < 99 && <Button title="Add condition" onPress={() => change({ [key]: [...children, { field: "title", operator: "contains", value: "" }] })} />}
    {depth < 7 && children.length < 99 && <Button title="Add subgroup" onPress={() => change({ [key]: [...children, { all: [] }] })} />}
  </View>;
}
export function MixBuilder({ library, simulator, onPlayMix }: { library: Library; simulator?: PlaybackProvider; onPlayMix?: (plan: ShufflePlan) => void }) {
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  const [entity, setEntity] = useState<"album" | "artist" | "track">("album");
  const [filter, setFilter] = useState<Group>({ all: [] });
  const [name, setName] = useState("");
  const [id, setId] = useState<string>();
  const [sort, setSort] = useState("title");
  const [direction, setDirection] = useState<"asc" | "desc">("asc");
  const [limit, setLimit] = useState("");
  const [preview, setPreview] = useState<ReturnType<Library["previewQuery"]>>();
  const [previewError, setPreviewError] = useState<string>();
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [mixPlan, setMixPlan] = useState<ShufflePlan>();
  const [playOutcome, setPlayOutcome] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [creatingStatic, setCreatingStatic] = useState(false);
  const [openActions, setOpenActions] = useState<string>();
  const artists = library.queries.listArtists(0, 100).items, genres = library.queries.listGenres(0, 100).items;
  const query: MusicQuery = useMemo(() => ({ version: 1, entity, filter: filter as MusicQuery["filter"], orderBy: [{ field: sort as "title", direction }], ...(limit ? { limit: Number(limit) } : {}) }), [entity, filter, sort, direction, limit]);
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try { setPreviewError(undefined); setPreview(library.previewQuery(query, { pageSize: 12 })); }
      catch (error) { setPreview(undefined); setPreviewError(error instanceof Error ? error.message : "Could not preview query."); }
    });
    return () => { cancelled = true; };
  }, [query, library]);
  const refresh = () => setPlaylists(library.listPlaylists());
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) setPlaylists(library.listPlaylists()); });
    return () => { cancelled = true; };
  }, [library]);
  const save = () => { try { library.saveSmartPlaylist({ ...(id ? { id } : {}), name, query }); setId(undefined); setName(""); refresh(); } catch (error) { Alert.alert("Could not save mix", error instanceof Error ? error.message : "Invalid mix."); } };
  const buildMix = (kind: "surprise" | "track" | "album" | "balanced" | "rediscovery", seed = 1) => {
    try {
      const albums = allPages(library.queries.listAlbums);
      const sourceTracks = allPages(library.queries.listTracks);
      const albumsById = new Map(albums.map(album => [album.id, album]));
      const tracks: ShuffleTrack[] = sourceTracks.flatMap(track => {
        const album = albumsById.get(track.albumId);
        if (!album) return [];
        const order = track.sourceOrder ?? 0;
        return [{ id: track.id, albumId: track.albumId, primaryArtistId: album.artistId ?? "unknown", discNumber: track.discNumber ?? 1, trackNumber: track.trackNumber ?? order + 1, playableRef: track.id, title: track.title }];
      });
      const tracksByAlbum = new Map<string, ShuffleTrack[]>();
      for (const track of tracks) {
        const albumTracks = tracksByAlbum.get(track.albumId);
        if (albumTracks) albumTracks.push(track);
        else tracksByAlbum.set(track.albumId, [track]);
      }
      const albumInputs = albums.map(album => {
        const albumTracks = tracksByAlbum.get(album.id) ?? [];
        return { id: album.id, title: album.title, tracks: albumTracks, orderVerified: albumTracks.length === album.trackCount && albumTracks.length > 0, playCount: 0, lastPlayedAt: new Date(0), isFavourite: false };
      });
      const next = kind === "surprise" ? planSurpriseMe(albumInputs, { seed })
        : kind === "album" ? planAlbumShuffle(albumInputs, { seed })
          : kind === "balanced" ? planBalancedTrackShuffle(tracks, { seed })
          : kind === "rediscovery" ? (() => {
            const rankedAlbumIds = library.getHomeRails()?.find(rail => rail.id === "rediscover")?.items.map(item => item.id) ?? [];
            const ranked = rankedAlbumIds.flatMap(albumId => tracks.filter(track => track.albumId === albumId));
            const queued = ranked.slice(0, 250);
            return { tracks: queued, totalEligibleCount: ranked.length, queuedCount: queued.length, remainingEligibleCount: Math.max(0, ranked.length - queued.length), skippedAlbums: [], disableNativeShuffle: false, algorithmVersion: "v1" as const };
          })()
              : planTrackShuffle(tracks, { seed });
      setMixPlan(next);
      setPlayOutcome(undefined);
      return next;
    } catch (error) { Alert.alert("Could not build mix", error instanceof Error ? error.message : "Local library snapshot is unavailable."); }
  };
  const playMix = async (plan = mixPlan) => {
    if (!simulator || !plan) return;
    const outcome = await executeMixPlan({ provider: simulator, targetId: "sim-room-0", plan, idGenerator: () => `mix-${Date.now()}-${Math.random()}` });
    const rooms = await simulator.listTargets();
    const targetName = rooms.ok ? rooms.value.find(target => target.id === "sim-room-0")?.name ?? "unknown room" : "unknown room";
    setPlayOutcome(`${outcome.status} · ${targetName}${outcome.message ? ` · ${outcome.message}` : ""}`);
  };
  const playSaved = (playlist: Playlist) => {
    const allTracks = allPages(library.queries.listTracks);
    const albumsById = new Map(allPages(library.queries.listAlbums).map(album => [album.id, album]));
    let selected: typeof allTracks;
    if (playlist.kind === "static") {
      const byId = new Map(allTracks.map(track => [track.id, track]));
      selected = playlist.trackIds.flatMap(trackId => {
        const track = byId.get(trackId);
        return track ? [track] : [];
      });
    } else {
      const result = library.previewQuery(playlist.query, { pageSize: 500 });
      if (!result?.ok) return;
      const ids = new Set(result.items.flatMap(item => typeof item.id === "string" ? [item.id] : []));
      selected = playlist.query.entity === "track" ? allTracks.filter(track => ids.has(track.id))
        : playlist.query.entity === "album" ? allTracks.filter(track => ids.has(track.albumId))
          : allTracks.filter(track => {
            const album = albumsById.get(track.albumId);
            return album?.artistId && ids.has(album.artistId);
          });
    }
    const tracks: ShuffleTrack[] = selected.flatMap((track, index) => {
      const album = albumsById.get(track.albumId);
      return album ? [{ id: track.id, albumId: track.albumId, primaryArtistId: album.artistId ?? "unknown", discNumber: track.discNumber ?? 1, trackNumber: track.trackNumber ?? (track.sourceOrder ?? index) + 1, playableRef: track.id, title: track.title }] : [];
    });
    if (tracks.length) onPlayMix?.({ tracks, totalEligibleCount: tracks.length, queuedCount: tracks.length, remainingEligibleCount: 0, skippedAlbums: [], disableNativeShuffle: true });
  };
  return <ScrollView style={{ backgroundColor: colors.canvas }} contentContainerStyle={{ paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: TAB_BAR_CLEARANCE + 84, gap: spacing.md }}>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md, marginBottom: spacing.sm }}>
      <View style={{ flex: 1, gap: spacing.xs }}>
        <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: 32, lineHeight: 38, letterSpacing: -0.8, fontWeight: "700" }}>Mixes</Text>
        <Text style={{ color: colors.textSecondary }}>Make room for a different kind of listening.</Text>
      </View>
      <Button title="New mix" variant="primary" onPress={() => setCreating(true)} />
    </View>
    {playlists.filter(playlist => playlist.kind === "smart").length > 0 && <>
      <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typography.section, lineHeight: 26, fontWeight: "600", marginTop: spacing.sm }}>Your mixes</Text>
      {playlists.map((playlist, index) => <View key={playlist.id} style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.sm, borderBottomWidth: index === playlists.length - 1 ? 0 : 1, borderBottomColor: colors.hairline }}>
        <View style={{ width: 42, height: 42, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.hairline, alignItems: "center", justifyContent: "center" }}>
          {playlist.kind === "static" ? <ListIcon color={colors.accent} size={18} /> : <SlidersIcon color={colors.accent} size={18} />}
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={1} style={{ fontWeight: "600" }}>{playlist.name}</Text>
          <Text numberOfLines={1} style={{ color: colors.textSecondary, fontSize: typography.caption }}>{playlist.kind === "static" ? `${playlist.trackIds.length} tracks · Static playlist` : `${playlist.query.entity === "album" ? "Albums" : playlist.query.entity === "artist" ? "Artists" : "Tracks"} · ${playlist.query.filter && !("all" in playlist.query.filter && playlist.query.filter.all.length === 0) ? "Custom rules" : `All ${playlist.query.entity === "album" ? "albums" : playlist.query.entity === "artist" ? "artists" : "tracks"}`}${playlist.pinned ? " · Pinned" : ""}`}</Text>
        </View>
        <IconButton variant="secondary" accessibilityLabel={`Play ${playlist.name}`} onPress={() => playSaved(playlist)}>
          <PlayIcon color={colors.accent} size={15} />
        </IconButton>
        <IconButton variant="ghost" accessibilityLabel={`Actions for ${playlist.name}`} onPress={() => setOpenActions(openActions === playlist.id ? undefined : playlist.id)}>
          <MoreIcon color={colors.textSecondary} size={18} />
        </IconButton>
      </View>)}
      <BottomSheet visible={Boolean(openActions && playlists.some(p => p.id === openActions))} title={playlists.find(p => p.id === openActions)?.name ?? "Mix actions"} onRequestClose={() => setOpenActions(undefined)}>
        {(() => {
          const playlist = playlists.find(p => p.id === openActions);
          if (!playlist) return null;
          return <>
            <SheetMenuRow label={playlist.kind === "static" ? "Edit playlist" : "Edit mix"} leading={<SlidersIcon color={colors.textPrimary} size={18} />} onPress={() => {
              if (playlist.kind === "static") setCreatingStatic(true);
              else if (playlist.query.entity !== "label") { setId(playlist.id); setName(playlist.name); setEntity(playlist.query.entity); setFilter((playlist.query.filter as Group) ?? { all: [] }); setEditing(true); }
              setOpenActions(undefined);
            }} />
            {playlist.kind === "smart" && <SheetMenuRow label={playlist.pinned ? "Unpin from Home" : "Pin to Home"} leading={<PinIcon color={colors.textPrimary} size={18} />} onPress={() => { (playlist.pinned ? library.unpinPlaylistFromHome : library.pinPlaylistToHome)(playlist.id); refresh(); setOpenActions(undefined); }} />}
            <SheetMenuRow label="Delete mix" onPress={() => { library.deletePlaylist(playlist.id); refresh(); setOpenActions(undefined); }} />
          </>;
        })()}
      </BottomSheet>
    </>}
    <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typography.section, lineHeight: 26, fontWeight: "600", marginTop: spacing.sm }}>Ready to play</Text>
    {([
      ["surprise", "Surprise me", "A little of everything", <DiceIcon key="d" color={colors.accent} size={19} />],
      ["track", "Track shuffle", "Shuffle tracks across your collection", <ShuffleIcon key="s" color={colors.accent} size={19} />],
      ["album", "Album shuffle", "Play complete albums in a new order", <DiscIcon key="a" color={colors.accent} size={19} />],
      ["balanced", "Balanced shuffle", "Balance artists and albums", <SlidersIcon key="b" color={colors.accent} size={19} />],
      ["rediscovery", "Rediscovery", "Return to albums from your rediscovery list", <HistoryIcon key="r" color={colors.accent} size={19} />],
    ] as const).map(([kind, title, summary, icon], index) => <View key={kind} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md, borderBottomWidth: index === 4 ? 0 : 1, borderBottomColor: colors.hairline, paddingVertical: spacing.sm }}>
      <View style={{ width: 42, height: 42, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.hairline, alignItems: "center", justifyContent: "center" }}>
        {icon}
      </View>
      <View style={{ flex: 1, minWidth: 0, paddingVertical: spacing.xs, gap: 2 }}>
        <Pressable accessibilityRole="button" onPress={() => buildMix(kind)} style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1, minHeight: 30, justifyContent: "center" })}>
          <Text style={{ fontWeight: "600", fontSize: 16 }}>{title}</Text>
        </Pressable>
        <Text numberOfLines={2} style={{ color: colors.textSecondary, fontSize: typography.caption }}>{summary}</Text>
      </View>
      <IconButton variant="secondary" accessibilityLabel={`Play ${title}`} onPress={() => { const plan = buildMix(kind); if (plan && onPlayMix) onPlayMix(plan); else if (plan && simulator) void playMix(plan); }}>
        <PlayIcon color={colors.accent} size={15} />
      </IconButton>
    </View>)}
    {mixPlan && <View accessibilityLiveRegion="polite" style={{ padding: spacing.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.hairline, borderRadius: 16, gap: spacing.xs }}>
      <Text accessibilityRole="header" style={{ fontSize: typography.section, fontWeight: "600" }}>Mix plan</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
        <Text style={{ color: colors.textSecondary, fontSize: typography.caption }}>Queued: {mixPlan.queuedCount}</Text>
        <Text style={{ color: colors.textSecondary, fontSize: typography.caption }}>Remaining eligible: {mixPlan.remainingEligibleCount}</Text>
      </View>
      <Text style={{ color: colors.textSecondary, fontSize: typography.caption }}>Skipped albums: {mixPlan.skippedAlbums.length ? mixPlan.skippedAlbums.map(item => `${item.id} (${item.reason})`).join(", ") : "None"}</Text>
      <Text style={{ color: colors.textSecondary, fontSize: typography.caption }}>Unavoidable repeats: {mixPlan.unavoidableRepeats ?? 0}</Text>
      {mixPlan.tracks.slice(0, 3).map((track, index) => <Text key={`${track.id}-${index}`}>{track.title}</Text>)}
      {simulator && <Button title="Play mix in simulator" variant="primary" onPress={() => { void playMix(); }} />}
      {onPlayMix && mixPlan.tracks.length > 0 && <Button title="Play mix" variant="primary" onPress={() => onPlayMix(mixPlan)} />}
      {simulator && playOutcome && <Text accessibilityRole="alert">Playback outcome · {playOutcome}</Text>}
    </View>}
    <BottomSheet visible={creating} title="Choose a mix type" onRequestClose={() => setCreating(false)}>
      <SheetMenuRow label="Smart mix" subtitle="Dynamic rules that stay updated as your library grows" leading={<SlidersIcon color={colors.accent} size={18} />} onPress={() => { setCreating(false); setEditing(true); setId(undefined); setName(""); setEntity("album"); setFilter({ all: [] }); }} />
      <SheetMenuRow label="Static playlist" subtitle="Hand-picked list of tracks in your chosen order" leading={<ListIcon color={colors.accent} size={18} />} onPress={() => { setCreating(false); setCreatingStatic(true); }} />
    </BottomSheet>
    {editing && <>
    <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typography.section, lineHeight: 26, fontWeight: "600", marginTop: spacing.md }}>Build your mix</Text>
    <Text style={{ color: colors.textSecondary }}>Choose music type</Text>{(["album", "artist", "track"] as const).map(value => <Button key={value} title={`${entity === value ? "Selected" : "Select"} ${value}`} onPress={() => setEntity(value)} />)}
    <GroupEditor group={filter} change={setFilter} depth={0} options={{ artists, genres }} />
    <Text>Sort field</Text><TextInput accessibilityLabel="Sort field" value={sort} onChangeText={setSort} style={{ borderWidth: 1, padding: 8 }} />
    <Button title={`Direction: ${direction}`} onPress={() => setDirection(direction === "asc" ? "desc" : "asc")} />
    <TextInput accessibilityLabel="Optional limit" placeholder="Optional result limit" keyboardType="number-pad" value={limit} onChangeText={setLimit} style={{ borderWidth: 1, padding: 8 }} />
    <TextInput accessibilityLabel="Mix name" placeholder="Mix name" value={name} onChangeText={setName} style={{ borderWidth: 1, padding: 8 }} />
    <Button title={id ? "Save changes" : "Save smart mix"} onPress={() => { if (name.trim()) { save(); setEditing(false); } else Alert.alert("Name your mix", "Enter a name before saving."); }} />
    <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: typography.section, lineHeight: 26, fontWeight: "600", marginTop: spacing.md }}>Live preview</Text>
    {previewError ? <Text accessibilityRole="alert">{previewError}</Text> : preview === null ? <Text>No catalogue published yet.</Text> : preview && !preview.ok ? <Text accessibilityRole="alert">{preview.message}</Text> : preview?.ok ? <><Text>{preview.totalMatches} matching {entity}{preview.totalMatches === 1 ? "" : "s"}</Text>{preview.items.slice(0, 3).map((item, index) => <Text key={String(item.id ?? index)}>{String(item.title ?? item.name ?? item.id ?? "")}</Text>)}</> : null}
    </>}
    {(creatingStatic || playlists.some(playlist => playlist.kind === "static")) && <StaticSection library={library} refresh={refresh} />}
  </ScrollView>;
}
function StaticSection({ library, refresh }: { library: Library; refresh: () => void }) {
  const colors = theme[resolveColorScheme("system", useColorScheme())];
  const [name, setName] = useState(""); const [ids, setIds] = useState<string[]>([]); const [editing, setEditing] = useState<string>();
  const tracks = library.queries.listTracks(0, 100).items;
  return <View style={{ gap: spacing.sm }}><Text accessibilityRole="header" style={{ fontSize: typography.section, fontWeight: "600" }}>Static playlists</Text>
    <TextInput accessibilityLabel="Static playlist name" placeholder="Playlist name" value={name} onChangeText={setName} style={{ borderWidth: 1, padding: 8 }} />
    <Button title={editing ? "Save static playlist" : "Create static playlist"} onPress={() => { try { library.saveStaticPlaylist({ ...(editing ? { id: editing } : {}), name, trackIds: ids }); setName(""); setIds([]); setEditing(undefined); refresh(); } catch (error) { Alert.alert("Could not save playlist", String(error)); } }} />
    {library.listPlaylists().filter((playlist): playlist is Extract<Playlist, { kind: "static" }> => playlist.kind === "static").map(playlist => <View key={playlist.id} style={{ gap: spacing.xs, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.hairline }}>
      <Text>{playlist.name} · {playlist.trackIds.length} tracks</Text>
      <Button title="Rename or edit" onPress={() => { setEditing(playlist.id); setName(playlist.name); setIds(playlist.trackIds); }} />
      {playlist.trackIds.map((trackId, index) => <View key={`${trackId}-${index}`} style={{ flexDirection: "row", gap: 4 }}>
        <Text style={{ flex: 1 }}>{tracks.find(track => track.id === trackId)?.title ?? trackId}</Text>
        <Button title="Remove track" onPress={() => { library.saveStaticPlaylist({ id: playlist.id, name: playlist.name, trackIds: playlist.trackIds.filter((_, position) => position !== index) }); refresh(); }} />
        <Button title="Move up" onPress={() => { if (!index) return; const next = [...playlist.trackIds]; [next[index - 1], next[index]] = [next[index]!, next[index - 1]!]; library.saveStaticPlaylist({ id: playlist.id, name: playlist.name, trackIds: next }); refresh(); }} />
        <Button title="Move down" onPress={() => { if (index >= playlist.trackIds.length - 1) return; const next = [...playlist.trackIds]; [next[index], next[index + 1]] = [next[index + 1]!, next[index]!]; library.saveStaticPlaylist({ id: playlist.id, name: playlist.name, trackIds: next }); refresh(); }} />
      </View>)}
    </View>)}
    {tracks.map(track => <Button key={track.id} title={`Add ${track.title} · ${track.albumTitle}`} onPress={() => setIds(current => [...current, track.id])} />)}
  </View>;
}
