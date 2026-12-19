# Architecture — A+ Native

One app, one on-device SQLite database, no required runtime service. Phone uses permitted local network integration to Sonos; Sonos reads existing NAS directly. Optional HTTPS requests to Last.fm/MusicBrainz from the device, subject to their terms and auth requirements. No music bytes pass through Revolve. No private network route or remote controller. All personalisation device-local; separate devices do not share favourites/queries automatically.

```mermaid
flowchart TD
 UI[Native React UI / Expo Router] --> APP[Application use cases and state]
 APP --> D[Pure domain: queries, ranking, queue planning, identity]
 APP --> DB[SQLite catalogue + personal data]
 APP --> P[Provider ports]
 P --> S[Approved Sonos integration / native module if necessary]
 S --> SONOS[Sonos: library and audio]
 SONOS --> NAS[Existing music share]
 P --> L[Optional Last.fm]
 P --> M[Optional MusicBrainz]
 P --> F[Simulator for development]
```

## Stack (validate stable compatibility in M1)
React Native + Expo development builds; TypeScript strict; Expo Router; token-based StyleSheet initially (NativeWind only with justification); Expo SQLite with FTS5, Expo Image plus bounded disk cache, Expo SecureStore, Zod, TanStack Query if useful for local async state, Reanimated only when justified, pnpm. Vitest for pure TS (or compatible runner), React Native Testing Library with Expo-compatible Jest preset for RN components, Maestro physical/simulator E2E, fast-check, GitHub Actions, Renovate. No Node-only package assumptions in RN (net/dgram/fs/crypto may require native platform implementation). Select versions using official Expo compatibility matrix, lockfile and reproducible native build; no unverified version claims.

## Structure
```
app/                     # routes only, tabs and stacks
src/components/           # accessible reusable primitives
src/features/             # home/library/search/mixes/playback/settings
src/application/          # use cases, lifecycle, command coordination
src/domain/               # pure TS types and algorithms
src/contracts/            # validation and provider ports
src/database/             # SQLite migrations, repositories, FTS
src/providers/sonos/      # real adapter only after M0
src/providers/lastfm/
src/providers/musicbrainz/
src/providers/simulator/
src/theme/
modules/local-network/    # only if permitted route requires native code
 tests/{unit,db,contracts,component,e2e,hardware}/
 docs/                    # spec + ADRs + evidence
```
Domain imports no platform/storage/UI. Application uses interfaces and injected clock/RNG, repositories. Infrastructure implements ports; composition root selects provider and never defaults to simulator in production. User-supplied integration credentials use the `SecureCredentialStore` port backed by Expo SecureStore, never SQLite or ordinary preferences. Installing or changing this native module requires a rebuilt native development/standalone binary; Expo Go is not sufficient. UI calls use use cases and subscribes to app state; no transport calls. No REST/WebSocket server; in-process typed events and snapshots replace earlier server API. Avoid speculative abstractions; provider interface exists for testing and isolation, not a universal music platform.

## Lifecycle
On cold launch load database and cached home; connection discovery and sync asynchronous. Foreground/resume: permission and connection status, refresh authoritative state, check catalogue if due, then bounded Last.fm and enrichment jobs. Active foreground observe events or adaptive polling as supported; cancel on suspension, invalidate volatile state, persist sync checkpoints. Background opportunistic only, no schedule guarantee; do not use silent audio/foreground service to remain alive. Force quit: no new observation, no queue replenishment; Sonos plays already queued tracks. Reopen reconciles before further commands. If no Sonos, browsing/search/personalisation still works; no queued offline control commands. Android and iOS lifecycle differences hidden behind platform abstraction. Device change requires portable backup restore, not automatic sync.
