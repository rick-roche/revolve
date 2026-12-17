# First coding agent prompt

Read README.md, AGENTS.md, docs/00-feasibility.md, docs/04-architecture.md, docs/12-sources.md and accepted ADRs. This is a greenfield native mobile app, not a PWA or server. Do not implement the full app or scaffold production integrations yet.

Execute M0 in order. Verify current vendor terms, available sanctioned Sonos interfaces and eligibility. Produce `docs/evidence/M0-report.md` with links, dates, capability matrix, assumptions, exact tests and observed outcomes. If a permitted route exists, propose the smallest Expo development-build spike with physical iPhone testing, safe read-only catalogue inspection first, then owner-authorised playback in an explicitly selected room. Record Apple signing/entitlement requirements and Android portability. Never use undocumented UPnP under a developer agreement that forbids it or disable speaker security. If blocked, stop and report options, without changing architecture. If physical access is unavailable, give the owner reproducible test steps and mark results NOT RUN. Do not proceed to real adapter implementation without approval of the gate.

Return a concise report: findings, evidence, PASS/FAIL/NOT RUN for each required capability, blockers, and recommended next action. Simulator-only development is a separate explicit decision. Do not invent success.
