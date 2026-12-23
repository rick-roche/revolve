import { z } from "zod";

export const IDSchema = z.string().min(1);
export type ID = z.infer<typeof IDSchema>;
export const EntitySchema = z.enum(["album", "artist", "track", "label"]);
export type Entity = z.infer<typeof EntitySchema>;
export const ErrorCodeSchema = z.enum(["PERMISSION_DENIED", "SONOS_UNAVAILABLE", "ROOM_NOT_FOUND", "TARGET_CHANGED", "QUEUE_CONFLICT", "ITEM_UNAVAILABLE", "EMPTY_SELECTION", "CAPABILITY_UNSUPPORTED", "COMMAND_OUTCOME_UNKNOWN", "PARTIAL_FAILURE", "INVALID_QUERY", "SYNC_INCOMPLETE", "AUTH_REQUIRED", "RATE_LIMITED", "STORAGE_FULL", "DB_RECOVERY_REQUIRED", "CANCELLED"]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;
export const ResultSchema = <T extends z.ZodType>(value: T) => z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), value }),
  z.object({ ok: z.literal(false), code: ErrorCodeSchema, message: z.string(), retryable: z.boolean(), outcomeUnknown: z.boolean().optional() }),
]);
export type Result<T> = { ok: true; value: T } | { ok: false; code: ErrorCode; message: string; retryable: boolean; outcomeUnknown?: boolean };
export interface Clock { now(): Date }
export interface SeededRandom { next(): number }
export const ReleaseDateSchema = z.discriminatedUnion("precision", [
  z.object({ value: z.string().regex(/^\d{4}$/), precision: z.literal("year"), source: z.enum(["sonos", "musicbrainz", "manual"]) }),
  z.object({ value: z.string().regex(/^\d{4}-\d{2}$/), precision: z.literal("month"), source: z.enum(["sonos", "musicbrainz", "manual"]) }),
  z.object({ value: z.string().date(), precision: z.literal("exact"), source: z.enum(["sonos", "musicbrainz", "manual"]) }),
  z.object({ precision: z.literal("unknown"), source: z.enum(["sonos", "musicbrainz", "manual"]) }),
]);
export type ReleaseDate = z.infer<typeof ReleaseDateSchema>;
export const CapabilityStatusSchema = z.enum(["supported", "unsupported", "degraded", "unknown"]);
export type CapabilityStatus = z.infer<typeof CapabilityStatusSchema>;
