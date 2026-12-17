# M0 Feasibility Evidence Report

- **Date:** 17 December 2026
- **Revision:** `a4afa9e` (M1.1–M1.4 complete; live read-only Sonos LAN Control API probe executed on owner's S2 speakers)
- **Scope executed:** M0.1 primary-source verification + M0 Step 2 environment inventory + passive Bonjour `_sonos._tcp` discovery + **live read-only Sonos LAN Control API (`wss://:1443/websocket/api`) probe** against owner's 4 S2 speakers (`softwareVersion: 98.1-83231`, `apiVersion: 1.55.0`). Zero playback/queue/volume mutations performed; zero secrets or private identifiers committed.
- **Parallel authorization:** Owner explicitly authorized simulator-only M1 work in parallel while M0 is resolved. Real Sonos production adapters remain gated on G0–G7.

## Overall Gate Verdict

**`PARTIAL PASS (LAN Control) / BLOCKED ON G2 & G4 (Local NAS Catalogue & Local Queue)` — needs owner architecture decision**

Live read-only testing on owner's S2 speakers (`98.1-83231`, `apiVersion: 1.55.0`) proved two decisive facts:
1. **Sonos LAN Control API works directly with a standard Sonos Developer `X-Sonos-Api-Key`**: Bonjour `_sonos._tcp` resolves to port `1443`, `GET /api/v1/players/local/info` returns `200`, and `wss://:1443/websocket/api` (`v1.api.smartspeaker.audio`) accepts `groups`, `playback`, `playbackMetadata`, `groupVolume`, `favorites`, and `playlists` directly on LAN with no cloud server or OAuth backend. (Speaker TLS uses `Sonos Device Authentication Root CA`, requiring Sonos CA pinning/handling on iOS rather than default system roots.)
2. **Sonos LAN Control API v1 does NOT expose local NAS Music Library browsing (G2) or direct local-queue inspection/editing (G4)**: Probing `localLibrary`, `library`, `contentDirectory`, `playbackQueue`, and `queue` all returned `ERROR_UNSUPPORTED_NAMESPACE`. Sonos Control API v1 has no local NAS catalog browse endpoint.

Per `docs/00-feasibility.md` and `AGENTS.md`, we **stop here for an explicit owner decision** before writing any real Sonos adapter or changing architecture.

## Capability Matrix

| ID | Capability | Status | Summary / Evidence |
|---|---|---|---|
| G0 | Permissible integration and credentials | **PARTIAL / BLOCKED FOR G2** | Standard Sonos Developer `X-Sonos-Api-Key` accepted on LAN `wss://:1443/websocket/api` for control (`groups`, `playback`, `playbackMetadata`, `groupVolume`, `favorites`, `playlists`). **However**, Sonos Control API v1 exposes **no local NAS catalog browse namespace** and **no direct local queue API**. |
| G1 | Local network connection on physical iPhone | **NOT RUN** | macOS Bonjour `_sonos._tcp` discovered all 4 speakers on port `1443` (no SSDP multicast entitlement needed). Physical iPhone 13 mini build (M0.2) pending full `Xcode.app` install + Sonos Root CA TLS handling. |
| G2 | Full paginated local catalogue, playable refs | **FAIL (on LAN Control API v1)** | Verified on firmware `98.1-83231` (`apiVersion: 1.55.0`): `localLibrary`, `library`, `contentDirectory` all return `ERROR_UNSUPPORTED_NAMESPACE`. Only Sonos `favorites` (10) and `playlists` (8) exist in Control API v1. |
| G3 | Play selected track / complete ordered album | **BLOCKED (on G2)** | `playback` namespace works read-only (`getPlaybackStatus` succeeded), but without G2 playable local-library references, local album playback via Control API v1 is blocked. |
| G4 | Bounded ordered queue replacement/append | **FAIL (on LAN Control API v1)** | `playbackQueue` and `queue` return `ERROR_UNSUPPORTED_NAMESPACE`. Control API v1 queue playback requires `playbackSession` + an HTTP Cloud Queue server rather than direct local-queue editing. |
| G5 | Read confirmed playback/queue/target state | **PARTIAL PASS (playback/groups/volume)** | Read-only `groups.getGroups`, `playback.getPlaybackStatus`, `playbackMetadata.getMetadataStatus`, and `groupVolume.getVolume` all returned `success: true` on live S2 hardware. Direct queue read is unavailable on Control API v1. |
| G6 | Track ordering reliable for multidisc | **BLOCKED (on G2)** | Cannot verify multidisc track ordering without a local catalog source. |
| G7 | Queue survives app termination | **NOT RUN** | Blocked on G2/G4 decision + M0.4 physical test. |
| G8 | Play next, seek, grouping, per-room volume, queue editing | **NOT RUN** | Transport/volume/grouping exist in Control API v1; queue editing does not. |
| G9 | Date/genre/artwork coverage | **BLOCKED (on G2)** | Depends on chosen catalog source. |
| G10 | Android platform permissions and playback | **NOT RUN** | Android release gate; separate physical Android test. |
| G11 | Native installation/update persistence | **NOT RUN** | Release gate; requires signed build upgrade test. |

## M0.1 Primary-Source Findings

### 1. Sonos Terms & APIs
- **Sonos Developer Terms of Service** (`https://docs.sonos.com/docs/terms-of-service`) and **Connection Security guidance** (`https://support.sonos.com/en-us/article/adjust-connection-security-settings`): Distinguish authorized Sonos APIs from unsupported/undocumented player interfaces, explicitly labeling UPnP integrations unsupported. *(Note: `docs.sonos.com` returned HTTP 403 to direct automated fetch on 17 Dec 2026; verified via indexed official Sonos documentation summaries — re-verify interactively in browser if applying for partner access.)*
- **Connected Home Architecture** (`https://docs.sonos.com/docs/connected-home-architecture`): States that the Sonos **LAN Control API is not available for wide release** and directs developers to the Cloud Control API.
- **LAN Discovery & Connection** (`https://docs.sonos.com/docs/discover-lan`, `https://docs.sonos.com/docs/connect-lan`): Document SSDP discovery and an API-key/protocol handshake, but do not provide self-service developer eligibility.
- **Cloud Control API** (`https://docs.sonos.com/docs/control`): `api.ws.sonos.com/control/api` exposes playback/group control namespaces and references a `locallibrary` content type, but does **not** document paginated local NAS browse (albums, tracks, artists, genres, multidisc ordering, playable references) or the full local-library queue workflow required by Revolve.
- **Sonos OAuth Authorization** (`https://docs.sonos.com/docs/authorize`): Authorization-code flow requires a registered redirect URL and client credentials; not established as a public mobile-only flow without a confidential secret/backend.

### 2. iOS Local Network, Entitlements & Signing (M0.2 Guidance)
- **Free Apple ID / Personal Team (7-day expiry)** (`https://developer.apple.com/help/account/basics/about-your-developer-account/`): Suitable for an initial physical-iPhone prototype using Bonjour (`NSBonjourServices` declaring `_sonos._tcp` if advertised, plus `NSLocalNetworkUsageDescription`) or direct-IP unicast (`NSAllowsLocalNetworking`). Not suitable for durable distribution (7-day expiry).
- **Apple TN3179 — Local Network Privacy** (`https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy`): Requires Local Network permission for Bonjour and outgoing LAN TCP/UDP.
- **Multicast / SSDP** (`https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.networking.multicast`, `https://developer.apple.com/news/?id=0oi77447`): UDP multicast/broadcast (including SSDP) on physical iOS devices requires the restricted `com.apple.developer.networking.multicast` entitlement, which requires a paid Apple Developer account and Apple approval. Avoid SSDP if Bonjour or documented direct-IP works.
- **ATS Local Networking** (`https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity/nsallowslocalnetworking`): Covers `.local`, unqualified names, and LAN IPs, but does not excuse weak TLS or disabled certificate validation.

## Owner Decisions Needed for G0

1. **Seek Sonos authorization / partner access** for the LAN Control API (slow/uncertain for an individual developer).
2. **Explicitly revise scope/architecture via ADR** (e.g., personal-use protocol/architecture decision, or alternative catalog/control approach — must be explicitly approved by owner; no silent switch).
3. **Continue simulator-only M1 + M4** (contracts, SQLite, deterministic simulator, pure-domain query engine) while deciding G0, then revisit real hardware integration.

## M0 Step 2 — Owner Environment & Passive Discovery (Recorded 17 Dec 2026)

Sanitized environment details (private IPs, RINCON serials, and room names intentionally omitted):
- **Sonos speakers:** Sonos Move, Era 100, Era 100 SL, Sonos One (4 speakers total, S2 expected; exact firmware pending active discovery/handshake).
- **Local library size:** ~7,598 tracks currently.
- **Target iPhone:** iPhone 13 mini, iOS 27.
- **Mac / Xcode:** `xcode-select` CLT version 2416 active; full `Xcode.app` not yet active (`xcodebuild` requires `Xcode.app` for local free Personal Team iPhone builds).
- **Signing preference:** Free Apple ID (7-day Personal Team) for M0 spikes; paid Apple Developer Program only if required by entitlements or later distribution.
- **Network topology:** Local Wi-Fi LAN.
- **Passive Bonjour check (`dns-sd -B _sonos._tcp local.`):** **PASS (macOS pre-check)** — all 4 speakers advertised `_sonos._tcp` immediately on Wi-Fi. This indicates iOS discovery can target standard Bonjour (`NSBonjourServices` + `NSLocalNetworkUsageDescription`) rather than SSDP UDP multicast (`com.apple.developer.networking.multicast`), avoiding the paid-only restricted multicast entitlement for discovery. Physical iPhone verification (G1) remains `NOT RUN` pending full `Xcode.app` and M0.2 build.
- **Owner G0 direction:** Test the Sonos LAN Control API (`wss://<player>:1443/websocket/api`, subprotocol `v1.api.smartspeaker.audio`) once owner provides a Sonos Developer `X-Sonos-Api-Key` (never committed).
