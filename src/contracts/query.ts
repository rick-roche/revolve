import { z } from "zod";
import { EntitySchema } from "./common";

const fields = ["genre", "artist", "albumArtist", "title", "albumTitle", "releaseYear", "releaseDate", "editionReleaseDate", "addedAt", "lastPlayedAt", "playCount", "favourite", "durationSeconds"] as const;
const limits: Record<string, readonly string[]> = {
  genre: ["in", "notIn"], artist: ["in", "notIn"], albumArtist: ["in", "notIn"], title: ["equals", "contains", "notEquals"], albumTitle: ["equals", "contains"],
  releaseYear: ["equals", "between", "before", "after", "isUnknown"], releaseDate: ["before", "after", "between", "startedBy", "isUnknown"], editionReleaseDate: ["before", "after", "between", "isUnknown"],
  addedAt: ["withinDays", "olderThanDays", "isKnown", "isUnknown"], lastPlayedAt: ["withinDays", "olderThanDays", "isUnknown"], playCount: ["lt", "gt", "eq", "between"],
  favourite: ["eq"], durationSeconds: ["lt", "gt", "eq", "between", "isUnknown"],
};
const baseValue = z.union([z.string().max(256), z.number().finite(), z.boolean(), z.array(z.string().min(1).max(256)).min(1).max(100), z.tuple([z.number().finite(), z.number().finite()])]);
const leaf = z.object({ field: z.enum(fields), operator: z.string(), value: baseValue.optional() }).strict();
const children = z.array(z.unknown()).min(1).max(100);
const node = z.union([z.object({ all: children }).strict(), z.object({ any: children }).strict(), leaf]);
type Predicate = z.infer<typeof leaf>;
type Filter = Predicate | { all: Filter[] } | { any: Filter[] };
type Entity = z.infer<typeof EntitySchema>;

const artistFields = new Set(["genre", "artist", "title", "lastPlayedAt", "playCount", "favourite"]);
const labelFields = new Set(["title"]);
const numericFields = new Set(["releaseYear", "playCount", "durationSeconds"]);
const relationshipFields = new Set(["genre", "artist", "albumArtist"]);
const dateOperand = z.iso.date();

function supportsField(entity: Entity, field: Predicate["field"]): boolean {
  if (entity === "artist") return artistFields.has(field);
  if (entity === "label") return labelFields.has(field);
  return entity !== "album" || field !== "albumTitle";
}

function validOperand({ field, operator, value }: Predicate): boolean {
  if (operator === "isUnknown" || operator === "isKnown") return value === undefined;
  if (operator === "withinDays" || operator === "olderThanDays") {
    // Day ranges cannot exceed the full four-digit ISO calendar.
    return typeof value === "number" && value > 0 && value <= 3_652_425;
  }
  if (operator === "in" || operator === "notIn") {
    return Array.isArray(value) && value.every(id => typeof id === "string");
  }
  if (operator === "between") {
    if (!Array.isArray(value) || value.length !== 2) return false;
    const [first, last] = value;
    return numericFields.has(field)
      ? typeof first === "number" && typeof last === "number" && first >= 0 && first <= last
      : typeof first === "string" && typeof last === "string" && first <= last &&
        dateOperand.safeParse(first).success && dateOperand.safeParse(last).success;
  }
  if (numericFields.has(field)) return typeof value === "number" && value >= 0;
  if (field === "favourite") return typeof value === "boolean";
  if (field === "releaseDate" || field === "editionReleaseDate") return dateOperand.safeParse(value).success;
  return typeof value === "string";
}

function parseFilter(root: unknown, entity: Entity, ctx: z.RefinementCtx): Filter | null | undefined {
  let count = 0;
  const invalid = (message: string) => {
    ctx.addIssue({ code: "custom", path: ["filter"], message });
    return undefined;
  };
  const visit = (item: unknown, depth: number): Filter | undefined => {
    if (depth > 8) return invalid("Filter nesting exceeds 8");
    if (++count > 100) return invalid("Filter has more than 100 nodes");
    const parsed = node.safeParse(item);
    if (!parsed.success) return invalid("Invalid filter node");

    const filter = parsed.data;
    if ("field" in filter) {
      const { field, operator } = filter;
      if (!supportsField(entity, field)) {
        return invalid(`Field ${field} is not valid for ${entity}`);
      }
      if (!limits[field]?.includes(operator)) return invalid(`Operator ${operator} is not valid for ${field}`);
      return validOperand(filter) ? filter : invalid(`Invalid value for ${field} ${operator}`);
    }

    const items: Filter[] = [];
    for (const child of "all" in filter ? filter.all : filter.any) {
      const item = visit(child, depth + 1);
      if (!item) return undefined;
      items.push(item);
    }
    return "all" in filter ? { all: items } : { any: items };
  };
  return root == null ? root : visit(root, 0);
}
export const MusicQuerySchema = z.object({
  version: z.literal(1), entity: EntitySchema, filter: z.unknown().optional(),
  orderBy: z.array(z.object({ field: z.union([z.enum(fields), z.literal("random")]), direction: z.enum(["asc", "desc"]) }).strict()).optional(),
  limit: z.number().int().positive().max(65000).optional(), cursor: z.string().max(256).optional(),
}).strict().transform((query, ctx) => {
  const { filter, ...rest } = query;
  for (const [index, { field }] of (query.orderBy ?? []).entries()) {
    if (field !== "random" && (relationshipFields.has(field) || !supportsField(query.entity, field))) {
      ctx.addIssue({ code: "custom", path: ["orderBy", index, "field"], message: `Sorting by ${field} is not valid for ${query.entity}` });
    }
  }
  return { ...rest, ...(filter === undefined ? {} : { filter: parseFilter(filter, query.entity, ctx) }) };
});
export type MusicQuery = z.infer<typeof MusicQuerySchema>;
export const QueryResultSchema = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), totalCount: z.number().int().nonnegative(), returnedCount: z.number().int().nonnegative(), catalogueRevision: z.string(), seed: z.string(), nextCursor: z.string().nullable() });
export type QueryResult<T> = { items: T[]; totalCount: number; returnedCount: number; catalogueRevision: string; seed: string; nextCursor: string | null };
