import { z } from "zod";
import { IDSchema, ResultSchema, CapabilityStatusSchema } from "./common";
export const CapabilitiesSchema = z.record(z.string(), z.object({ status: CapabilityStatusSchema, reason: z.string().optional() }));
export const PlayableItemSchema = z.object({ trackId: IDSchema, providerRef: z.string().min(1), title: z.string().optional(), artist: z.string().optional(), album: z.string().optional(), disc: z.number().int().positive().optional(), position: z.number().int().positive().optional() });
export const AvailabilitySchema = z.discriminatedUnion("available", [
  z.object({ available: z.literal(true), item: PlayableItemSchema }),
  z.object({ available: z.literal(false), trackId: IDSchema, reason: z.string() }),
]);
export type Availability = z.infer<typeof AvailabilitySchema>;
export const PlaybackStateSchema = z.object({ targetId: IDSchema, status: z.enum(["playing", "paused", "stopped", "transitioning", "unavailable", "reconnecting", "unknown"]), observedAt: z.string().datetime(), positionSeconds: z.number().nonnegative().optional(), durationSeconds: z.number().nonnegative().optional(), volume: z.number().min(0).max(100).optional(), source: z.enum(["local", "external", "tv", "unknown"]), trackId: IDSchema.optional(), title: z.string().optional(), artist: z.string().optional(), album: z.string().optional(), artworkUri: z.string().optional(), repeat: z.enum(["off", "one", "all"]).optional(), shuffle: z.boolean().optional() });
export const PlaybackCommandSchema = z.union([
  ...(["play", "pause", "stop", "next", "previous"] as const).map(type => z.object({ type: z.literal(type), commandId: IDSchema, targetId: IDSchema, expectedCoordinatorId: IDSchema, expectedRoomIds: z.array(IDSchema).optional(), expectedQueueRevision: z.string().optional(), expectedOccurrenceId: IDSchema.optional(), expectedPlayback: PlaybackStateSchema.pick({ status: true, source: true, trackId: true }).optional() })),
  z.object({ type: z.literal("seek"), commandId: IDSchema, targetId: IDSchema, expectedCoordinatorId: IDSchema, seconds: z.number().finite().nonnegative(), expectedRoomIds: z.array(IDSchema).optional(), expectedQueueRevision: z.string().optional(), expectedOccurrenceId: IDSchema.optional(), expectedPlayback: PlaybackStateSchema.pick({ status: true, source: true, trackId: true }).optional(), expectedPositionSeconds: z.number().nonnegative().optional() }),
  z.object({
    type: z.literal("replaceQueueAndPlay"), commandId: IDSchema, targetId: IDSchema, expectedCoordinatorId: IDSchema,
    items: z.array(PlayableItemSchema).min(1), expectedQueueRevision: z.string().min(1),
    expectedRoomIds: z.array(IDSchema).min(1).optional(),
    expectedPlayback: PlaybackStateSchema.pick({ status: true, source: true, trackId: true }).optional(),
  }),
  ...(["appendQueue", "playNext"] as const).map(type => z.object({ type: z.literal(type), commandId: IDSchema, targetId: IDSchema, expectedCoordinatorId: IDSchema, items: z.array(PlayableItemSchema).min(1), expectedQueueRevision: z.string().min(1) })),
  z.object({ type: z.literal("reorderQueueItem"), commandId: IDSchema, targetId: IDSchema, expectedCoordinatorId: IDSchema, occurrenceId: IDSchema, expectedQueueRevision: z.string().min(1), toIndex: z.number().int().nonnegative() }),
  z.object({ type: z.literal("removeQueueItem"), commandId: IDSchema, targetId: IDSchema, expectedCoordinatorId: IDSchema, occurrenceId: IDSchema, expectedQueueRevision: z.string().min(1) }),
  z.object({ type: z.literal("clearQueue"), commandId: IDSchema, targetId: IDSchema, expectedCoordinatorId: IDSchema, expectedQueueRevision: z.string().min(1) }),
  z.object({ type: z.literal("setVolume"), commandId: IDSchema, targetId: IDSchema, expectedCoordinatorId: IDSchema, volume: z.number().min(0).max(100), expectedRoomIds: z.array(IDSchema).optional(), expectedQueueRevision: z.string().optional(), expectedOccurrenceId: IDSchema.optional(), expectedPlayback: PlaybackStateSchema.pick({ status: true, source: true, trackId: true }).optional(), expectedVolume: z.number().min(0).max(100).optional() }),
  z.object({ type: z.literal("setMute"), commandId: IDSchema, targetId: IDSchema, expectedCoordinatorId: IDSchema, muted: z.boolean() }),
  z.object({ type: z.literal("setRepeat"), commandId: IDSchema, targetId: IDSchema, expectedCoordinatorId: IDSchema, mode: z.enum(["off", "one", "all"]) }),
  z.object({ type: z.literal("setShuffle"), commandId: IDSchema, targetId: IDSchema, expectedCoordinatorId: IDSchema, enabled: z.boolean() }),
  z.object({ type: z.literal("setGroup"), commandId: IDSchema, targetId: IDSchema, expectedCoordinatorId: IDSchema, roomIds: z.array(IDSchema) }),
]);
export type PlaybackCommand = z.infer<typeof PlaybackCommandSchema>;
export const QueueItemSchema = z.object({ occurrenceId: IDSchema, trackId: IDSchema.optional(), title: z.string(), artist: z.string().optional(), album: z.string().optional(), artworkUri: z.string().optional() });
export const QueueSnapshotSchema = z.object({ targetId: IDSchema, revision: z.string(), items: z.array(QueueItemSchema), currentOccurrenceId: IDSchema.optional(), observedAt: z.string().datetime() });
export const TargetSchema = z.object({ id: IDSchema, name: z.string(), coordinatorId: IDSchema, roomIds: z.array(IDSchema), capabilities: CapabilitiesSchema });
export const PlaybackEventSchema = z.object({ type: z.enum(["playback", "queue", "topology"]), targetId: IDSchema.optional(), revision: z.string().optional() });
export type QueueSnapshot = z.infer<typeof QueueSnapshotSchema>;
export type QueueItem = z.infer<typeof QueueItemSchema>;
export type PlaybackState = z.infer<typeof PlaybackStateSchema>;
export type Target = z.infer<typeof TargetSchema>;
export type PlaybackEvent = z.infer<typeof PlaybackEventSchema>;
export interface MusicLibraryProvider {
 getCapabilities(): Promise<import("./common").Result<z.infer<typeof CapabilitiesSchema>>>;
 connect(): Promise<import("./common").Result<{ householdId: string }>>;
 getSnapshot(): Promise<import("./common").Result<{ token: string }>>;
 fetchPage(token: string, cursor: string | null, limit: number): Promise<import("./common").Result<{ items: unknown[]; nextCursor: string | null; total?: number }>>;
 validateCatalogue(token: string): Promise<import("./common").Result<{ complete: boolean }>>;
 resolvePlayable(ids: readonly string[]): Promise<import("./common").Result<Availability[]>>;
}
export interface PlaybackProvider {
 getCapabilities(targetId: string): Promise<import("./common").Result<z.infer<typeof CapabilitiesSchema>>>;
 reconnect(): Promise<import("./common").Result<void>>;
 listTargets(): Promise<import("./common").Result<Target[]>>;
 getState(target: string): Promise<import("./common").Result<PlaybackState>>;
 getQueue(target: string): Promise<import("./common").Result<QueueSnapshot>>;
 execute(command: PlaybackCommand): Promise<import("./common").Result<{ accepted: boolean }>>;
 observe(signal: AbortSignal): AsyncIterable<PlaybackEvent>;
}
export const ProviderResultSchema = <T extends z.ZodType>(value: T) => ResultSchema(value);
