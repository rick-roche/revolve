import { MusicQuerySchema, type MusicQuery } from "../../contracts/query";

export type BuiltinQuery = {
  id: string;
  title: string;
  supported: true;
  query: MusicQuery;
} | {
  id: string;
  title: string;
  supported: false;
  reason: string;
};

export function createBuiltinQueries(localDate: string): BuiltinQuery[] {
  const currentYear = Number(localDate.slice(0, 4));
  const supported = [
    { id: "album-roulette", title: "Album roulette", entity: "album", filter: null, orderBy: [{ field: "random", direction: "asc" }] },
    { id: "random-labels", title: "Random labels", entity: "label", filter: null, orderBy: [{ field: "random", direction: "asc" }] },
    { id: "forgotten-favourites", title: "Forgotten favourites", entity: "album", filter: { all: [{ field: "favourite", operator: "eq", value: true }, { field: "lastPlayedAt", operator: "olderThanDays", value: 90 }] }, orderBy: [{ field: "lastPlayedAt", direction: "asc" }] },
    { id: "fresh-additions", title: "Fresh additions", entity: "album", filter: { field: "addedAt", operator: "withinDays", value: 30 }, orderBy: [{ field: "addedAt", direction: "desc" }] },
    { id: "unexplored", title: "Unexplored", entity: "album", filter: { field: "lastPlayedAt", operator: "isUnknown" }, orderBy: [{ field: "title", direction: "asc" }] },
    { id: "new-releases", title: "New releases", entity: "album", filter: { field: "releaseYear", operator: "equals", value: currentYear }, orderBy: [{ field: "releaseDate", direction: "desc" }] },
    { id: "from-vault", title: "From vault", entity: "album", filter: { field: "releaseYear", operator: "before", value: currentYear - 19 }, orderBy: [{ field: "releaseYear", direction: "asc" }] },
  ] as const;
  return [
    ...supported.map(({ id, title, ...query }) => ({ id, title, supported: true as const, query: MusicQuerySchema.parse({ version: 1, ...query }) })),
    { id: "heavy-rotation", title: "Heavy rotation", supported: false, reason: "Deferred: requires validated 30-day aggregate play-count ordering extension." },
    { id: "deep-cuts", title: "Deep cuts", supported: false, reason: "Deferred: requires validated related-artist predicate extension." },
  ];
}
