# Sequenced delivery backlog

M0 evidence and ADR-005's owner decision are recorded in [feasibility](00-feasibility.md), the [M0 report](evidence/M0-report.md), and [ADR-005](adr/0005-sonos-local-upnp-adapter.md). The personal-use UPnP decision does not establish vendor authorization or public distribution clearance. M0 remains in progress; the owner confirms current iPhone/Sonos playback, multidisc ordering, and connection/restart smoke checks, with data quality as the active follow-up. These owner reports supplement but do not replace per-criterion evidence. Current platform scope is iPhone only; Android is not a release target. Each row is a small reviewable task (split further if needed), depends on prior row unless specified. Every task follows AGENTS.md engineering guidance and cites requirement IDs. Simulator-only work is not real-device acceptance.

| Task | Deliverable / acceptance evidence | Requirements |
|---|---|---|
| M0.1 | Terms and route decision: owner approved personal-use UPnP only (G0); vendor authorization/public distribution remain unestablished — [ADR-005](adr/0005-sonos-local-upnp-adapter.md), [M0 report](evidence/M0-report.md) | P01,P02,P09,P11 |
| M0.2 | Signed iPhone spike and owner-reported physical phone connection/permission checks; Bonjour discovery and reconnect after address change remain open — [M0 report](evidence/M0-report.md) | P01,P02 |
| M0.3 | Host probe paginated catalogue and playable refs; owner reports collection reading works. iPhone completeness, field matrix and full ordering acceptance remain open — [M0 report](evidence/M0-report.md) | P02,P05,P13,P14 |
| M0.4 | Owner confirms current iPhone/Sonos playback and queue behavior and connection/restart checks; prior report specifies manual Connect after restart. Detailed artifacts and some timeout/queue/continuity criteria retain caveats — [M0 report](evidence/M0-report.md) | P09–P11 |
| M1.1 | Expo project, strict TS, compatible pinned versions, CI scripts, native dev build | P01,P16 |
| M1.2 | Theme, four tabs, safe areas, accessible primitives, simulator indicator; screenshots | P16 |
| M1.3 | SQLite migration and stable identity baseline; rollback tests | P14,P15 |
| M1.4 | Fake catalogue/playback/clock/fixtures, contract suite and fault injection | P02,P09,P11 |
| M2.1 | Validated real provider connection (M0 approved), target selection and permission UX | P01,P02 |
| M2.2 | Staged paginated sync, atomic revision, first-seen vs added dates; interruption tests | P02,P14 |
| M2.3 | Identity mapping and tombstones; move/reappearance/rebuild tests | P14 |
| M2.4 | Albums list/detail, multidisc display, artwork cache and placeholders | P05,P06,P16 |
| M2.5 | Artists, genres, tracks and filtering, FTS universal search | P05,P06 |
| M3.1 | Confirmed playback state, room selection, mini-player, resume reconciliation | P10,P11 |
| M3.2 | Play album/track, bounded queue planner, pending/confirmed errors, hardware evidence | P09,P11 |
| M3.3 | Now Playing, seek/skip/pause/volume capability gating and screenshots | P10,P16 |
| M4.1 | Query schema, validation, SQL compile + reference evaluator + property tests | P07 |
| M4.2 | Home rails: recent/new/rediscover/random/favourites with honest unknown states | P03,P04 |
| M4.3 | Favourites and stable random/refresh; View all independent preview limit | P03,P04,P06 |
| M5.1 | Mix builder nested conditions and preview, static/smart storage, edit/pin | P07,P08 |
| M5.2 | Track/album/balanced/rediscovery shuffle and Surprise me, seeded tests | P09 |
| M5.3 | Home editor, saved query reuse, built-ins (defer unsupported aggregate fields explicitly) | P04,P07,P08 |
| M6.1 | Last.fm read-only import, checkpoints, idempotence, match/unmatched, opt-in | P12 |
| M6.2 | Canonical stats/rediscovery, foreground playback observation with attribution/dedup | P03,P12 |
| M6.3 | MusicBrainz opt-in, rate limits, precision/provenance, unknown dates and coverage | P13 |
| M7.1 | Append/play next, queue conflict reconciliation, confirmed reorder/remove/save | P09,P10,P11 |
| M7.2 | Group/ungroup, room volumes, external source, session context; hardware acceptance | P10,P11 |
| M8.1 | Export/restore, rebuild, recovery, migration and device-replacement tests | P14,P15 |
| M8.2 | Settings health, privacy, offline/reconnect, lifecycle and error polish | P15,P17 |
| M8.3 | Performance and accessibility budgets, small phone/tablet, screenshot review | P16 |
| M9.1 | Signed standalone iOS release install/update, preserve data, documented rollback/export | P01,P15 |
| M9.2 | Android permission/device tests and standalone APK/release build only if Android becomes a target; no Android support claim until passed | P01,P16 |
| M9.3 | End-to-end hardware release checklist, source/terms recheck, release notes | all |

