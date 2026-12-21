# Architectural decision records

| ADR | Status | Decision |
|---|---|---|
| 001 | Accepted | A+ Native supersedes PWA/server hosting |
| 002 | Accepted | Sonos catalogue + playback, no filesystem scanning or streaming |
| 003 | Accepted | Shared query engine and device-local personalisation |
| 004 | Proposed | React Native/Expo stack and native lifecycle constraints |
| 005 | Accepted (Owner Decision, 18 Dec 2026) | Personal-use local Sonos UPnP on port 1400 + Bonjour discovery; later owner-reported phone smoke results are recorded in the [M0 report](../evidence/M0-report.md) and do not change this boundary ([ADR-005](0005-sonos-local-upnp-adapter.md)) |
| 006 | Proposed | Durable identities, optional enrichment and portable backup |

## 001 — Native, no runtime server
Context: PWA backend required home LAN connectivity, hosting and private routing; native phone already on LAN. Decision: iPhone-first cross-platform app, one local SQLite store. Reject PWA, Fastify, Docker, Coolify/Cloudflare production runtime. Consequences: signing and lifecycle restrictions, no continuous jobs or shared preferences. Revisit only with owner approval.

## 002 — Sonos authoritative
Context: owner already indexes NAS via Sonos. Decision: read catalogue via permissible provider, use Sonos queue and playback; no audio, music mounts, Music Assistant or streaming. Consequence: nominal library limit and metadata limitations, dependency on Sonos interfaces. If gate fails, stop rather than add alternative architecture silently.

## 003 — Shared queries
Context: six discovery rails, custom filters, smart playlists and shuffle. Decision: typed versioned query, separate presentation and playback plan, pure deterministic logic. Consequence: consistent semantics, explicit missing data and testable seeds.

## 004 — Expo development builds
Context: TypeScript familiarity and iOS/Android ambition. Proposed: React Native/Expo, native module only if required, Expo SQLite/FTS, OS secure credentials, no background hacks. Alternatives SwiftUI (iOS only), Flutter (new language). Consequence: validate native build, networking and SDK versions; iOS first, Android test before claim.

## 005 — Integration gate (Accepted: Personal-use local Sonos UPnP)
Context: live probe on S2 firmware `98.1-83231` proved LAN Control API v1 lacks local NAS catalog browse (G2) and local queue (G4), while local UPnP port `1400` exposes the full local NAS library and queue. Decision: owner explicitly approved Option A — personal-use local Sonos UPnP (`ContentDirectory:1` / `AVTransport:1`) discovered via Bonjour `_sonos._tcp`, preserving the zero-server A+ Native architecture. Not for public App Store distribution. See [0005-sonos-local-upnp-adapter.md](0005-sonos-local-upnp-adapter.md) and `docs/evidence/M0-report.md` for later owner-reported physical-phone results and remaining criteria.

## 006 — Durable local data
Context: cached catalogue disposable, personalisation irreplaceable. Proposed: durable internal identities, tombstones, staged sync, optional Last.fm/MusicBrainz with provenance, versioned export/restore. Consequence: conservative matching; no cross-device sync or guaranteed background imports; unknown dates remain unknown.
