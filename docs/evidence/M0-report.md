# M0 Feasibility Evidence Report

- **Date:** 17 December 2026
- **Revision:** `469f5a5` (M1.1 bootstrap; M0.1 primary-source verification only)
- **Scope executed:** M0.1 (primary-source terms, API eligibility, iOS signing/network constraints). No physical hardware, Sonos credentials, or speaker actions were executed.
- **Parallel authorization:** Owner explicitly authorized simulator-only M1 work in parallel while M0 is resolved. Real Sonos production adapters remain gated on G0–G7.

## Overall Gate Verdict

**`BLOCKED — needs owner decision` (G0)**

No publicly available primary source establishes an authorized path for an individual/indie developer to access Sonos's LAN Control API, nor that Sonos's Cloud Control API exposes a complete paginated local NAS catalog and full bounded queue editing without a confidential OAuth client secret. Unsupported UPnP interfaces are explicitly disallowed by Sonos terms and `AGENTS.md` without an explicit owner scope/architecture revision.

## Capability Matrix

| ID | Capability | Status | Summary / Evidence |
|---|---|---|---|
| G0 | Permissible integration and credentials | **BLOCKED** | LAN Control API is *"not available for wide release"*; Cloud Control API does not document complete local NAS catalog browse or mobile-only secret-free OAuth; UPnP is labeled unsupported. |
| G1 | Local network connection on physical iPhone | **NOT RUN** | Requires physical iPhone spike (M0.2). Free Apple ID (7-day Personal Team) supports Bonjour (`_sonos._tcp`) + `NSLocalNetworkUsageDescription` + direct-IP unicast; SSDP multicast requires restricted entitlement (`com.apple.developer.networking.multicast`, paid account + Apple approval). |
| G2 | Full paginated local catalogue, playable refs | **NOT RUN** | Blocked on G0 protocol decision + M0.3 physical-device read-only spike. |
| G3 | Play selected track / complete ordered album | **NOT RUN** | Blocked on G0 + M0.4 owner-authorized speaker test. |
| G4 | Bounded ordered queue replacement/append | **NOT RUN** | Blocked on G0 + M0.4. |
| G5 | Read confirmed playback/queue/target state | **NOT RUN** | Blocked on G0 + M0.4. |
| G6 | Track ordering reliable for multidisc | **NOT RUN** | Blocked on G0 + M0.3/M0.4. |
| G7 | Queue survives app termination | **NOT RUN** | Blocked on G0 + M0.4. |
| G8 | Play next, seek, grouping, per-room volume, queue editing | **NOT RUN** | Release scope; depends on G0 + M0.4. |
| G9 | Date/genre/artwork coverage | **NOT RUN** | Quality; depends on M0.3. |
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

## M0 Step 2 — Owner Environment Checklist (Pending)

To record before M0.2–M0.4 (omit private IPs, serial numbers, and secrets):
- [ ] Sonos speaker models and S1 / S2 firmware status
- [ ] Sonos firmware version(s)
- [ ] NAS type and approximate local library size (tracks / albums)
- [ ] Target iPhone model and iOS version
- [ ] Mac Xcode version and signing team type (free Personal Team vs. paid Developer Program)
- [ ] Local network topology (single subnet / VLANs / Wi-Fi mesh)
