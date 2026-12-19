import { useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import type { MusicQuery } from "../contracts/query";
type Playlist = { id: string; kind: "static"; name: string; trackIds: string[]; pinned: boolean } | { id: string; kind: "smart"; name: string; query: MusicQuery; pinned: boolean };

type Library = {
  previewQuery: (query: unknown, options?: { pageSize?: number }) => { ok: true; totalMatches: number; items: Array<Record<string, unknown>> } | { ok: false; message: string } | null;
  listPlaylists: () => Playlist[];
  saveSmartPlaylist: (input: { id?: string; name: string; query: unknown }) => unknown;
  saveStaticPlaylist: (input: { id?: string; name: string; trackIds: readonly string[] }) => unknown;
  deletePlaylist: (id: string) => void;
  pinPlaylistToHome: (id: string) => void;
  unpinPlaylistFromHome: (id: string) => void;
  queries: { listArtists: (offset?: number, limit?: number) => { items: Array<{ id: string; name: string }> }; listGenres: (offset?: number, limit?: number) => { items: Array<{ id: string; name: string }> }; listTracks: (offset?: number, limit?: number) => { items: Array<{ id: string; title: string; albumTitle: string }> } };
};
type Group = { all?: Filter[]; any?: Filter[] };
type Leaf = { field: string; operator: string; value: string | number | boolean | string[] };
type Filter = Group | Leaf;
const button = { minHeight: 44, padding: 10, backgroundColor: "#eef0f5", borderRadius: 8 } as const;
function Button({ title, onPress }: { title: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: false }} style={button} onPress={onPress}><Text>{title}</Text></Pressable>;
}
function GroupEditor({ group, change, depth, options }: { group: Group; change: (next: Group) => void; depth: number; options: { artists: Array<{id:string;name:string}>; genres: Array<{id:string;name:string}> } }) {
  const key = "all" in group ? "all" : "any";
  const children = group[key] ?? [];
  const replace = (index: number, item: Filter | null) => change({ [key]: children.flatMap((child, i) => i === index ? item ? [item] : [] : [child]) });
  return <View style={{ gap: 8, padding: 10, marginLeft: depth * 8, backgroundColor: "#fff", borderRadius: 8 }}>
    <Text>Match</Text><Button title={key === "all" ? "ALL (switch to ANY)" : "ANY (switch to ALL)"} onPress={() => change({ [key === "all" ? "any" : "all"]: children })} />
    {children.map((child, i) => <View key={i} style={{ gap: 5 }}>
      {"field" in child ? <View style={{ gap: 5 }}>
        <Text>{child.field} · {child.operator}</Text>
        <TextInput accessibilityLabel={`${child.field} value`} value={String(child.value)} onChangeText={value => replace(i, { ...child, value })} style={{ borderWidth: 1, padding: 8 }} />
        {(child.field === "artist" || child.field === "genre") && (child.field === "artist" ? options.artists : options.genres).map(option => <Button key={option.id} title={`Use ${option.name}`} onPress={() => replace(i, { ...child, value: [option.id] })} />)}
      </View> : <GroupEditor group={child} depth={depth + 1} options={options} change={next => replace(i, next)} />}
      <Button title="Remove condition" onPress={() => replace(i, null)} />
    </View>)}
    {depth < 8 && children.length < 99 && <Button title="Add condition" onPress={() => change({ [key]: [...children, { field: "title", operator: "contains", value: "" }] })} />}
    {depth < 7 && children.length < 99 && <Button title="Add subgroup" onPress={() => change({ [key]: [...children, { all: [] }] })} />}
  </View>;
}
export function MixBuilder({ library }: { library: Library }) {
  const [entity, setEntity] = useState<"album" | "artist" | "track">("album");
  const [filter, setFilter] = useState<Group>({ all: [] });
  const [name, setName] = useState("");
  const [id, setId] = useState<string>();
  const [sort, setSort] = useState("title");
  const [direction, setDirection] = useState<"asc" | "desc">("asc");
  const [limit, setLimit] = useState("");
  const [preview, setPreview] = useState<ReturnType<Library["previewQuery"]>>();
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const artists = library.queries.listArtists(0, 100).items, genres = library.queries.listGenres(0, 100).items;
  const query: MusicQuery = useMemo(() => ({ version: 1, entity, filter: filter as MusicQuery["filter"], orderBy: [{ field: sort as "title", direction }], ...(limit ? { limit: Number(limit) } : {}) }), [entity, filter, sort, direction, limit]);
  useEffect(() => { try { setPreview(library.previewQuery(query, { pageSize: 12 })); } catch (error) { setPreview(null); Alert.alert("Invalid query", error instanceof Error ? error.message : "Could not preview query."); } }, [query, library]);
  const refresh = () => setPlaylists(library.listPlaylists());
  useEffect(refresh, [library]);
  const save = () => { try { library.saveSmartPlaylist({ ...(id ? { id } : {}), name, query }); setId(undefined); setName(""); refresh(); } catch (error) { Alert.alert("Could not save mix", error instanceof Error ? error.message : "Invalid mix."); } };
  return <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
    <Text accessibilityRole="header" style={{ fontSize: 24, fontWeight: "700" }}>Mix builder</Text>
    <Text>Entity: {entity}</Text>{(["album", "artist", "track"] as const).map(value => <Button key={value} title={`Select ${value}`} onPress={() => setEntity(value)} />)}
    <GroupEditor group={filter} change={setFilter} depth={0} options={{ artists, genres }} />
    <Text>Sort field</Text><TextInput accessibilityLabel="Sort field" value={sort} onChangeText={setSort} style={{ borderWidth: 1, padding: 8 }} />
    <Button title={`Direction: ${direction}`} onPress={() => setDirection(direction === "asc" ? "desc" : "asc")} />
    <TextInput accessibilityLabel="Optional limit" placeholder="Optional result limit" keyboardType="number-pad" value={limit} onChangeText={setLimit} style={{ borderWidth: 1, padding: 8 }} />
    <TextInput accessibilityLabel="Mix name" placeholder="Mix name" value={name} onChangeText={setName} style={{ borderWidth: 1, padding: 8 }} />
    <Button title={id ? "Save changes" : "Save smart mix"} onPress={save} />
    <Text accessibilityRole="header">Live preview</Text>
    {preview === null ? <Text>No catalogue published yet.</Text> : preview && !preview.ok ? <Text accessibilityRole="alert">{preview.message}</Text> : preview?.ok ? <><Text>{preview.totalMatches} matches before limit</Text>{preview.items.map((item, index) => <Text key={String(item.id ?? index)}>{String(item.title ?? item.name ?? item.id ?? "")}</Text>)}</> : null}
    <Text accessibilityRole="header">Saved mixes & playlists</Text>
    {playlists.map(playlist => <View key={playlist.id} style={{ gap: 6, padding: 10, backgroundColor: "white" }}>
      <Text>{playlist.name}{playlist.kind === "static" ? ` · ${playlist.trackIds.length} tracks` : ""}</Text>
      <Button title="Edit smart mix" onPress={() => { if (playlist.kind === "smart") { setId(playlist.id); setName(playlist.name); setEntity(playlist.query.entity); setFilter((playlist.query.filter as Group) ?? { all: [] }); } }} />
      {playlist.kind === "smart" && <Button title={playlist.pinned ? "Unpin from Home" : "Pin to Home"} onPress={() => { (playlist.pinned ? library.unpinPlaylistFromHome : library.pinPlaylistToHome)(playlist.id); refresh(); }} />}
      {playlist.kind === "static" && <Text>{playlist.trackIds.join(", ")}</Text>}
      <Button title="Delete playlist" onPress={() => { library.deletePlaylist(playlist.id); refresh(); }} />
    </View>)}
    <StaticSection library={library} refresh={refresh} />
  </ScrollView>;
}
function StaticSection({ library, refresh }: { library: Library; refresh: () => void }) {
  const [name, setName] = useState(""); const [ids, setIds] = useState<string[]>([]); const [editing, setEditing] = useState<string>();
  const tracks = library.queries.listTracks(0, 100).items;
  return <View style={{ gap: 8 }}><Text accessibilityRole="header">Static playlists</Text>
    <TextInput accessibilityLabel="Static playlist name" placeholder="Playlist name" value={name} onChangeText={setName} style={{ borderWidth: 1, padding: 8 }} />
    <Button title={editing ? "Save static playlist" : "Create static playlist"} onPress={() => { try { library.saveStaticPlaylist({ ...(editing ? { id: editing } : {}), name, trackIds: ids }); setName(""); setIds([]); setEditing(undefined); refresh(); } catch (error) { Alert.alert("Could not save playlist", String(error)); } }} />
    {library.listPlaylists().filter((playlist): playlist is Extract<Playlist, { kind: "static" }> => playlist.kind === "static").map(playlist => <View key={playlist.id} style={{ gap: 5 }}>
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
