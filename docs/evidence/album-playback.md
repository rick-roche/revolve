# Album playback — M3.2 simulator slice

Requirements: P09, P11.

- Queue preflight requires a verified complete album, validates availability against the album, and preserves ordered tracks through the selected starting point and subsequent discs. Plans are capped at 250 tracks.
- Execution requires an explicitly selected solo room and a fresh match for its observed queue revision. The simulator checks membership, queue revision and playback state at dispatch. External or unknown active playback and unidentifiable queued tracks cannot be replaced by this slice.
- A successful command must read back the ordered queue, current first occurrence and first local playing track. Uncertain or partial outcomes trigger readback and never trigger another mutation or restoration.
- `pnpm verify` covers the planner and simulator-backed execution, including a stale queue, topology and external playback races, overlapping commands, and lost or partial responses.

Physical acceptance is open: audible multi-disc order, real coordinator and queue behavior, and continued playback with the phone locked or the app force-quit require an authorized device run.
