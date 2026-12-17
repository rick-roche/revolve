# AGENTS.md — Revolve engineering contract

## Mission and precedence
Build the product described in README and docs. The latest accepted A+ Native architecture supersedes all earlier PWA/server proposals. Product requirements and accepted ADRs outrank implementation convenience. If documents conflict, record the conflict and use the narrower safe interpretation; ask the owner only for decisions that alter scope or feasibility. Never silently add a backend, streaming provider, music scanner or audio engine.

## First task
M0 only: read docs/00-feasibility.md and primary sources; establish a permissible integration before touching real Sonos APIs. Do not bypass Sonos security, restricted interfaces or platform entitlements. If access cannot be established, mark BLOCKED and deliver evidence. Do not claim a simulator is hardware validation. No autonomous spend, account enrollment, real speaker actions or public distribution without owner permission.

## Work loop
- Select one backlog task and its requirement IDs. State intended change, acceptance tests and dependencies.
- Write failing behavioural tests where practical; implement the smallest vertical slice; run tests and inspect outcomes.
- Audit for correctness, security, accessibility, performance and architecture; fix findings; rerun verification.
- Report exact commands, outcomes, screenshots for UI, remaining risk, and next task. Do not fabricate test output.
- One reviewable change at a time. Keep main deployable/buildable. No unrelated refactors or speculative abstractions.

## Non-negotiable standards
TypeScript strict; validated external inputs; parameterised SQL; migrations and transaction tests; no unjustified any, unsafe casts, swallowed exceptions, unbounded retries or skipped tests. Domain must not import React, Expo, native SDKs, network or SQLite. UI never calls Sonos directly. Inject clock, RNG and provider dependencies. Prefer pure functions and test real database behaviour. No secrets in repo, logs, fixtures or client bundles. Mobile credentials in OS secure storage only; static bundled secrets are not secret. No production data in CI. No telemetry by default. No artificial background audio, persistent background service or broad network security exceptions. No raw user SQL. No modifications to music files.

## Definition of done
Acceptance criteria satisfied; unit/property/integration/contract tests as appropriate; lint/type checks/build passing; failure/loading/empty/offline states; accessible controls; mobile screenshots reviewed; no regressions; migration and privacy impacts addressed; docs and traceability updated; evidence attached. Hardware-dependent claims require actual physical device evidence. A failed test is not a reason to weaken the test.

## Suggested commands (establish in M1)
`pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:contracts`, `pnpm test:db`, `pnpm test:e2e`, `pnpm verify`. Exact scripts are not implemented in this package. Record compatible tooling choices and pinned versions when bootstrapping. Use CI to enforce boundaries and checks, not just prose.
