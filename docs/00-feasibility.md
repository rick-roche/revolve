# M0 — integration feasibility and go/no-go

## Why this comes first
Sonos's published developer terms distinguish its authorised APIs from unsupported UPnP; technical reachability does not establish authorization. The documented LAN Control API is not widely released, and the public cloud Control API is not established as a complete local NAS catalogue API. The owner accepted a personal-use UPnP decision in [ADR-005](adr/0005-sonos-local-upnp-adapter.md); that decision is not Sonos endorsement, public Developer API eligibility, or permission to distribute publicly. Existing third-party controllers are evidence of technical precedent only, not permission. Do not install or invoke a community adapter as a shortcut around these restrictions. See [sources](12-sources.md) and the dated [M0 evidence report](evidence/M0-report.md).

## Steps
1. Establish applicable terms, access eligibility and supported endpoints for local catalogue and queue operations; record sources and date. If approval is needed, owner obtains it. Distinguish official cloud-only route (would change local/offline promise and may require a confidential OAuth backend) from native LAN route. No server or security bypass without a new decision.
2. Record actual speaker models, S1/S2 status, firmware, network topology, library size, current connection security (do not alter), iPhone model/OS, Xcode/signing and Android target. Do not collect private IPs/serials in committed evidence.
3. Validate native development build, local network permission grant/denial/regrant, permitted discovery or documented direct-address pairing, reconnect after IP change, TLS/ATS constraints, required entitlements. Direct IP can avoid multicast only if the selected protocol actually supports it. On Android verify target-SDK runtime network permissions and discovery requirements.
4. Read-only catalogue proof: page through real albums, tracks, artists and genres; capture sanitised sample including compilation, multidisc album, remaster, repeated names, missing artwork/date and non-ASCII. Confirm stable identifiers, pagination/update token, source references, track ordering, artwork size/reachability, date semantics and item limits. Compare against official Sonos app. Measure full import cost on phone; partial catalogue must not be published as complete.
5. With owner permission, explicitly choose a test room and record existing queue. Play known album, confirm correct sequence, pause/resume/seek/skip, append and play next, observe queue, modify external state with Sonos app, read volume and group changes. Test locked phone/app terminated: existing queued music continues; no background promise. Test timeout, permission denial, Wi-Fi loss, speaker unavailable, coordinator changes. Use non-disruptive test content and restore if feasible with owner consent; no automatic restoration of a concurrently changed queue.
6. Verify release-build signing path on iPhone, not simulator alone. Record manual test instructions if hardware absent. Android physical smoke test before claiming Android support; iOS first gate may be separate.

## Capability matrix (status updated 2026-12-19)
| ID | Capability | Criticality | Evidence required | Current status |
|---|---|---|---|---|
| G0 | Permissible integration and credentials | Blocker | documented rights, route, terms and native auth model | PASS only for owner-approved personal use under ADR-005; not vendor authorization or public distribution clearance |
| G1 | Local network connection on physical iPhone | Blocker | signed build + grant/deny + reconnect | PARTIAL: signed development build and owner-reported denial/regrant recovery; physical Bonjour discovery and reconnect after address change remain open |
| G2 | Full paginated local catalogue, playable refs | Blocker | compare library sample/counts; no streaming | PASS (host probe): full 525-album/7,561-track pagination and playable refs on macOS; iPhone import/completeness comparison remains unverified |
| G3 | Play selected track/complete ordered album | Blocker | actual speaker playback, track order and target | PARTIAL: owner reports playback; live probe selected one track but audible playback and complete ordered-album acceptance are not established |
| G4 | Bounded ordered queue replacement/append | Blocker | verified queue, disable native shuffle where available | PARTIAL: live disposable queue was replaced with four ordered URI inserts and read back; an earlier probe found head-insertion semantics, and shuffle unexpectedly changed to `SHUFFLE_NOREPEAT`. No exact restoration or full acceptance; see M0 report §M0.4 |
| G5 | Read confirmed playback/queue/target state | Blocker | external changes + timeout + reconnect | PARTIAL: live state reads and owner-confirmed external-state refresh/reopen; timeout and exact queue-state acceptance remain open (M0 report §G5, §M0.4) |
| G6 | Track ordering reliable for multidisc | Blocker for album shuffle | sample with evidence; no inferred unsupported order | PARTIAL: three host-probed albums; one interleaved duplicate-track-number case makes naive sorting unsafe |
| G7 | Queue survives app termination | Blocker | device test, not simulated | PARTIAL: owner confirms force-quit/reopen reconnect; audible continuation and exact queue contents/order across termination remain unverified |
| G8 | Play next, seek, grouping, per-room volume, queue editing | Release scope | separate PASS/FAIL by capability; degrade only with owner acceptance | NOT RUN on physical system |
| G9 | Date/genre/artwork coverage | Quality | field matrix, known unknowns; release date fallback via MusicBrainz | PARTIAL: artwork URL responded on host and owner confirms Wi-Fi downloads, but persistence is unreliable; genre mapping and dates remain incomplete |
| G10 | Android platform permissions and playback | Android release gate | physical Android evidence | NOT RUN |
| G11 | Native installation/update persistence | Release gate | signed build and upgrade preserving data | PARTIAL: signed development build installed/launched on physical iPhone; Metro-off launch and signed upgrade preserving data unverified |

### Owner-confirmed real-system smoke checks

On 2026-12-19, the owner confirmed that discovery, collection reading, artwork downloads over Wi-Fi, and playback work on their real system. This is owner-reported physical-system evidence, not an independently captured test artifact. Artwork persistence is specifically reported as not working reliably. These confirmations establish the smoke checks above only; they do not satisfy the broader pagination, field coverage, playback ordering, queue, permission, reconnect, or release-gate criteria.

### Evidence provenance and implementation boundary

The dated [M0 report](evidence/M0-report.md) is the source of detailed outcomes. Evidence classes are not interchangeable:

- **Owner-reported physical checks:** discovery, collection reading, artwork download, playback, selected permission re-grant and app reopen are explicitly attributed to the owner; they are not independently captured acceptance artifacts.
- **Host probes:** macOS Bonjour and read-only/direct LAN probes establish only what was tested from the host. Full catalogue pagination and queue operations from a host do not establish iPhone networking or player acceptance.
- **Simulator:** simulator XCTest/results establish app behavior against deterministic/demo data only; they are not speaker or physical-device evidence.
- **Signed-device evidence:** a signed iPhone development build was built, installed, and launched, and a denial/regrant flow was owner-reported. This is not a distributable release, not proof of Metro-off launch, and not an upgrade/preservation test.

Implementation presence or passing automated tests is not gate acceptance. G0 is only the owner's personal-use scope decision (ADR-005); G1–G11 retain their individual criteria and limitations above and in the M0 report.

## Exit decision
M0 remains IN PROGRESS; no production/release gate is closed by the current partial outcomes. G0 records the owner's personal-use decision, not vendor authorization. Close mandatory G0–G7 only against their stated evidence, with limitations accepted by the owner where permitted. Do not silently switch to a NAS scanner, PWA, Music Assistant, cloud relay or unsupported interface. Keep the dated evidence, provenance, setup, expected/actual, artifact and remaining risk in the [M0 report](evidence/M0-report.md). The historic environment inventory below is superseded where later evidence exists.
