import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { openMobileLibrary } from "../application/mobile-library";

type Library = ReturnType<typeof openMobileLibrary>;
const pageSize = 50;

export function PlaylistBrowser({ library }: { library: Library }) {
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  let items: ReturnType<Library["listPlaylists"]> = [];
  let count: number | undefined;
  let error = false;
  try {
    count = library.countPlaylists();
    items = library.listPlaylists(offset, pageSize);
  } catch {
    error = true;
  }
  return <View style={{ gap: 8 }}>
    <Text accessibilityRole="header">{count === undefined ? "Playlists" : `Playlists (${count})`}</Text>
    {error ? <>
      <Text accessibilityRole="alert">Couldn’t load local playlists.</Text>
      <Pressable accessibilityRole="button" onPress={() => setRevision(value => value + 1)}><Text>Retry</Text></Pressable>
    </> : count === 0 ? <Text>No local playlists yet.</Text> : <>
      {items.map(item => <View key={item.id} style={{ padding: 14, marginVertical: 4, backgroundColor: "white", borderRadius: 10 }}>
        <Text>{item.name}</Text>
        <Text>{item.kind === "static" ? `Static playlist · ${item.trackIds.length} saved tracks` : "Smart playlist · saved query"}</Text>
      </View>)}
      {offset > 0 && <Pressable accessibilityRole="button" onPress={() => { setOffset(Math.max(0, offset - pageSize)); setRevision(revision + 1); }}><Text>Previous playlists</Text></Pressable>}
      {count !== undefined && offset + items.length < count && <Pressable accessibilityRole="button" onPress={() => { setOffset(offset + pageSize); setRevision(revision + 1); }}><Text>More playlists</Text></Pressable>}
    </>}
    <Text style={{ display: "none" }}>{revision}</Text>
  </View>;
}
