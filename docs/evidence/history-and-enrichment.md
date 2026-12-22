# History and enrichment (M6)

## M6.1 — Last.fm read-only history (P12)

Portable JSON/CSV history parsing and local import use the existing history import path, which records match/unmatched outcomes and supports idempotent event keys. The screen wires a persisted opt-in preference, OS SecureStore credentials (never SQLite/backups), and durable Last.fm sync using bounded windows, in-memory continuation, and foreground-suspension cancellation. Portable paste import remains available. Opening the screen makes no provider request.

## M6.2 — Listening stats and observation (P03, P12)

Canonical listening statistics and foreground observation/attribution are provided by the local library. The screen describes foreground-only observation and requires explicit room attribution; it does not install a background service.

## M6.3 — Release dates (P13)

The screen wires a persisted MusicBrainz opt-in, live enrichment progress, coverage and pending-count refresh, cancellation including foreground suspension, and local manual overrides. Enrichment uses the shared globally rate-limited client (compliant User-Agent, at most one request/second, abortable sleep). Only artist and album titles are sent. Opening the screen performs no provider request.

## Verification and remaining evidence

Portable history repeated-import behavior is covered by `src/database/__tests__/cached-library.test.ts` and `src/database/__tests__/history-import.test.ts`. These deterministic tests are not live provider evidence. Live personal Last.fm and MusicBrainz provider runs and physical-device hardware verification: **NOT RUN**.

Last.fm window coordination at `a34eba8`: **PASS — 14 focused tests** (`pnpm exec vitest run src/providers/lastfm/__tests__/sync-window.test.ts src/database/__tests__/history-import.test.ts`). Synthetic pages exercise a fixed upper timestamp, bounded work and in-memory continuation, cancellation, occurrence keys and rejection of inconsistent pagination. The UI now invokes the durable sync service; live incremental sync remains **NOT RUN**.

MusicBrainz pacing and retry behavior is covered by `src/database/__tests__/enrichment.test.ts` (consecutive and concurrent request spacing, 429/Retry-After handling, bounded retries and abort behavior using synthetic responses and a controlled clock). This establishes client behavior under test, not service acceptance, live provider availability, or foreground UI acceptance. Live MusicBrainz run: **NOT RUN**.

Integrated verification for this wiring: `env -u REVOLVE_BENCHMARK pnpm verify` — **PASS** (lint, typecheck, route type generation, 60 main Vitest files / 384 tests, 1 contract file / 13 tests, 16 database files / 103 tests, 17 component suites / 178 tests). Live personal Last.fm/MusicBrainz runs and physical-device hardware verification remain **NOT RUN**; local tests are not provider or hardware evidence.
