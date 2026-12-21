# revolve.
*Rediscover your collection.*

**Specification v1.0 — 17 December 2026 | A+ Native | private-use iPhone first; Android unvalidated**

Revolve is a beautiful, album-first controller for the digital music collection already indexed by Sonos. It makes choosing music enjoyable: a personal discovery home, smart playlists, meaningful shuffle, forgotten favourites and beautiful playback controls. Sonos plays the audio; Revolve runs entirely on the phone.

The repository now contains an implemented native app and simulator-tested product slices. See the [delivery backlog](docs/10-delivery.md) and linked [evidence reports](docs/evidence/) for implementation and verification boundaries. The [M0 report](docs/evidence/M0-report.md) records host probes, owner-reported physical checks, and signed-device checks separately. M0 remains incomplete: partial smoke checks do not close the mandatory real-device gates.

## Start here
1. Read [AGENTS.md](AGENTS.md), then [product](docs/01-product.md) and [architecture](docs/04-architecture.md).
2. Read the current [M0 feasibility record](docs/00-feasibility.md) and [ADR-005](docs/adr/0005-sonos-local-upnp-adapter.md): local UPnP is an owner-approved personal-use choice, not vendor authorization or public-distribution clearance.
3. Use the [delivery backlog](docs/10-delivery.md) and linked evidence for implementation and acceptance status. Simulator and host probes do not establish signed-device or physical playback acceptance.
4. Use [traceability](docs/11-traceability.md) and [quality](docs/09-quality.md) to verify completion.

## Local quality checks

- `pnpm verify` runs lint, TypeScript, unit, contract, database and component tests.
- `pnpm coverage` runs both coverage suites, checks their baseline thresholds and writes HTML reports to `coverage/unit` and `coverage/components`. CI uploads these reports. The Vitest report covers `src/**/*.ts`; the Jest report covers app routes and `src` TypeScript, including files not exercised by component tests. They overlap and must not be added together. Neither measures native Swift.
- `pnpm knip` reports potentially unused files, dependencies and exports. It currently exits non-zero because the existing findings require review; it is not yet a CI gate. Expo plugins, routes, native module entry points and scripts are configured explicitly. Verify dynamic and platform use before removing anything.

## Specification map
| File | Purpose |
|---|---|
| [00-feasibility](docs/00-feasibility.md) | Sonos permissions, device evidence, gate and decision record |
| [01-product](docs/01-product.md) | Vision, scope, requirements, user journeys |
| [02-ux](docs/02-ux.md) | Screen and interaction specifications |
| [03-design](docs/03-design.md) | Visual system and native layout |
| [04-architecture](docs/04-architecture.md) | Native modules, dependency rules, stack |
| [05-query-engine](docs/05-query-engine.md) | Queries, shuffle, discovery and precise semantics |
| [06-data](docs/06-data.md) | SQLite, identity, sync, enrichment, history |
| [07-playback](docs/07-playback.md) | Queue and room behaviour, lifecycle, errors |
| [08-contracts](docs/08-contracts.md) | Typed interfaces and capability negotiation |
| [09-quality](docs/09-quality.md) | Test strategy, security, performance, CI, DoD |
| [10-delivery](docs/10-delivery.md) | Milestones, atomic tasks, installation and releases |
| [11-traceability](docs/11-traceability.md) | Requirement-to-test and milestone mapping |
| [12-sources](docs/12-sources.md) | Primary-source verification and assumptions |
| [ADRs](docs/adr/README.md) | Accepted direction and provisional engineering defaults |
| [Bootstrap prompt](BOOTSTRAP.md) | First agent instruction |
| [contracts](contracts/) | Illustrative JSON schema, fixtures and TypeScript ports |

## Decisions
**Accepted direction:** name Revolve; A+ Native; local Sonos library only; no Music Assistant; native iOS/Android, iPhone first; one on-device SQLite store; six default home sections; one query engine; album-first; artwork-led; Sonos remains authoritative for playback and library; Last.fm history and optional MusicBrainz release metadata; no music filesystem access.

**Proposed defaults:** React Native/Expo development builds, token-based styling, 90-day rediscovery cutoff, 12 home items, bounded queues, 1 GB artwork cache, exact rule/identity policies in this package. These refine earlier discussions, and may be revised by ADR if evidence warrants. No production server, PWA, Coolify, Cloudflare, Docker, or GHCR is required. Existing infrastructure can remain unrelated to Revolve.

**Release gates remain open:** G1 physical permission/discovery/reconnect, G3 audible ordered playback, G4 full queue acceptance, G5 state/error acceptance, G6 reliable multidisc ordering, G7 playback continuity after force-quit, G8 physical capability matrix, G10 Android, and G11 signed update/data preservation. G0 is accepted only as the owner's private-use decision in ADR-005; it does not establish Sonos endorsement or public rights. See [feasibility](docs/00-feasibility.md) for exact evidence and limitations. No public distribution or alternative architecture is authorized.
