# History and enrichment (M6)

## M6.1 — Last.fm read-only history (P12)

Portable JSON/CSV history parsing and local import use the existing history import path, which records match/unmatched outcomes and supports idempotent event keys. The History & enrichment screen exposes explicit opt-in controls and paste-based import; no credentials are requested or stored. Imports remain local.

## M6.2 — Listening stats and observation (P03, P12)

Canonical listening statistics and foreground observation/attribution are provided by the local library. The screen describes foreground-only observation and requires explicit room attribution; it does not install a background service.

## M6.3 — Release dates (P13)

The screen presents local release-date coverage, an opt-in MusicBrainz control, and manual date overrides. Opening the screen performs no provider request; overrides are local. Existing enrichment code owns provider rate limits, precision and provenance.

## Verification and remaining evidence

Run `NO_COLOR=1 pnpm verify && git diff --check` and `pnpm exec expo export --platform ios --output-dir /private/var/folders/c5/j425fjqd65957k6kprvdd8xc0000gn/T/opencode/revolve-m63-export` for implementation verification. Live personal Last.fm and MusicBrainz runs remain open, as does physical hardware verification. Simulator/local-cache evidence is not hardware evidence.
