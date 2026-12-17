# Product requirements

## Vision
Revolve answers “What should I listen to today?” for collectors whose local files already appear in Sonos. Symfonium functionality, Plexamp personality, Plastic visual restraint; original visual identity, not copied assets. Album-first, artwork-led, music first and rooms secondary. No feed of promoted music or AI recommendations. Primary persona: Rick, iPhone user, curated NAS collection and existing Sonos setup, long Last.fm history. Android users with a local Sonos library are secondary; streaming-only households are out of scope.

## Scope and requirement IDs
| ID | Requirement |
|---|---|
| P01 | Native standalone app; no required server, signup, audio engine or filesystem access; iPhone first, Android supported after validation. |
| P02 | Connect to existing Sonos, import its local library, show cached collection even disconnected. |
| P03 | Six default home sections in order: Recently added albums, New albums, Rediscover albums, Random albums, Random artists, Favourite albums. |
| P04 | Home sections configurable, reorderable, hideable, removable, add saved query, preview and View all; seeded randomness, refresh. |
| P05 | Browse albums, artists, genres, tracks; grid/list, filters, sorts, remembered positions; instant search. |
| P06 | Album/artist/genre detail with contextual actions, favourites for album/track/artist, preserve album sequence. |
| P07 | One typed query engine for home, library, saved queries, mixes; nested conditions, preview, counts, sorts, limits. |
| P08 | Static playlists (ordered tracks), smart playlists (dynamic queries), unsaved mixes, pin to home. |
| P09 | Play now, play next, append, track/album/balanced/rediscovery shuffle, Surprise me; bounded queues. |
| P10 | Now Playing, persistent mini-player, queue, room selection and grouping, volume, repeat/seek if supported. |
| P11 | Sonos authoritative; reflect external changes, no automatic room switching or queue repair. Playback continues when app closes. |
| P12 | Last.fm read-only history import and incremental foreground sync; observed playback optional and deduplicated. |
| P13 | Optional release metadata enrichment with MusicBrainz; original release date separate from added and edition dates; unknowns honest. |
| P14 | Stable identities, atomic cache sync, durable favourites/history/playlists/date added; no loss on rebuild or interrupted sync. |
| P15 | Export and restore personal data, safe upgrades, local security and no mandatory telemetry. |
| P16 | Accessible, responsive native design; dark/light/system; phone/tablet adaptive; graceful degraded states. |
| P17 | Settings show integration health, last sync, counts, date coverage, diagnostics, retry and cache rebuild. |

## Journeys
**First listen:** install signed build → open cached/demo or connect Sonos with local permission → choose explicit room → catalogue import with progress → tap album art → Play album → Now Playing. Close app; speakers continue. No requirement to connect Last.fm first.

**Rediscover:** open home → Rediscover shows albums with matched prior plays older than threshold → tap album → why suggested (last played + favourite/affinity where known) → play. If no history, show Connect Last.fm or switch to random; never mislabel unobserved music.

**Make a Friday mix:** library Genres → Electronic → filter and choose shuffle albums or save query → name Friday Night → pin to home → refresh random selection → play all query results subject to queue cap, not only 12 visible cards.

**New music:** add files as normal outside Revolve → Sonos updates its index → next foreground sync detects new albums → Recently Added shows inferred addition date. New Albums ranks by original release, not acquisition. Initial unknown dates not fabricated.

**Shared room:** select Kitchen to view its active session; no playback transfer. Explicit play may replace that room's queue after warning when external/ambiguous session. External Sonos app changes reflected; nonlocal streaming/TV state may be displayed if exposed, never imported into library.

## Scope boundaries
MVP includes P01–P17 subject to validated capability matrix and sequenced delivery. Optional services must not block core browsing or playback. Explicitly excluded: streaming catalogues, native phone playback, downloads/transcoding, direct NAS scanning, tag editing, remote control away from home, desktop/web version, cloud accounts, cross-device syncing, AI, Sonos administration, podcasts, social features, Music Assistant and hosting. Post-MVP candidates: immersive album display, portable import of historical addition dates from Swinsian, collection insights, optional outbound scrobbling after credential review, richer artist art, Discogs/Now Spinning, background replenishment only if legitimately supported. No promise of endless playback while app suspended.

## Success
Owner chooses music via Revolve instead of Sonos app; all six sections useful with truthful metadata; a complete album can be started in a chosen room in a few taps; app closure never interrupts queued audio. Quantitative performance budgets in quality spec are targets, not measured results.
