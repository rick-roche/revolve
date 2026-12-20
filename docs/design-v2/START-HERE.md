# Revolve design handover — v2.0

This is a **design-only change package for an already functional native app**. Add this folder to the existing repository as `docs/design-v2/` (or your established docs location). Do not replace the original product spec or rebuild the app around the HTML.

## Files
- REVOLVE-DESIGN-BRIEF.md — binding UX proposal, design tokens, all screen behaviour, accessibility, and UX01–UX14 acceptance gates.
- design-tokens.json — proposed semantic colors, type, spacing, radii, geometry and motion.
- revolve-design-reference.html — self-contained, interactive visual prototype. Download and open locally in a modern browser; try tapping a cover, Play album, mini-player, Rooms, Library, Search, Mixes and New mix. Use the existing native architecture to reproduce the **visual hierarchy**, not this HTML.
- concept-board.png (if included) — original illustrative visual concept, not a rendered or implemented screen.

The reference uses fictional music and artwork, simulated playback, fixed representative catalogue data, simplified filters, queue and builder. It does not connect to Sonos, persist data, run real queries, support every advanced rule or represent actual confirmed network state. The original product spec plus the detailed design brief govern real behaviour. This is not a request for a PWA or new server. Native screens must retain all existing capabilities and handle real-world states, including permission denial, unavailable music, failed commands and empty libraries.

## Agent kickoff
Read the design brief and tokens, view the reference and inspect the existing native app. Capture baseline screenshots at iPhone 13 mini size. Identify current usability defects and reusable components. Start with slice 1, keep tests green, and deliver small reviewable vertical slices. Compare actual screenshots to the visual reference; don't accept visual regressions just because functional tests pass. Do not copy fictional preview art into production. Report design deviations and evidence for UX01–UX14.

## Validation of this package
- Compared against the original Revolve v1.0 specification.
- JSON parsed, embedded artwork present, HTML parsed and JavaScript syntax checked.
- Calculated text contrast for all three text roles against canvas, surface and raised surfaces in both themes: minimum 4.75:1, and accent foreground 7.62:1 or better.
- Interactive visual rendering and browser E2E were **not run successfully**: local Chromium executable unavailable and the cloud browser does not allow access to the local file URL. The prototype needs an actual browser review by the coding agent. No native screen-reader, physical-size, or hardware validation performed. Design brief explicitly requires them before release.
