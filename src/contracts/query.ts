import { z } from "zod";
import { EntitySchema } from "./common";

const fields = ["genre", "artist", "albumArtist", "title", "albumTitle", "releaseYear", "releaseDate", "editionReleaseDate", "addedAt", "lastPlayedAt", "playCount", "favourite", "durationSeconds"] as const;
const limits: Record<string, readonly string[]> = {
  genre: ["in", "notIn"], artist: ["in", "notIn"], albumArtist: ["in", "notIn"], title: ["equals", "contains", "notEquals"], albumTitle: ["equals", "contains"],
  releaseYear: ["equals", "between", "before", "after", "isUnknown"], releaseDate: ["before", "after", "between", "isUnknown"], editionReleaseDate: ["before", "after", "between", "isUnknown"],
  addedAt: ["withinDays", "olderThanDays", "isUnknown"], lastPlayedAt: ["withinDays", "olderThanDays", "isUnknown"], playCount: ["lt", "gt", "eq", "between"],
  favourite: ["eq"], durationSeconds: ["lt", "gt", "eq", "between", "isUnknown"],
};
const baseValue = z.union([z.string().max(256), z.number().finite(), z.boolean(), z.array(z.string().min(1).max(256)).min(1).max(100), z.tuple([z.number().finite(), z.number().finite()])]);
const recordSchema = z.record(z.string(), z.unknown());
const node = z.union([
  z.object({ all: z.array(z.unknown()).min(1).max(100) }).strict(),
  z.object({ any: z.array(z.unknown()).min(1).max(100) }).strict(),
  z.object({ field: z.enum(fields), operator: z.string(), value: baseValue.optional() }).strict(),
]);
function validateTree(root: unknown, entity: string, ctx: z.RefinementCtx) {
  let count = 0;
  const entityFields: Record<string, string[]> = { album: [...fields], artist: ["genre", "artist", "title", "lastPlayedAt", "playCount", "favourite"], track: [...fields] };
  const visit = (item: unknown, depth: number) => {
    count++;
    if (depth > 8) ctx.addIssue({ code: "custom", message: "Filter nesting exceeds 8" });
    if (count > 100) ctx.addIssue({ code: "custom", message: "Filter has more than 100 nodes" });
    if (!item || typeof item !== "object") return;
    const parsed = recordSchema.safeParse(item);
    if (!parsed.success) return;
    const v = parsed.data;
    if (Array.isArray(v.all) || Array.isArray(v.any)) {
      const children = Array.isArray(v.all) ? v.all : v.any;
      if (Array.isArray(children)) for (const child of children) visit(child, depth + 1);
      return;
    }
    if (!("field" in v) || !("operator" in v) || typeof v.field !== "string" || typeof v.operator !== "string") {
      ctx.addIssue({ code: "custom", message: "Invalid filter node" });
      return;
    }
    const f = v.field, op = v.operator, val = v.value;
    if (op !== "isUnknown" && val === undefined) ctx.addIssue({ code: "custom", message: "Filter value is required" });
    const disallowed: Record<string, string[]> = { albumArtist: ["artist"], albumTitle: ["album", "artist"], releaseYear: ["artist"], releaseDate: ["artist"], editionReleaseDate: ["artist"], addedAt: ["artist"], durationSeconds: ["artist"] };
    if (!entityFields[entity]?.includes(f) || disallowed[f]?.includes(entity)) ctx.addIssue({ code: "custom", message: `Field ${f} is not valid for ${entity}` });
    if (!limits[f]?.includes(op)) ctx.addIssue({ code: "custom", message: `Operator ${op} is not valid for ${f}` });
    if (op === "between") {
      const invalidRange = !Array.isArray(val) || val.length !== 2 ||
        typeof val[0] !== typeof val[1] ||
        ((typeof val[0] === "number" && typeof val[1] === "number") ? val[0] > val[1] :
          typeof val[0] === "string" && typeof val[1] === "string" && val[0] > val[1]);
      if (invalidRange) ctx.addIssue({ code: "custom", message: "Invalid range" });
    }
    if ((op === "withinDays" || op === "olderThanDays") && (typeof val !== "number" || val <= 0)) ctx.addIssue({ code: "custom", message: "Invalid day range" });
    if ((f === "releaseYear" || f === "playCount" || f === "durationSeconds") && typeof val === "number" && val < 0) ctx.addIssue({ code: "custom", message: "Numeric values cannot be negative" });
  };
  if (root !== undefined && root !== null) visit(root, 0);
}
export const MusicQuerySchema = z.object({
  version: z.literal(1), entity: EntitySchema, filter: node.nullable().optional(),
  orderBy: z.array(z.object({ field: z.union([z.enum(fields), z.literal("random")]), direction: z.enum(["asc", "desc"]) }).strict()).optional(),
  limit: z.number().int().positive().max(65000).optional(), cursor: z.string().max(256).optional(),
}).strict().superRefine((q, ctx) => { validateTree(q.filter, q.entity, ctx); });
export type MusicQuery = z.infer<typeof MusicQuerySchema>;
export const QueryResultSchema = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), totalCount: z.number().int().nonnegative(), returnedCount: z.number().int().nonnegative(), catalogueRevision: z.string(), seed: z.string(), nextCursor: z.string().nullable() });
export type QueryResult<T> = { items: T[]; totalCount: number; returnedCount: number; catalogueRevision: string; seed: string; nextCursor: string | null };
