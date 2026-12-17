# Internal contracts and provider boundaries

There is no public HTTP API or WebSocket server. Use in-process typed application commands, repository interfaces and observable state. TypeScript examples in `../contracts/ports.ts` are illustrative starting contracts, not executable app code. Derive runtime validation from Zod or equivalent; version persisted definitions and migrations. Validate native module responses too.

## Ports
- `MusicLibraryProvider`: connect authorised household, capability snapshot, begin catalogue snapshot, list bounded pages, validate snapshot token/completeness, resolve playable references. Provider IDs opaque and household-scoped. No raw URLs in UI.
- `PlaybackProvider`: read topology/current state/queue, execute typed commands, observe events when supported, explicit reconnect. Queue identity per occurrence and revision/fingerprint; capability per target/source.
- `HistoryProvider`: page history with opaque checkpoint, observations and completion, no mandatory outbound scrobble.
- `MetadataProvider`: lookup original/edition date candidates with evidence/provenance and confidence; no writes.
- `Clock`, `SeededRandom`, `CatalogueRepository`, `PersonalRepository`, `SecureCredentialStore`, `ArtworkCache`: injected where appropriate. No direct SQL in UI.

## Application use cases
`getHome`, `listCatalogue`, `getAlbum`, `getArtist`, `getGenre`, `search`, `previewQuery`, `savePlaylist`, `saveHomeSections`, `toggleFavourite`, `buildPlaybackPlan`, `executePlaybackCommand`, `selectTarget`, `getPlaybackSnapshot`, `syncCatalogue`, `importHistory`, `enrichMetadata`, `exportPersonalData`, `restorePersonalData`, `rebuildCache`. Commands accept explicit IDs, validated query and optional expected revision; results return discriminated success/error; jobs expose progress/cancel. No raw provider tokens in view state.

## Event model
In-process events `catalogue.published`, `sync.progress`, `sync.completed`, `playback.updated`, `queue.updated`, `rooms.updated`, `session.updated`, `integration.updated`, `personalisation.updated`. Include version, revision, timestamp and scope. Missed events on resume → authoritative snapshots, not event replay. Device-local cache and view models update; no cross-device sync.

## Errors
`PERMISSION_DENIED`, `SONOS_UNAVAILABLE`, `ROOM_NOT_FOUND`, `TARGET_CHANGED`, `QUEUE_CONFLICT`, `ITEM_UNAVAILABLE`, `EMPTY_SELECTION`, `CAPABILITY_UNSUPPORTED`, `COMMAND_OUTCOME_UNKNOWN`, `PARTIAL_FAILURE`, `INVALID_QUERY`, `SYNC_INCOMPLETE`, `AUTH_REQUIRED`, `RATE_LIMITED`, `STORAGE_FULL`, `DB_RECOVERY_REQUIRED`, `CANCELLED`. Error includes safe user message, retryability, optional sanitized diagnostic ID and whether mutation outcome unknown. Unknown provider errors normalized without exposing tokens/URLs. No silent no-op on unsupported actions; UI capability gating with reason.

## Contract test suite
Fake and real adapters (where authorised) share catalogue pagination, token consistency, capability, confirmed playback state, group resolution and error semantics. Simulator must not claim capability real adapter lacks. Real provider can return unsupported, but required capabilities block release. Test schema validity with golden queries and invalid corpus; contract fixture never contains private endpoints or real credentials.
