# Requirements traceability

Implementation and automated-test status are not hardware acceptance. Real-system gates and evidence provenance are maintained in [M0 feasibility](00-feasibility.md) and its dated [evidence report](evidence/M0-report.md); see [ADR-005](adr/0005-sonos-local-upnp-adapter.md) for the private-use boundary. Owner-reported checks, host probes, simulator results, and signed-device evidence must remain distinct. Do not mark a gated criterion complete from implementation or simulator evidence alone.

| Requirement | Spec | Tasks | Acceptance test IDs / evidence |
|---|---|---|---|
| P01 native/no server | 04,00,10 | M0.1–2,M1.1,M9.1–2 | T01 signed standalone, T02 no runtime server ([unsigned simulator smoke](evidence/ios-native-build-smoke.md#native-tabs-and-search-build); final signed artifact not run), T03 permissions; gated |
| P02 catalogue/cached | 06,00 | M0.3,M2.1–2 | T04 pagination/completeness, T05 offline cache; gated |
| P03 six rails | 05,02 | M4.2–3,M6.2 | T06 default order, T07 date unknown, T08 history unavailable |
| P04 custom home | 02,05 | M4.3,M5.3 | T09 reorder/hide/pin/refresh, T10 stable seed/View all |
| P05 browse/search | 02,06 | M2.4–5 | T11 album/artist/genre/track journeys including Search type filtering and result-to-detail routing; [cached Favourites detail navigation](../tests/component/library-explorer.test.tsx) covered in mounted tests at `a670af7`, and the cached Playlists shortcut and paging through playlist titles are covered at `1bab4f9` (see P08). Full journeys still open. T12 FTS diacritics/punctuation |
| P06 detail/favourites | 02,06 | M2.4,M4.3 | T13 multidisc order. T14 favourite persistence; partial automated coverage at `a670af7`: [mounted Library](../tests/component/library-explorer.test.tsx) covers paging, removal, unavailable/empty states and retry; [host SQLite](../src/database/__tests__/cached-library.test.ts) covers album/artist/track listing, persistence across database close/reopen, and unavailable identities after refresh. App relaunch on a physical device remains unverified. |
| P07 query engine | 05,08 | M4.1,M5.1,3 | T15 reference evaluator parity, T16 invalid/SQL injection, T17 nulls/dates/pagination |
| P08 playlists/mixes | 05,06 | M5.1,3 | T18 static ordering/duplicates, T19 smart dynamic/pin. Partial cached Library coverage at `1bab4f9`: [mounted Library](../tests/component/LibraryRoute.test.tsx) covers the shortcut count, read-only static/smart titles, empty/error states, retry, paging beyond 50 and navigation to cached Mixes. [Host SQLite](../src/database/__tests__/playlists.test.ts) covers summary counts and stable paging; separate tests in that file cover static order/duplicates through editing and reopening, and smart query persistence, validation and pinning. Playlist member browsing, smart result evaluation and native visual acceptance were not validated by this Library slice. |
| P09 playback modes | 05,07 | M0.4,M3.2,M5.2,M7.1 | T20 seeded permutation, T21 complete albums/caps, T22 play next/append, T23 empty selection no command; gated |
| P10 controls/rooms | 07,02 | M3.1,3,M7.1–2 | T24 actual state, T25 target/group/volume, T26 queue edit; gated |
| P11 coexistence | 07,00 | M0.4,M3.1–2,M7.2 | T27 external edits, T28 lock/quit, T29 timeout/unknown/partial, T30 no target switch; gated |
| P12 history | 06 | M6.1–2 | T31 repeated import (local tests: `src/database/__tests__/cached-library.test.ts`, `src/database/__tests__/history-import.test.ts`; live/native subcriteria not run), T32 dedup/ambiguous, T33 observed play and group attribution; [Last.fm window evidence](evidence/history-and-enrichment.md#verification-and-remaining-evidence) covers the synthetic coordinator only |
| P13 release dates | 05,06 | M0.3,M6.3 | T34 precision/edition, T35 rate-limit/retry client tests (`src/database/__tests__/enrichment.test.ts`; synthetic responses only, live/UI subcriteria not run), T36 known date sort |
| P14 identity/sync | 06 | M1.3,M2.2–3,M8.1 | T37 staged rollback, T38 move/rename/tombstone, T39 rebuild preserves data |
| P15 backup/security | 06,09,10 | M8.1–2,M9.1 | T40 archive and restore-flow tests (`src/database/__tests__/portable-backup.test.ts`, `src/application/__tests__/personal-restore.test.ts`; native restore/upgrade not run), T41 credential/redaction/security, T42 reset/recovery |
| P16 design/accessibility | 02,03,09 | M1.2,M8.3,M9.2 | T43 visual screenshots ([Home and Settings](evidence/ios-native-build-smoke.md#integrated-home-settings-and-demo-link-rendering), [rejected demo links](evidence/ios-native-build-smoke.md#rejected-demo-link-appearance-rerun); partial simulator evidence), T44 accessibility, T45 65k performance, T46 Android device |
| P17 settings/health | 02,06 | M8.2 | T47 status/sync/retry/coverage ([Settings link rendering only](evidence/ios-native-build-smoke.md#integrated-home-settings-and-demo-link-rendering); navigation and sync not run in simulator), T48 diagnostics redaction |

## Real-system gate status

The current G0–G11 status is in [M0 feasibility](00-feasibility.md#capability-matrix-status-updated-2026-12-19), with details and provenance in [M0 report](evidence/M0-report.md). The personal-use decision for G0 is not vendor authorization or public distribution clearance. Physical acceptance remains incomplete; the summary is not a substitute for the per-test evidence below.

## Evidence format
For each test ID record test path or manual script, revision/commit, device/OS/firmware if relevant, fixture size, expected/actual, PASS/FAIL/NOT RUN and artifact path. For performance include sample counts and p95; for screenshots include device/theme/state; for failures record issue and decision. Real Sonos gate evidence in `docs/evidence/M0-report.md`.
