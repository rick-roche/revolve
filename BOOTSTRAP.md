# First coding agent prompt

Read README.md, AGENTS.md, docs/00-feasibility.md, docs/04-architecture.md, docs/12-sources.md, docs/10-delivery.md and accepted ADRs. This repository contains an implemented native app; do not treat it as greenfield.

The current M0 evidence and decision are in `docs/evidence/M0-report.md` and [ADR-005](docs/adr/0005-sonos-local-upnp-adapter.md). The owner approved local UPnP for personal home use only; this is not Sonos authorization or public distribution clearance. The owner reports G1–G5, G8–G9, and G11 working; G7 requires manually tapping Connect after restart before Now Playing synchronizes. G6 remains partial and G10 was not run. These reports have no supplied date, device/build details, or artifacts; preserve that uncertainty and each detailed subcriterion. Do not widen the integration boundary, disable speaker security, or claim a simulator/host probe as physical-device evidence. Keep owner reports, host probes, simulator execution, and signed-device proof distinct.

Return a concise report: implementation versus acceptance, evidence provenance, PASS/PARTIAL/FAIL/NOT RUN for each capability, blockers, and recommended next action. Do not mark a gate complete from implementation or simulator evidence alone, and do not invent success.
