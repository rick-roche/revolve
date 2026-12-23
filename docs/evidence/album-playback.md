# Album playback — M3.2 simulator slice

Requirements: P09, P11.

- Home → **Open playback demo** exposes **Play album** and **Play from here** for a synthetic multi-disc album. The controls require an explicit solo-room selection and a confirmed observation. A lifecycle interruption cancels a pending command before dispatch; an unknown outcome requires a fresh playback observation before another attempt.
- Queue preflight requires a verified complete album, validates availability against the album, and preserves ordered tracks through the selected starting point and subsequent discs. Plans are capped at 250 tracks.
- Execution requires an explicitly selected solo room and a fresh match for its observed queue revision. The simulator checks membership, queue revision and playback state at dispatch. External or unknown active playback and unidentifiable queued tracks cannot be replaced by this slice.
- A successful command must read back the ordered queue, current first occurrence and first local playing track. Uncertain or partial outcomes trigger readback and never trigger another mutation or restoration.
- `pnpm verify` covers the planner and simulator-backed execution, including a stale queue, topology and external playback races, overlapping commands, and lost or partial responses.

The iOS Release build passed four XCTest journeys on iPhone 18 Pro simulator, iOS 27.3 (`RevolveGuardedAlbumRelease.xcresult`): guarded album playback, playback status after resume, cold/warm library links, and offline library browsing. The album journey verified disabled playback before room selection, all 24 tracks starting with “First Light,” 23 tracks starting with “Open Window,” and separate queues for Kitchen and Living Room. The result bundle contains reviewed screenshots of both playback states.

Owner-reported physical update (23 December 2026): the owner confirms ordered multidisc playback on the current iPhone build and Sonos setup, using *Essential Ozzy Osbourne* (three discs), as part of the previously discussed playback/queue checks. No build identifier, track-by-track record, or screenshot was supplied. This supplements but does not replace the simulator evidence; detailed real-device artifacts and any unitemized criteria remain open.
