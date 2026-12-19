# History and enrichment (M6)

## M6.1 — Last.fm read-only history (P12)

Portable JSON/CSV history parsing and local import use the existing history import path, which records match/unmatched outcomes and supports idempotent event keys. The History & enrichment screen exposes explicit opt-in controls and paste-based import; no credentials are requested or stored. Imports remain local.

## M6.2 — Listening stats and observation (P03, P12)

Canonical listening statistics and foreground observation/attribution are provided by the local library. The screen describes foreground-only observation and requires explicit room attribution; it does not install a background service.

## M6.3 — Release dates (P13)

The screen presents local release-date coverage, an opt-in MusicBrainz control, and manual date overrides. Opening the screen performs no provider request; overrides are local. Existing enrichment code owns provider rate limits, precision and provenance.

## Verification and remaining evidence

Portable history repeated-import behavior is covered by `src/database/__tests__/cached-library.test.ts` (application-level repeat import) and `src/database/__tests__/history-import.test.ts` (SQLite-backed resume after a failed page and idempotent event reimport). These are deterministic local tests, not a live Last.fm account run. Live personal Last.fm import and credential/foreground acceptance: **NOT RUN**.

Last.fm window coordination at `a34eba8`: **PASS — 14 focused tests** (`pnpm exec vitest run src/providers/lastfm/__tests__/sync-window.test.ts src/database/__tests__/history-import.test.ts`). Synthetic pages exercise a fixed upper timestamp, bounded work and in-memory continuation, cancellation, occurrence keys and rejection of inconsistent pagination. The coordinator is not wired to the screen or durable storage. Coherent page metadata does not prove a stable provider snapshot; durable advancement and live incremental sync remain **NOT RUN**.

MusicBrainz pacing and retry behavior is covered by `src/database/__tests__/enrichment.test.ts` (consecutive and concurrent request spacing, 429/Retry-After handling, bounded retries and abort behavior using synthetic responses and a controlled clock). This establishes client behavior under test, not service acceptance, live provider availability, or foreground UI acceptance. Live MusicBrainz run: **NOT RUN**.

Integrated verification at `a36bf26`: `env -u REVOLVE_BENCHMARK pnpm verify` passed (251 main, 13 contract, 85 database, 4 component tests). This aggregate result is not proof that every traceability subcriterion is complete. In particular T31 repeated-import coverage does not establish personal Last.fm credentials/live import or all import formats at the native UI seam; T35 pacing/retry tests do not establish live provider acceptance or all failure/UI cases. Physical hardware verification remains open; simulator/local-cache evidence is not hardware evidence.
