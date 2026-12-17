/** Illustrative provider contracts. Adapt only with documented evidence; not implemented. */
export type ID = string;
export type Entity = 'album' | 'artist' | 'track';
export type ErrorCode = 'PERMISSION_DENIED'|'SONOS_UNAVAILABLE'|'ROOM_NOT_FOUND'|'TARGET_CHANGED'|'QUEUE_CONFLICT'|'ITEM_UNAVAILABLE'|'EMPTY_SELECTION'|'CAPABILITY_UNSUPPORTED'|'COMMAND_OUTCOME_UNKNOWN'|'PARTIAL_FAILURE'|'INVALID_QUERY'|'SYNC_INCOMPLETE'|'AUTH_REQUIRED'|'RATE_LIMITED'|'STORAGE_FULL'|'DB_RECOVERY_REQUIRED'|'CANCELLED';
export type Result<T> = {ok:true;value:T}|{ok:false;code:ErrorCode;message:string;retryable:boolean;outcomeUnknown?:boolean};
export type Capability = 'catalogue'|'play'|'replaceQueue'|'append'|'playNext'|'readQueue'|'seek'|'group'|'volume'|'reorder'|'remove'|'repeat'|'shuffle'|'events';
export type Capabilities = Partial<Record<Capability,{supported:boolean;reason?:string}>> & {maxQueueTracks?:number};
export interface CatalogueItem { externalId:ID; kind:Entity|'genre'; title:string; metadata:Record<string,unknown>; playableRef?:string }
export interface CataloguePage { items:CatalogueItem[]; nextCursor:string|null; snapshotToken?:string; total?:number }
export interface PlayableItem { trackId:ID; providerRef:string; disc?:number; position?:number }
export interface MusicLibraryProvider {
  connect():Promise<Result<{householdId:ID;capabilities:Capabilities}>>;
  beginSnapshot():Promise<Result<{token:string}>>;
  listPage(token:string,kind:CatalogueItem['kind'],cursor:string|null,limit:number):Promise<Result<CataloguePage>>;
  validateSnapshot(token:string):Promise<Result<{complete:boolean}>>;
  resolvePlayable(ids:readonly ID[]):Promise<Result<PlayableItem[]>>;
}
export interface Target { id:ID; name:string; coordinatorId:ID; roomIds:ID[]; capabilities:Capabilities }
export interface QueueSnapshot { targetId:ID; revision:string; occurrences:{occurrenceId:ID;trackId?:ID;title:string}[]; currentOccurrenceId?:ID; observedAt:string }
export interface PlaybackState { targetId:ID; status:'playing'|'paused'|'stopped'|'transitioning'|'unavailable'|'reconnecting'|'unknown'; observedAt:string; positionSeconds?:number; durationSeconds?:number; source:'local'|'external'|'tv'|'unknown'; trackId?:ID; title?:string }
export type PlaybackCommand = {commandId:ID;targetId:ID;expectedCoordinatorId:ID} & (
  {type:'replace'|'append'|'playNext';items:PlayableItem[];expectedQueueRevision:string} |
  {type:'play'|'pause'|'next'|'previous'} |
  {type:'seek';seconds:number} |
  {type:'volume';volume:number} |
  {type:'group';roomIds:ID[]} |
  {type:'remove';occurrenceId:ID;expectedQueueRevision:string}
);
export interface PlaybackProvider {
  getTargets():Promise<Result<Target[]>>;
  getState(target:ID):Promise<Result<PlaybackState>>;
  getQueue(target:ID):Promise<Result<QueueSnapshot>>;
  execute(command:PlaybackCommand):Promise<Result<{accepted:boolean}>>;
  observe(signal:AbortSignal):AsyncIterable<{type:'playback'|'queue'|'topology';targetId?:ID;revision?:string}>;
}
export interface Clock { now():Date }
export interface SeededRandom { next():number }
export interface ReleaseDate {value:string;precision:'year'|'month'|'day';source:'sonos'|'musicbrainz'|'manual'}
