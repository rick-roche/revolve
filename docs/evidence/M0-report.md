# M0 Feasibility Evidence Report

- **Date:** 18 December 2026
- **Revision:** `d02ff43` (M1.1–M1.4 + migration 002 complete; live LAN Control API + live UPnP port `1400` probes executed; ADR-005 Option A approved by owner; Xcode `27.3` installed)
- **Scope executed:** M0.1 primary-source verification + M0 Step 2 environment inventory + passive Bonjour `_sonos._tcp` discovery + live read-only Sonos LAN Control API (`wss://:1443`) probe + **live read-only Sonos UPnP `ContentDirectory:1` (`port 1400`) probe** on owner's S2 speakers (`98.1-83231`). Zero playback/queue/volume mutations performed; zero secrets or private identifiers committed.
- **Parallel authorization:** Owner explicitly authorized simulator-only M1/M4 work in parallel, and on 18 Dec 2026 approved **Option A (personal-use local Sonos UPnP on port 1400)** in `docs/adr/0005-sonos-local-upnp-adapter.md`.

## Overall Gate Verdict

**`IN PROGRESS — G0/G2/G4 UNBLOCKED VIA ADR-005 (Option A); G1, G3, G6, G7 PENDING PHYSICAL iPHONE / SPEAKER TESTS`**

Live read-only testing on owner's S2 speakers (`98.1-83231`, `apiVersion: 1.55.0`) proved:
1. **LAN Control API v1 (`wss://:1443`)** works for `groups`, `playback`, `playbackMetadata`, `groupVolume`, `favorites`, and `playlists`, **but does NOT expose local NAS catalog browse or local queue** (`ERROR_UNSUPPORTED_NAMESPACE`).
2. **Local UPnP `ContentDirectory:1` (`http://<speaker>:1400`)** returned HTTP `200` for the entire local NAS catalog (`525` albums, `7,561` tracks with `x-file-cifs:` playable URIs and `upnp:originalTrackNumber`, `238` album artists, `906` artists, `67` genres) and the live Sonos queue (`Q:0`, `62` items with `updateId` and `res_duration`).
3. **Owner Decision (ADR-005)**: Accepted Option A (personal-use local UPnP + Bonjour `_sonos._tcp`), preserving the zero-server A+ Native architecture. Xcode `27.3` (`Build 27C47`) is now installed for M0.2 physical iPhone 13 mini verification.

## Capability Matrix

