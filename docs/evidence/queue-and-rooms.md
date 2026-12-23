# Queue and rooms evidence (M7.1–M7.2; P09, P10, P11)

The playback demo uses the local simulator only; it does not connect to Sonos hardware.

## M7.1 — Queue management

The demo queue UI supports adding sample tracks, Play next with an explicit append/play-now choice when no current track exists, moving and removing confirmed queue occurrences, and clearing only after confirmation naming the target room. Queue mutation uses the observed coordinator and queue revision. Conflicts and unknown outcomes are reconciled and require refresh before further action; unknown commands are never retried. Save queue reports external/unresolvable items before allowing them to be dropped from the saved static playlist. Saved playlists include resolvable local tracks only.

## M7.2 — Rooms and context

The demo supports read-only room observation/selection, grouping and ungrouping with an interruption confirmation when another playing room would be affected, and group/per-room volume and mute controls. Playback source is labelled as local, external, TV, or unknown. Listening session context is stored locally: active sessions are reconciled against observed queue fingerprints and source; external/TV playback and externally modified queues invalidate album-order guarantees.

Owner-reported physical update (23 December 2026): the owner confirms the previously discussed playback/queue behavior on the current iPhone build and Sonos setup. No itemized results or artifacts were supplied for each queue-edit, grouping, or per-room volume operation. Simulator evidence remains distinct from this report; detailed physical capability acceptance remains open.
