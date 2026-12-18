# Playback status — M3.1 simulator slice

Requirements: P10, P11.

- Home → **Open playback demo** lists synthetic rooms. No room is selected automatically.
- Selecting a room reads playback and queue state from its current coordinator and shows the results in the playback strip. Missing rooms and failed reads require another selection or refresh.
- Foreground playback events and app resume re-read provider state. Suspending the app stops observation and invalidates the displayed status. No commands run on selection, refresh, or resume.
- `src/application/__tests__/playback-status.test.ts` exercises explicit selection, coordinator changes, external queue changes, and missing/offline rooms against the simulator.

`pnpm verify` passed (lint, typecheck, 99 tests, plus dedicated runs of 13 contract and 27 database tests). The iOS Release build passed `RevolveCheck.testPlaybackStatusDemo` on iPhone 18 Pro simulator, iOS 27.3 (`RevolveSceneAndPlaybackRerun.xcresult`): no initial room, explicit Kitchen selection, stopped state and empty queue, and confirmed state after background/resume. The result bundle contains the reviewed playback screenshot. Cold/warm library links and the offline library journey passed in the same run.

The demo has no network connection. Physical Sonos room discovery, reconciliation and hardware acceptance remain open. M3.2 queue execution is a separate task.
