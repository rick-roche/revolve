import type { ID, Result, Entity, ReleaseDate } from "./common";
import type { MusicQuery, QueryResult } from "./query";
import type { PlaybackCommand, PlaybackEvent, PlaybackState, QueueSnapshot, Target } from "./providers";

export interface CatalogueRepository { getSnapshot(): Promise<unknown>; putPage(revision: string, items: readonly unknown[]): Promise<void>; publish(revision: string): Promise<void> }
export interface DurableIdentityRepository { getOrCreateInstallationId(): Promise<ID> }
export interface FavouritesRepository { isFavourite(id: ID): Promise<boolean>; setFavourite(id: ID, value: boolean): Promise<void> }
export interface ListeningHistoryRepository { append(observation: unknown): Promise<void>; query(query: MusicQuery): Promise<QueryResult<unknown>> }
export interface PlaylistRepository { get(id: ID): Promise<unknown>; save(value: unknown): Promise<ID>; remove(id: ID): Promise<void> }
export interface MixRepository { save(value: unknown): Promise<ID>; get(id: ID): Promise<unknown> }
export interface HomeSectionsRepository { list(): Promise<unknown[]>; save(sections: readonly unknown[]): Promise<void> }
export interface BackupRestoreRepository { export(): Promise<unknown>; restore(backup: unknown): Promise<void> }
export interface HistoryImportProvider { fetchPage(checkpoint?: string): Promise<Result<{ observations: unknown[]; checkpoint: string | null; complete: boolean }>> }
export interface MetadataEnrichmentProvider { lookup(id: ID): Promise<Result<{ candidates: ReleaseDate[] }>> }
export interface SecureCredentialStore { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void>; remove(key: string): Promise<void> }
export interface ArtworkCache { get(key: string): Promise<string | null>; put(key: string, value: string): Promise<void>; remove(key: string): Promise<void> }
export interface PlaybackRepository { getState(target: ID): Promise<PlaybackState>; getQueue(target: ID): Promise<QueueSnapshot>; execute(command: PlaybackCommand): Promise<void>; observe(): AsyncIterable<PlaybackEvent>; listTargets(): Promise<Target[]> }
export type CatalogueEntity = Entity;
