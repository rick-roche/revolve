<div align="center">
  <img src="assets/images/record-mark.svg" alt="Revolve record mark" width="112" height="112" />
  <h1>revolve.</h1>
  <p><strong>Rediscover your collection.</strong></p>
  <p>An album-first music companion for the collection you already have on Sonos.</p>
  <p>
    <a href="https://github.com/rick-roche/revolve/actions/workflows/ci.yml"><img src="https://github.com/rick-roche/revolve/actions/workflows/ci.yml/badge.svg" alt="CI status" /></a>
    <img src="https://img.shields.io/badge/platform-iPhone%20first-36563B" alt="iPhone first" />
    <img src="https://img.shields.io/badge/React%20Native-0.88-36563B?logo=react" alt="React Native 0.88" />
    <img src="https://img.shields.io/badge/Expo-58-36563B?logo=expo" alt="Expo 58" />
    <img src="https://img.shields.io/badge/project-private%20use-36563B" alt="Private-use project" />
  </p>
</div>

---

## Your collection, seen with fresh eyes

When you have a music collection you love, choosing what to play shouldn’t mean digging through folders or settling for the same familiar albums. **Revolve makes rediscovery the starting point.** It brings your Sonos-indexed collection into an artwork-led, album-first native app, then helps you find a reason to listen.

Open to a personal home of recently added, new, rediscovered, random, and favourite albums and artists. Browse or search when you know what you want; make a mix when you don’t. Pick a room, start an album, and let Sonos do what it does best: play the music.

## Made for listening, not managing a server

- **A home with a point of view.** Discovery rails surface recent additions, release-date discoveries, albums you haven’t played in a while, random picks, and favourites. Refresh random selections or shape the home around the way you listen.
- **A library that stays yours.** Browse and search albums, artists, tracks, and genres. Your collection is cached on device, so you can explore it without an active connection to a speaker.
- **Mixes with meaning.** Build a mix from your collection, shuffle albums or tracks, balance a shuffle across albums, or let “Surprise me” choose a direction. Save static playlists or smart playlists built from queries.
- **Playback in the room you choose.** Connect to a Sonos room, play an album in sequence, and use the in-app player and queue controls. Sonos remains responsible for the room and playback.
- **Optional context from your listening history.** Import Last.fm history to make rediscovery more personal. MusicBrainz release metadata can enrich the collection without making the core listening experience depend on an external service.

## How Revolve works

Revolve is a native, on-device companion to a local Sonos music library—not a streaming catalogue, NAS scanner, or hosted music service.

1. **Connect locally** to the existing Sonos system and read the collection Sonos has indexed.
2. **Keep a useful library on the phone** in a local SQLite store, with personal playlists, favourites, and listening context kept on device.
3. **Find the next listen** through discovery rails, browse and search, saved queries, or the mix and shuffle tools.
4. **Hand playback to Sonos** for the selected room, while Revolve presents the room and playback state available from the system.

There’s no Revolve account or required backend, no direct access to your music files, and no required music-history service.

## Project status

Revolve is an actively developed native app with substantial product functionality implemented and automated checks in CI. It is **iPhone-first and intended for personal use**. Android has not been physically validated, and this repository’s test results are not a substitute for device testing.

The local Sonos integration is an owner-approved personal-use route. That is **not** Sonos endorsement, authorization for public distribution, or clearance under Sonos terms. Physical-device evidence and remaining integration limitations are recorded in the [feasibility report](docs/00-feasibility.md) and [M0 evidence report](docs/evidence/M0-report.md). In particular, after restarting the app, the owner reports tapping **Connect** before Now Playing synchronizes; automatic reconnect is not claimed.

## Run it locally

You’ll need Node.js 26, pnpm 12.30.1, and the native development tools for your target. A real Sonos system on the local network is needed to test live discovery and playback.

```sh
pnpm install
pnpm ios
```

`pnpm ios` builds and runs the iOS development app through Expo. For automated checks:

```sh
pnpm verify
pnpm coverage
```

`pnpm verify` runs lint, type checking, unit, contract, database, and component tests. `pnpm coverage` runs the unit and component coverage suites and writes reports under `coverage/`. These checks cover app code—not native Swift or physical speaker behavior.

## Built with

React Native and Expo provide the native app foundation. TypeScript keeps the app and its contracts typed; SQLite stores the on-device library and personal data. The project keeps music discovery and query logic separate from the UI and platform integrations.

## Explore the project

The README is the product introduction. For implementation details and evidence:

- [Product vision and user journeys](docs/01-product.md)
- [Architecture](docs/04-architecture.md)
- [Quality and test strategy](docs/09-quality.md)
- [Delivery backlog](docs/10-delivery.md)
- [Feasibility and integration boundaries](docs/00-feasibility.md)
- [Evidence reports](docs/evidence/)
