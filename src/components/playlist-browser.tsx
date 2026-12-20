import { useState } from "react";
import { Pressable, Text, useColorScheme, View } from "react-native";
import type { openMobileLibrary } from "../application/mobile-library";
import { theme } from "./theme";

type Library = ReturnType<typeof openMobileLibrary>;
const pageSize = 50;

export function PlaylistBrowser({ library }: { library: Library }) {
  const palette = theme[useColorScheme() === "dark" ? "dark" : "light"];
  const card = { padding: 14, marginVertical: 4, backgroundColor: palette.surface, borderRadius: 10, borderColor: palette.border, borderWidth: 1 };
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
    <Text accessibilityRole="header" style={{ color: palette.textPrimary }}>{count === undefined ? "Playlists" : `Playlists (${count})`}</Text>
    {error ? <>
      <Text accessibilityRole="alert">Couldn’t load local playlists.</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Retry playlists" onPress={() => setRevision(value => value + 1)} style={card}><Text style={{ color: palette.textPrimary }}>Retry</Text></Pressable>
    </> : count === 0 ? <Text style={{ color: palette.textPrimary }}>No local playlists yet.</Text> : <>
      {items.map(item => <View key={item.id} style={card}>
        <Text style={{ color: palette.textPrimary }}>{item.name}</Text>
        <Text style={{ color: palette.textSecondary }}>{item.kind === "static" ? `Static playlist · ${item.trackIds.length} saved tracks` : "Smart playlist · saved query"}</Text>
      </View>)}
      {offset > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Previous playlists" onPress={() => { setOffset(Math.max(0, offset - pageSize)); setRevision(revision + 1); }} style={card}><Text style={{ color: palette.textPrimary }}>Previous playlists</Text></Pressable>}
      {count !== undefined && offset + items.length < count && <Pressable accessibilityRole="button" accessibilityLabel="More playlists" onPress={() => { setOffset(offset + pageSize); setRevision(revision + 1); }} style={card}><Text style={{ color: palette.textPrimary }}>More playlists</Text></Pressable>}
    </>}
    <Text style={{ display: "none" }}>{revision}</Text>
  </View>;
}
