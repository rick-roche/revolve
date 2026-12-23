# ADR-005: Personal-Use Local Sonos UPnP Adapter (Option A)

- **Status:** Accepted (Owner Decision — 18 December 2026)
- **Supersedes:** ADR-005 pending gate status
- **Evidence:** `docs/evidence/M0-report.md`

## Context

Live read-only testing on the owner's S2 speakers (`softwareVersion: 98.1-83231`, `apiVersion: 1.55.0`) proved:
1. Sonos's LAN Control API (`wss://:1443/websocket/api` with `X-Sonos-Api-Key`) works for basic group/playback/volume/favorites/playlists control, **but returns `ERROR_UNSUPPORTED_NAMESPACE` for `localLibrary`, `library`, `contentDirectory`, `playbackQueue`, and `queue`**. It cannot browse a local NAS music library (G2) or inspect/edit the Sonos local queue (G4).
2. Sonos's local UPnP `ContentDirectory:1` interface on port `1400` returned HTTP `200` on the owner's S2 speakers for the complete local NAS catalog (`525` albums, `7,561` tracks with `x-file-cifs:` playable refs and `upnp:originalTrackNumber`, `238` album artists, `906` artists, `67` genres) and the live queue (`Q:0`, `62` items with `updateId` and durations).
3. Passive Bonjour (`_sonos._tcp`) discovers all 4 speakers directly on Wi-Fi, avoiding Apple's restricted SSDP multicast entitlement (`com.apple.developer.networking.multicast`).

## Decision

The repository owner explicitly approves **Option A — Personal-Use Local Sonos UPnP (`ContentDirectory:1`, `AVTransport:1`, `RenderingControl:1`, `ZoneGroupTopology:1` on LAN port `1400`)**, discovered via Bonjour `_sonos._tcp` (with optional LAN Control API fallback/complement only where beneficial).

## Scope & Constraints

- **Personal / local home use only:** Sonos officially labels UPnP "unsupported" and outside its public Developer Terms for third-party App Store distribution. Revolve will **not** be submitted to the public App Store under Sonos Developer API terms while using UPnP.
- **Preserves A+ Native architecture:** Zero backend server, zero NAS filesystem scanner, zero streaming provider, 100% on-device SQLite + native iPhone/Android app.
- **G9 metadata implications:** Sonos `ContentDirectory:1` does not return `dc:date` (release date) or `res_duration` on `A:TRACKS`, and exposes genres via `A:GENRE/*` containers rather than inline `upnp:genre` on `A:TRACKS`. Catalog sync will map genres from `A:GENRE/*`, treat track duration as nullable, and rely on optional opt-in MusicBrainz enrichment for release dates.
- **Remaining M0 hardware criteria:** In the 23 Dec 2026 update, the owner confirmed current iPhone/Sonos playback and queue behavior, three-disc ordering on *Essential Ozzy Osbourne*, and connection/restart checks. Earlier reports specify manually tapping **Connect** after restart. These owner-reported smoke results do not close detailed criteria: Bonjour discovery/recovery after address change, queue and state edge cases, and exact queue contents/order or audible continuity across termination remain unverified. No build identifier or per-step artifacts were supplied. See the [M0 report](../evidence/M0-report.md); do not interpret the report as automatic reconnect or broader acceptance.