| ID | Capability | Status | Summary / Evidence |
|---|---|---|---|
| G0 | Permissible integration and credentials | **PASS (Personal Use — ADR-005)** | Owner explicitly accepted Option A (personal-use local Sonos UPnP on port `1400` + Bonjour `_sonos._tcp`) in `docs/adr/0005-sonos-local-upnp-adapter.md` after proving LAN Control API v1 lacks G2/G4. Not for public App Store distribution. |
| G1 | Local network connection on physical iPhone | **PARTIAL PASS** | The standalone probe UI loaded with Local Network access denied and displayed `Network request failed`. The owner confirmed the read-only transport check recovered after re-grant. The error offered no permission guidance; physical-device discovery and reconnect after a speaker IP change remain unverified. |
| G2 | Full paginated local catalogue, playable refs | **PASS (macOS live probe)** | Full pagination verified on firmware `98.1-83231`: `A:ALBUM` **525/525** in **393 ms**; `A:TRACKS` **7,561/7,561** across **16 pages** in **11.36 s** with `x-file-cifs:` playable refs, `upnp:originalTrackNumber`, `upnp:albumArtURI`, and `r:albumArtist`. |
| G3 | Play selected track / complete ordered album | **PARTIAL / NOT PASSED** | A bounded `Play` action on the existing queue returned `TRANSITIONING`; it was stopped before `PLAYING` was confirmed. The owner confirms the app's Play/Stop controls work, but the probe UI does not select a track or album, and no confirmed ordered playback evidence is recorded. |
| G4 | Bounded ordered queue replacement/append | **PARTIAL / CAVEAT** | A live add/remove probe changed `Q:0` from `7,561` items (`UpdateID: 2`) to `7,562` and back to `7,561` (`UpdateID: 4`). Sonos returned track position `1` for `DesiredFirstTrackNumberEnqueued=0`, so this inserted at the head rather than appending. The first-item sample after cleanup differed from the pre-write sample; exact queue-order restoration is unverified. No further queue writes were sent. |
| G5 | Read confirmed playback/queue/target state | **PARTIAL PASS** | Read-only LAN Control API (`groups`, `playback`, `playbackMetadata`, `groupVolume`) and UPnP `Q:0` succeeded on live S2 hardware. Owner-confirmed iPhone screenshots show transport states `stopped`, `transitioning`, `playing`, and `stopped`; external-state refresh and force-quit/reopen reconnection worked. Timeout behavior remains unverified. |
| G6 | Track ordering reliable for multidisc | **PARTIAL / CAVEAT RECORDED** | 45 albums with disc hints found; 3 sampled multidisc albums from `A:ALBUM/*`: 2 returned clean Disc 1 → Disc 2 (`[1..12, 1..8]` and `[1..7, 1..9]`), while **1 returned interleaved track numbers (`[1, 1, 2, 2, 3..15]`)** where Sonos sorted duplicate track numbers without disc separation. Sync must preserve `A:ALBUM/*` container order + detect interleaved/duplicate track numbers rather than blindly sorting by `trackNumber` alone. |
| G7 | Queue survives app termination | **PARTIAL PASS** | After force-quitting and reopening the app, the owner confirmed it reconnected and displayed queue count `7,561` / update ID `4` (same count and ID as the last recorded post-probe read). Exact queue contents/order were not compared; the earlier restoration uncertainty remains. |
| G8 | Play next, seek, grouping, per-room volume, queue editing | **NOT RUN** | Pending M0.4 / M3 capability-by-capability verification. |
| G9 | Date/genre/artwork coverage | **PASS (Gaps documented)** | Artwork URI returned HTTP `200` (`image/jpeg`, `75,046` bytes). `A:GENRE` has `67` genres containing `object.container.albumlist` + `object.container.person.musicArtist` (sync maps genres via `A:GENRE/*`). `dc:date` and `res_duration` absent on `A:TRACKS` (MusicBrainz enrichment for dates; nullable duration). |
| G10 | Android platform permissions and playback | **NOT RUN** | Android release gate; separate physical Android test. |
| G11 | Native installation/update persistence | **NOT RUN** | Release gate; requires signed build upgrade test. |

## M0.4 — Bounded Live Queue / Transport Probe (18 Dec 2026)

- **App integration update:** The physical-iPhone probe screen has explicit read-transport-state, Play, and Stop controls wired to the tested UPnP AVTransport provider. Commands are user-triggered; a successful Play is followed by a state read, not an automatic Stop. Owner confirms all three controls work on device; exact observed state values and timestamps were not captured.
- **Build/deployment:** Expo prebuild and native `xcodebuild` succeeded for the connected iPhone 13 mini; `devicectl` installed and launched `com.rickroche.revolve`. The Expo `run:ios` shortcut initially stopped because this Xcode installation has no `Contents/Developer/Applications/Simulator.app`, so the native build/install path was used instead.
- Target was the owner-authorized solo coordinator. The queue was read before writing: `7,561` items, `UpdateID: 2`; the first returned item was sampled for the add/remove probe.
- `AddURIToQueue` added one copy of that local item and returned `FirstTrackNumberEnqueued: 1`, `NumTracksAdded: 1`, `NewQueueLength: 7,562`. Despite requesting `DesiredFirstTrackNumberEnqueued=0`, the item was at position 1, not at the end.
- The returned position was read back and removed with `RemoveTrackFromQueue` (`ObjectID: Q:0/1`, `UpdateID: 0`). A subsequent Browse reported `7,561` items and `UpdateID: 4`, but the first item differed from the pre-write sample. The final count matches; exact queue order/content restoration cannot be claimed because the probe did not snapshot the whole queue and the API offers no compare-and-swap guard. This uncertainty is recorded; no further queue writes were sent.
- A `Play` action was attempted only while transport state was `STOPPED`. The immediate state was `TRANSITIONING`, not confirmed `PLAYING`; `Stop` was sent and `STOPPED` was verified afterward. This does not pass G3.
- Follow-up owner-confirmed physical-iPhone checks: screenshots show the app reporting `stopped`, `transitioning`, `playing`, and `stopped`; external state changes were reflected, and force-quit/reopen reconnected successfully. After reopen the app displayed queue count `7,561`, update ID `4`, matching the last recorded post-probe count/ID; queue contents/order were not compared.
- With Local Network permission denied, the development app displayed `No script URL provided. Make sure the packager is running or you have embedded a JS bundle in your application bundle.` It did not load far enough to exercise app-level permission-denied handling. See M0.2 below for the standalone retest.
- The queue add/remove and initial Play/Stop checks were direct LAN SOAP probes, not app-driven tests. No volume/group change was sent. G3 selected-track/album playback, timeout handling, and exact queue restoration remain open.

