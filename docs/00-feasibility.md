# M0 — integration feasibility and go/no-go

## Why this comes first
Sonos's published developer terms explicitly distinguish its authorised LAN API from unsupported UPnP and prohibit undocumented player interfaces under those terms. The documented architecture currently says LAN Control API is not widely released. The public cloud Control API is not established as a complete local NAS catalogue API. A native app simplifies topology, not authorisation. Existing third-party controllers are evidence of technical precedent only, not permission. Do not install or invoke a community adapter as a shortcut around these restrictions. See [sources](12-sources.md).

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
| G0 | Permissible integration and credentials | Blocker | documented rights, route, terms and native auth model | NOT RUN |
| G1 | Local network connection on physical iPhone | Blocker | signed build + grant/deny + reconnect | PARTIAL: owner confirms discovery on the real system; permission denial/regrant and reconnect still open |
| G2 | Full paginated local catalogue, playable refs | Blocker | compare library sample/counts; no streaming | PARTIAL: owner confirms reading the collection; completeness, pagination and field/sample comparison still open |
| G3 | Play selected track/complete ordered album | Blocker | actual speaker playback, track order and target | PARTIAL: owner confirms playback on the real system; selected-target and complete album order evidence still open |
| G4 | Bounded ordered queue replacement/append | Blocker | verified queue, disable native shuffle where available | NOT RUN |
| G5 | Read confirmed playback/queue/target state | Blocker | external changes + timeout + reconnect | NOT RUN |
| G6 | Track ordering reliable for multidisc | Blocker for album shuffle | sample with evidence; no inferred unsupported order | NOT RUN |
| G7 | Queue survives app termination | Blocker | device test, not simulated | NOT RUN |
| G8 | Play next, seek, grouping, per-room volume, queue editing | Release scope | separate PASS/FAIL by capability; degrade only with owner acceptance | NOT RUN on physical system |
| G9 | Date/genre/artwork coverage | Quality | field matrix, known unknowns; release date fallback via MusicBrainz | PARTIAL: owner confirms artwork downloads over Wi-Fi; persistence is not confirmed |
| G10 | Android platform permissions and playback | Android release gate | physical Android evidence | NOT RUN |
| G11 | Native installation/update persistence | Release gate | signed build and upgrade preserving data | NOT RUN |

### Owner-confirmed real-system smoke checks

On 2026-12-19, the owner confirmed that discovery, collection reading, artwork downloads over Wi-Fi, and playback work on their real system. This is owner-reported physical-system evidence, not an independently captured test artifact. Artwork persistence is specifically reported as not working reliably. These confirmations establish the smoke checks above only; they do not satisfy the broader pagination, field coverage, playback ordering, queue, permission, reconnect, or release-gate criteria.

## Exit decision
PASS only when G0–G7 are evidenced, and owner accepts any remaining capability limitations. Conditional PASS for simulator development only is not a production gate. If no acceptable native route exists, BLOCKED: present choices (seek vendor access, change product scope, explicitly revisit architecture, or stop). Do not silently switch to a NAS scanner, PWA, Music Assistant, cloud relay or unsupported interface. Keep an evidence table with PASS/FAIL/NOT RUN, date, device, setup, expected/actual, source, artifact and remaining risk. Record owner sign-off in ADR. Current owner-reported smoke checks do not constitute a gate decision.
