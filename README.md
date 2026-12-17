# revolve.
*Rediscover your collection.*

**Specification v1.0 — 17 December 2026 | A+ Native | iPhone first, Android supported**

Revolve is a beautiful, album-first controller for the digital music collection already indexed by Sonos. It makes choosing music enjoyable: a personal discovery home, smart playlists, meaningful shuffle, forgotten favourites and beautiful playback controls. Sonos plays the audio; Revolve runs entirely on the phone.

This is a specification package, not an implemented application. No live hardware integration, credentials, builds, or benchmarks have been verified. M0 is a blocking feasibility gate for a real Sonos integration.

## Start here
1. Read [AGENTS.md](AGENTS.md), then [product](docs/01-product.md) and [architecture](docs/04-architecture.md).
2. Execute only [M0 feasibility](docs/00-feasibility.md) first; record evidence and stop for the owner's decision if a required capability is blocked.
3. Use [delivery backlog](docs/10-delivery.md) for subsequent small, independently verified slices. Simulator-only work may proceed if explicitly authorised, but does not establish real-device viability.
4. Use [traceability](docs/11-traceability.md) and [quality](docs/09-quality.md) to verify completion.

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

**Blocked:** supported/authorised Sonos local catalogue and queue/control access; actual metadata and ordering; Apple/Android permissions and signing; queue limits. Do not treat these as solved. No alternative server or music scanner without owner approval.