## M0.2 — Signed Standalone iPhone Build / Permission Acceptance (18 Dec 2026)

- **Target:** Owner's wired, paired physical iPhone 13 mini (`iPhone14,4`, iOS `27.2.1`); no Simulator was used.
- **Build:** Xcode `27.3` Release device build succeeded with the existing Apple Development identity and provisioning profile. Bundle ID is `com.rickroche.revolve`. The generated app contains `main.jsbundle` (3.2 MB); its JavaScript is bundled at build time, so this artifact does not require Metro. No Expo run shortcut or Metro server was used.
- **Signing:** `codesign --verify --deep --strict --verbose=2` passed. Signature reports the existing Apple Development certificate and team `QUJKK8V4UW`. No new enrollment or spend occurred. The development provisioning profile is time-limited and this is not a distributable release.
- **Artifact:** `/private/var/folders/c5/j425fjqd65957k6kprvdd8xc0000gn/T/opencode/revolve-m0-2-derived/Build/Products/Release-iphoneos/revolve.app` (local build output, not committed). Its integrity is proven only for this build; regenerate with the command below if the temporary output is removed.
- **Install/launch:** `xcrun devicectl device install app` and `xcrun devicectl device process launch` both succeeded on the physical iPhone. The embedded bundle was verified in the artifact; Metro was still running on the Mac at remote launch, so that command alone did not establish a Metro-off launch.
- **Permission-denial and re-grant retest:** The owner supplied a screenshot showing the standalone probe UI rendered and displayed `Network request failed` after the read, without the prior dev-client `No script URL provided` error. The screenshot does not show the iOS permission toggle. The error is generic and offers no permission guidance. The owner confirmed the transport read worked after re-enabling Local Network access and reopening the app; the exact returned state was not reported. This was a direct-IP read, not a discovery test.
- **Fresh build command:** `xcodebuild -workspace ios/revolve.xcworkspace -scheme revolve -configuration Release -destination 'generic/platform=iOS' -derivedDataPath <derived-data-path> CODE_SIGNING_ALLOWED=YES DEVELOPMENT_TEAM=QUJKK8V4UW CODE_SIGN_IDENTITY='Apple Development' build` (the successful run targeted the connected physical device; its private device identifier is intentionally omitted).
- **Manual read-only acceptance for owner (do not change speaker settings or use playback/queue controls):**
  1. Install the above `.app` with `xcrun devicectl device install app --device <device> <path-to-revolve.app>` and launch with `xcrun devicectl device process launch --device <device> com.rickroche.revolve`. Confirm app starts while Metro is stopped/disconnected.
  2. Open Settings → Privacy & Security → Local Network; disable Revolve access. Force-quit and relaunch. Record whether app renders a clear denial/offline state (not the Metro script URL error); do not trigger speaker actions.
  3. Re-enable Revolve access, force-quit and relaunch. Confirm local permission grant and, if app offers a read-only refresh, observe read-only transport/catalogue state. Record whether discovery/reconnect succeeds. Do not select any transport or queue mutation control.
  4. Capture sanitized screenshots and timestamps; update G1 and this report with observed results. Stop if unexpected speaker activity or permission prompts appear.
- **Current result:** M0.2 build/signing/embedded-bundle and physical install/launch verified; standalone denial-path UI and network error observed, and re-grant recovery confirmed by the owner. Physical discovery and reconnect after an IP change remain open. This does not pass G1 or M0 overall.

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
