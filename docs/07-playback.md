# Playback, rooms and queues

Sonos is authoritative for playback, volume, source, groups and queue. Revolve is an additional controller. No audio engine, no competing active queue or remote access. Keep local snapshot only for display and reconciliation, label stale. A listening session stores context (origin query, seed, target, fingerprint), not authoritative queue. External playback metadata/TV shown if available; never added to library.

## Command semantics
| Action | Semantics |
|---|---|
| Play now / shuffle | Generate ordered plan, preflight availability and explicit target, replace queue and start at first item; disable native shuffle when necessary/possible |
| Play from here | Starting at selected ordered track, play remaining eligible collection order |
| Play next | Insert after current track (if no current, append or start only after explicit user choice) |
| Add to queue | Append without interrupting current playback |
| Pause/resume/seek/skip | Apply to selected group coordinator; seek only on seekable source; clamp to duration |
| Repeat / native shuffle | Reflect supported state; native shuffle during album mode explicitly relinquishes album order |
| Reorder/remove | Apply to confirmed occurrence IDs/index+revision, never track ID alone; album-block reorder only complete upcoming blocks |
| Clear queue | Confirm; provider-specific current-track consequences shown |
| Save queue | Static playlist of resolvable local entries in actual order; report unresolvable external items before save |
| Select room | Observe target state, never move playback or change grouping |
| Group / ungroup | Explicit action, anchor coordinator/session shown; confirmation if interrupts another active group |
| Volume / mute | Target group or individual room, 0–100, debounce slider with final explicit value, no unsolicited writes |

## Execution
Unique command ID, expected target/group and queue version/fingerprint for mutations, re-read before mutation, serialise Revolve commands per affected group, re-resolve coordinator, reject stale target (never silently route to default). Preflight all playable references and provider limits before destructive action. If external active/unknown session would be replaced, confirm showing actual target and impact. No unnecessary confirmation for known ordinary Play album. Partial failures stop further mutations and reconcile actual state; never automatically restore stale queue over external edits. Provider fingerprints are best-effort conflict detection, not atomic compare-and-swap. Unknown outcomes reconcile; never blindly retry append/next/replace; idempotent retry only when safe and target verified. No command replay after reconnect/app relaunch. Confirm state with provider, do not equate transport success to playback. UI pending → confirmed / failed / unknown. If command status unknown, display current confirmed state or stale, provide refresh.

## State and lifecycle
Playing/paused/stopped/transitioning/unavailable/reconnecting/unknown. Foreground observe supported events, fallback adaptive polling (proposed 2–5s during active Now Playing, slower elsewhere; backoff on failures; validate energy and vendor limits). Progress interpolated from confirmed monotonic observation time while playing; reset on seek/state revision. App suspend cancels polling/native subscription when required; reopen refreshes topology and queue before commands. App closure never interrupts Sonos queued playback if verified. No promise of lock-screen control, background monitor or continuous replenishment. Optional foreground “generate another mix”; prequeue bounded long sessions as specified in query engine. Native OS background tasks best-effort only.

External queue changes: update actual state; if fingerprint changes unexpectedly, mark session external/modified and stop any managed behaviour. Album grouped display only if verified contiguous track order, otherwise flat. Selecting room shows its actual state; missing room prompts user, no automatic fallback. Show room/group names in every destructive command context. No remote commands on cellular or untrusted network.

## Acceptance
Hardware: play correct target, ordered multi-disc album, pause/resume/skip/seek where supported, append and insert no unintended interruption, external volume/group/queue changes reflected, phone lock and force quit do not stop queued playback, app resumes without replay, network timeout and partial mutation safe. Simulator: duplicate command, target removed, coordinator changed during command, external replacement, queue conflict, permission revoked, unavailable track, nonlocal source, incomplete album, repeated track occurrence, unsupported capability. No background promise in test criteria.
