# Offline library — product milestone 1

Backlog: M2.1–M2.5. Requirements: P01, P02, P05, P06, P14, P16.

| Backlog | Evidence |
|---|---|
| M2.1 | The offline library shows the configured Sonos target and explains Local Network access. Opening it does not connect. Import and artwork downloads are explicit actions. The provider was tested with synthetic transport responses. |
| M2.2 | Pagination checks reject an incomplete or changing catalogue. A failed or cancelled import leaves the last published SQLite revision available. Source addition dates remain separate from first-seen dates. |
| M2.3 | Real SQLite tests cover stable IDs, moves, removals and reappearance, including ambiguous album matches. |
| M2.4 | Cached album detail keeps provider order and displays available disc and track numbers. Artwork uses a bounded on-device cache and an accessible placeholder. |
| M2.5 | Cached albums, artists, genres and tracks support local browsing and grouped FTS search. Demo genre filters are verified; Sonos genre relationships are excluded until canonical album mapping is verified. |

## Verification

- `pnpm verify`: lint and typecheck passed; 95 tests passed, including 13 contract and 27 database tests, which also passed in their dedicated runs.
- Target: iPhone 18 Pro simulator, iOS 27.3, Xcode 27.3. After `pnpm exec expo prebuild --platform ios --clean`, the scene-enabled iOS Release build passed `RevolveCheck.testOfflineLibrary` (`RevolveOfflineLibraryDurable.xcresult`): open the empty Sonos cache, switch to demo, browse the 24-track album, filter by genre, search, then terminate and reopen the app. The result bundle includes screenshots of the import screen, cached albums, multidisc album and search.
- `RevolveCheck.testLibraryDeepLink` reproduced a cold-launch failure in `RevolveLinkBaseline.xcresult`. The Release build with scene URL forwarding passed cold and warm `revolve:///library` opens in `RevolveSceneAndPlayback.xcresult`. The app has no associated domain configured, so HTTPS universal links were not exercised.

## Outstanding physical acceptance

No speaker was contacted during milestone verification. A fresh standalone build on the physical iPhone still needs catalogue import, browsing offline, and Local Network permission/reconnect acceptance. Audible album order and continued playback through force-quit remain open under the [M0 hardware gates](M0-report.md). The simulator is not hardware evidence.