## Product milestone evidence

- **Offline library (M2.1–M2.5; P01, P02, P05, P06, P14, P16):** [implementation and simulator evidence](evidence/offline-library.md). Physical iPhone catalogue acceptance and Sonos genre mapping remain open.
- **Playback status (M3.1; P10, P11):** [read-only simulator slice](evidence/playback-status.md). Physical Sonos room discovery and resume reconciliation remain open.
- **Album playback (M3.2; P09, P11):** [simulator planner and guarded execution](evidence/album-playback.md). Owner confirms current iPhone/Sonos playback and three-disc ordering; detailed per-step physical artifacts remain open.
- **Now Playing (M3.3; P10, P16):** [simulator controls and evidence](evidence/now-playing.md). Owner confirms current iPhone/Sonos playback and connection/restart behavior; detailed physical capability evidence remains open.
- **Query engine (M4.1; P07):** [SQLite parity, validation and 65,000-track benchmark](evidence/query-parity.md).
- **Home previews (M4.2; P03, P04):** [cache, dates, eligibility and verification](evidence/home-rails.md).
- **Home rails and sections (M4.3c; P03, P04, P06):** [Refresh controls, paginated View all and verification](evidence/home-rails.md). Physical iPhone and Sonos acceptance remains open.
- **Mixes, rediscovery and Home editor (M5.1–M5.3; P04, P07, P08, P09):** [Mix builder, shuffle modes, queue bounds and Home editing evidence](evidence/mixes-and-home.md). Heavy rotation and Deep cuts remain explicitly deferred.
- **History and enrichment (M6.1–M6.3; P12, P13):** [Opt-in local history import, playback observation, release dates and verification](evidence/history-and-enrichment.md). Live personal Last.fm/MusicBrainz runs and physical hardware remain open.
- **Queue and rooms (M7.1–M7.2; P09, P10, P11):** [Simulator queue mutations, grouping, room controls and durable session context](evidence/queue-and-rooms.md). Owner confirms current iPhone/Sonos playback and queue behavior; detailed physical capability evidence remains open.
- **Portable backup (M8.1; P14, P15):** [Local export/import archive behavior and verification](evidence/portable-backup.md). No physical-device or cross-household restore validation is claimed.

## Release/install strategy
Develop using Expo development build and physical iPhone, not Expo Go alone. Owner chooses Apple signing: free personal team profiles expire after 7 days; paid developer membership enables longer-lived distribution options but TestFlight builds expire after 90 days. Evaluate registered-device/ad hoc or App Store route with current provisioning and review requirements; no promise of permanent sideload. Choose signing before full build, no automatic enrollment/cost. Local Xcode builds preferred for first spike; EAS optional build service only (not runtime). Standalone release must not depend on Metro. Android signed APK for private install or store later; protect signing keys. Cross-device export/restore not sync. Production app has no server, no Cloudflare/Coolify deploy. App update includes migration, validated pre-upgrade backup, preservation of bundle/application ID; rollback may require compatible backup, no blind downgrade. Native module changes require native rebuild. Do not silently use OTA services; if later enabled document signing, policy and rollback.

## Release gate checklist
- [ ] M0 signed off with actual iPhone evidence and permitted access; capability limitations accepted.
- [ ] Six default sections, search, favourites, smart playlists, home editing and shuffle journeys pass.
- [ ] Complete album plays in correct room and order; external controls and queue changes reflected; lock/force quit continues queued playback. Owner-reported G3–G5/G7 smoke results are recorded, but detailed criteria remain open.
- [ ] Permission denial/regrant, offline/resume, failed import, unknown command outcomes and no silent target switch verified.
- [ ] Export/restore, cache rebuild, database migration and corrupt recovery verified.
- [ ] Dark/light, VoiceOver, large text, reduced motion and performance on reference device verified.
- [ ] Signed standalone update retains data; installation limitations documented.
- [ ] No telemetry, credentials leaks, unsupported interfaces or unnecessary permissions; source terms reviewed.
- [ ] Android physical checks only if Android becomes a target; current scope is iPhone only.

Post-MVP: immersive artwork mode, collection insights, Swinsian import, optional outgoing scrobble, cross-device transfer improvements, foreground endless mixes. Continuous background monitoring or replenishment requires a fresh feasibility/architecture decision, not a hidden background service.
