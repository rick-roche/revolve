# Architectural decision records

| ADR | Status | Decision |
|---|---|---|
| 001 | Accepted | A+ Native supersedes PWA/server hosting |
| 002 | Accepted | Sonos catalogue + playback, no filesystem scanning or streaming |
| 003 | Accepted | Shared query engine and device-local personalisation |
| 004 | Proposed | React Native/Expo stack and native lifecycle constraints |
| 005 | Accepted direction / gate pending | Permissible Sonos adapter, M0 before implementation |
| 006 | Proposed | Durable identities, optional enrichment and portable backup |

## 001 — Native, no runtime server
Context: PWA backend required home LAN connectivity, hosting and private routing; native phone already on LAN. Decision: iPhone-first cross-platform app, one local SQLite store. Reject PWA, Fastify, Docker, Coolify/Cloudflare production runtime. Consequences: signing and lifecycle restrictions, no continuous jobs or shared preferences. Revisit only with owner approval.

## 002 — Sonos authoritative
Context: owner already indexes NAS via Sonos. Decision: read catalogue via permissible provider, use Sonos queue and playback; no audio, music mounts, Music Assistant or streaming. Consequence: nominal library limit and metadata limitations, dependency on Sonos interfaces. If gate fails, stop rather than add alternative architecture silently.

## 003 — Shared queries
Context: six discovery rails, custom filters, smart playlists and shuffle. Decision: typed versioned query, separate presentation and playback plan, pure deterministic logic. Consequence: consistent semantics, explicit missing data and testable seeds.

## 004 — Expo development builds
Context: TypeScript familiarity and iOS/Android ambition. Proposed: React Native/Expo, native module only if required, Expo SQLite/FTS, OS secure credentials, no background hacks. Alternatives SwiftUI (iOS only), Flutter (new language). Consequence: validate native build, networking and SDK versions; iOS first, Android test before claim.

## 005 — Integration gate
Context: vendor terms and LAN API availability are material risk. Decision: M0 documented permission + hardware catalogue/queue proof before real adapter. No unsupported interface or weakened security. Simulator does not prove viability. Status: NOT RUN. Attach evidence and owner decision before marking accepted integration route.

## 006 — Durable local data
Context: cached catalogue disposable, personalisation irreplaceable. Proposed: durable internal identities, tombstones, staged sync, optional Last.fm/MusicBrainz with provenance, versioned export/restore. Consequence: conservative matching; no cross-device sync or guaranteed background imports; unknown dates remain unknown.
