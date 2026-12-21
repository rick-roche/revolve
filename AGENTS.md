# Revolve agent guidance

## Mission and authority

Build the product described in `README.md` and `docs/`. The accepted A+ Native architecture and accepted ADRs take precedence over implementation convenience and older proposals. If requirements conflict, record the conflict and use the narrower safe interpretation; ask the owner only when a decision changes scope or feasibility.

Never silently add a backend, streaming provider, music scanner, audio engine, or alternative Sonos integration. The owner-approved local UPnP route is for personal use only; it is not Sonos authorization or public-distribution clearance. Do not bypass Sonos security, restricted interfaces, or platform entitlements.

## Evidence and claims

- Keep owner-reported physical-phone results, host probes, simulator tests, and signed-device evidence distinct.
- Do not claim simulator or host results as physical-device validation. Do not claim automatic reconnect: the owner reports that after restart they must tap **Connect** before Now Playing synchronizes.
- Check the current G0–G11 status and limitations in `docs/evidence/M0-report.md` and `docs/00-feasibility.md` before describing acceptance. Do not infer missing test dates, device/build details, artifacts, or subcriteria.
- Hardware-dependent claims require actual physical-device evidence. Report exact commands and outcomes; never fabricate test output.

## Engineering constraints

- TypeScript strict; validate external inputs; use parameterized SQL and test migrations/transactions. Avoid unjustified `any`, unsafe casts, swallowed exceptions, unbounded retries, and skipped tests.
- Domain code must not import React, Expo, native SDKs, networking, or SQLite. UI must not call Sonos directly. Inject clock, RNG, and provider dependencies where needed.
- No secrets in the repository, logs, fixtures, or client bundles. Store mobile credentials only in OS secure storage; bundled static secrets are not secrets. No production data in CI.
- No telemetry by default, artificial background audio, persistent background service, broad network security exceptions, raw user SQL, or modifications to music files.
- Preserve public contracts and persisted formats unless explicitly authorized. Prefer the smallest complete change consistent with established architecture; avoid unrelated refactors and speculative abstractions.

## Work and verification

- Make one reviewable change at a time. Establish its outcome, constraints, acceptance criteria, and relevant requirements before implementation.
- For behavior changes, add or update focused tests; use real database behavior where appropriate. Reproduce reported bugs through the real entry point when practical.
- Run the checks relevant to the change, then inspect their outcomes. Treat relevant lint, type, test, and build failures as failures; do not weaken tests to hide them.
- Audit correctness, security, accessibility, performance, and architecture. Update documentation and traceability when behavior or evidence changes.
- Report what changed, exact checks and outcomes, remaining risks, and any hardware evidence still needed.
- Do not autonomously spend money, enroll accounts, or distribute publicly. Do not claim a simulator is hardware validation.
