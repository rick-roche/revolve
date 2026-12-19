# Query parity — M4.1

Requirement: P07 (T15, T16, T17). All inputs are synthetic.

- T15: `src/database/__tests__/query-parity.test.ts` compares SQLite results with an independent album evaluator across 100 generated cases plus explicit examples. It covers nested ALL/ANY, title matching, counts, favourites, release years, stable order and paginated limits. `query-artist-credits.test.ts` adds 100 independent comparisons for track and artist genre and credit filters. Golden vectors verify that two seeds produce the expected order for stable IDs.
- T16: `src/database/__tests__/query-validation.test.ts` exercises malformed trees, bounds and unsupported combinations. `query-executor.test.ts` executes queries with arbitrary user text against SQLite and verifies literal wildcard matching.
- T17: `src/database/__tests__/query-executor.test.ts` covers unknown metadata, inherited partial dates, rolling UTC cutoffs, album duration, stale cursors and pagination without Node's `Buffer`. It also verifies folded titles after upgrading an existing catalogue. A query limit caps the full result set; total count remains the count before pagination and limits.

Seeded SQL rank multiplies the FNV-1a hash of the full stable ID's UTF-16 code units by a seed-derived positive integer and reduces modulo 4,294,967,291. Stable ID breaks ties.

Run `pnpm benchmark:query` to reproduce the deterministic 65,000-track release-year-range plus addition-date-sort query, returning a page of 50. It performs one warmup followed by 30 measured samples and reports p95. This command is a desktop Node/SQLite benchmark only, not a physical-device pass. It invokes the existing query-executor test and does not change ordinary `pnpm test` behavior. Treat any machine result as transient unless recorded with complete environment metadata.

Verification: `pnpm verify` passed lint, typecheck, 146 tests, and dedicated reruns of 13 contract and 45 database tests. `pnpm exec expo export --platform ios` bundled the current app successfully.
