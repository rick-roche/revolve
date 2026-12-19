# First coding agent prompt

Read README.md, AGENTS.md, docs/00-feasibility.md, docs/04-architecture.md, docs/12-sources.md, docs/10-delivery.md and accepted ADRs. This repository contains an implemented native app; do not treat it as greenfield.

The current M0 evidence and decision are in `docs/evidence/M0-report.md` and [ADR-005](docs/adr/0005-sonos-local-upnp-adapter.md). The owner approved local UPnP for personal home use only; this is not Sonos authorization, public distribution clearance, or completion of M0. Do not widen that boundary, disable speaker security, or claim a simulator/host probe as physical-device evidence. Check each G0–G11 status and provenance in the report before changing implementation or describing acceptance. Keep owner-reported results, host probes, simulator execution, and signed-device proof distinct. If a prerequisite remains blocked, update its exact status and reproducible next step without weakening a gate.

Return a concise report: implementation versus acceptance, evidence provenance, PASS/PARTIAL/FAIL/NOT RUN for each capability, blockers, and recommended next action. No gate may be marked complete from implementation or simulator evidence alone. Do not invent success.
