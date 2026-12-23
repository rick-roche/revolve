import { MusicQuerySchema } from "../../contracts/query";

export function createDefaultRails(localDate: string) {
  const definitions = [
    {
      id: "recently-added", title: "Recently added albums",
      query: { version: 1, entity: "album", filter: { field: "addedAt", operator: "isKnown" }, orderBy: [{ field: "addedAt", direction: "desc" }] },
    },
    {
      id: "new", title: "New albums",
      query: { version: 1, entity: "album", filter: { field: "releaseDate", operator: "startedBy", value: localDate }, orderBy: [{ field: "releaseDate", direction: "desc" }] },
    },
    {
      id: "rediscover", title: "Rediscover albums",
      query: {
        version: 1, entity: "album",
        filter: { all: [{ field: "playCount", operator: "gt", value: 0 }, { field: "lastPlayedAt", operator: "olderThanDays", value: 90 }] },
        orderBy: [{ field: "random", direction: "desc" }],
      },
    },
    {
      id: "random-albums", title: "Random albums",
      query: { version: 1, entity: "album", filter: null, orderBy: [{ field: "random", direction: "asc" }] },
    },
    {
      id: "random-artists", title: "Random artists",
      query: { version: 1, entity: "artist", filter: null, orderBy: [{ field: "random", direction: "asc" }] },
    },
    {
      id: "random-labels", title: "Random labels",
      query: { version: 1, entity: "label", filter: null, orderBy: [{ field: "random", direction: "asc" }] },
    },
    {
      id: "favourite-albums", title: "Favourite albums",
      query: { version: 1, entity: "album", filter: { field: "favourite", operator: "eq", value: true }, orderBy: [{ field: "title", direction: "asc" }] },
    },
  ] as const;
  return definitions.map((rail) => ({
    ...rail,
    query: MusicQuerySchema.parse(rail.query),
    limit: 12,
  }));
}

export type HomeRailId = ReturnType<typeof createDefaultRails>[number]["id"];
