import { MusicQuerySchema, type MusicQuery } from "../../contracts/query";
const definitions: { id: string; title: string; query: MusicQuery }[] = [
  { id: "recently-added", title: "Recently added", query: { version: 1, entity: "album", filter: { field: "addedAt", operator: "olderThanDays", value: 1 }, orderBy: [{ field: "addedAt", direction: "desc" }] } },
  { id: "new", title: "New", query: { version: 1, entity: "album", filter: null, orderBy: [{ field: "releaseDate", direction: "desc" }] } },
  { id: "rediscover", title: "Rediscover", query: { version: 1, entity: "album", filter: { all: [{ field: "playCount", operator: "gt", value: 0 }, { field: "lastPlayedAt", operator: "olderThanDays", value: 90 }] }, orderBy: [{ field: "random", direction: "desc" }] } },
  { id: "random-albums", title: "Random albums", query: { version: 1, entity: "album", filter: null, orderBy: [{ field: "random", direction: "asc" }] } },
  { id: "random-artists", title: "Random artists", query: { version: 1, entity: "artist", filter: null, orderBy: [{ field: "random", direction: "asc" }] } },
  { id: "favourite-albums", title: "Favourite albums", query: { version: 1, entity: "album", filter: { field: "favourite", operator: "eq", value: true }, orderBy: [{ field: "title", direction: "asc" }] } },
];
export const DEFAULT_RAILS = definitions.map((rail) => {
  const validated = MusicQuerySchema.safeParse({ ...rail.query, limit: 12 });
  if (!validated.success) throw new Error(`Invalid default rail ${rail.id}: ${validated.error.message}`);
  return { ...rail, query: validated.data, limit: 12 };
});
