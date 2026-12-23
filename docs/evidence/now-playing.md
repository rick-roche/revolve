# Now Playing — M3.3 simulator slice

Requirements: P10, P16.

- Home → **Open playback demo** → select a room → **Open Now Playing** shows the simulator target, current track, playback status, queue size, position, and volume.
- Play/pause, previous/next, seek forward, and volume are gated by the confirmed room, target capability, playback context, and applicable bounds. Transport controls require a confirmed local track. Pending and uncertain commands cannot be sent again automatically.
- Controls recheck playback before dispatch. The simulator rejects intervening changes, and the application verifies the requested result on readback. An uncertain result requires a manual refresh.
- `pnpm verify` passed: lint, typecheck, 128 tests, and dedicated reruns of 13 contract and 27 database tests.

The Now Playing XCTest journey covers pause/resume, both skip directions, the disabled Previous control at the first track, seek readback, and volume up/down readback. The iPhone 18 Pro simulator (iOS 27.3) Release run `RevolveNowPlayingRelease.xcresult` passed this journey and four playback/library regressions. Its attachments contain screenshots at the start of the album and after skip, seek, and volume changes.

Owner-reported physical update (23 December 2026): the owner confirms the previously discussed playback/queue behavior and connection/restart checks on the current iPhone build and Sonos setup. Earlier reports specify tapping Connect after restart before Now Playing synchronizes; automatic reconnect is not claimed. No build identifier or per-capability artifacts were supplied, so detailed physical control acceptance remains open.
