# Design system

**revolve.** — Rediscover your collection. Understated lowercase wordmark and simple record/circular motif; no borrowed app assets. Artwork is the visual focus, not excessive cards, badges or dashboards.

## Tokens (proposed defaults)
| Token | Dark | Light |
|---|---|---|
| canvas | #141414 | #F7F6F2 |
| surface | #202020 | #FFFFFF |
| elevated | #292929 | #ECEBE7 |
| border | #343434 | #D3D2CD |
| textPrimary | #F2F0EB | #1A1A18 |
| textSecondary | #AAA9A5 | #585B55 |
| accent | #C5D5B5 | #36563B |
| onAccent | #141414 | #FFFFFF |
| danger | #F2A2A2 | #9D3030 |

Contrast must be tested on actual rendered combinations, including artwork-derived surfaces. Use neutral system sans (SF/Roboto) initially, scalable sizes: caption 12, secondary 14, body 16, section 20, page 28, Now Playing title 26–32. Typography weights regular/medium/semibold, not all-bold. Spacing 4/8/12/16/24/32; artwork corners 4–8, sheets 16, buttons pill where appropriate. Minimum touch target 44 pt iOS / 48 dp Android. Use platform-safe areas; support larger accessibility fonts by allowing layouts to reflow.

## Layout sketches (schematic; not pixel assets)
```
HOME                           NOW PLAYING
revolve.    [Room v] [gear]    [down] Living room [more]
[Surprise me]                  ┌──────────────────┐
Recently added       View all  │                  │
[ cover ][ cover ][ ... ]      │    ALBUM ART     │
New albums           View all  │                  │
[ cover ][ cover ][ ... ]      └──────────────────┘
Rediscover           [refresh] Track title       [heart]
[ cover ][ cover ][ ... ]      Artist / Album
Random albums        [refresh] ─────●─────────────
Random artists       [refresh] 2:10          5:30
Favourite albums               shuffle prev play next repeat
[mini art] Track [pause][next] volume ───●──────
Home  Library Search  Mixes    Rooms    Source    Queue
```
On phone: 2–3 album cards visible in rail depending on width; album grid 2 columns compact, 3 when space permits; tablet adapts to available width and Dynamic Type; no fixed number that makes titles unreadable. Reserve artwork aspect ratio and use cached placeholders. Artist art circular, fallback mosaic or monogram. Album detail uses stacked header on compact devices. Now Playing uses dominant art, restrained dynamic tint, no gradient over essential text. Use native sheets and navigation transitions; reduced-motion equivalent. Animations 150–250 ms proposed; do not animate large lists unnecessarily.

## Visual quality gate
Capture actual iPhone-size screenshots (including small screen) for home, album, search, mix editor, now playing, queue, rooms and settings in dark/light, with long labels and empty/offline states. Android screenshots before Android release. Compare with tokens and reference layouts; no screenshots of user collection in CI. Inspect for truncation, safe areas, hierarchy, touch targets, typography and contrast. Use deterministic artwork fixtures licensed for testing (generated geometric covers or own assets). Never download copyrighted covers merely to populate CI. Visual snapshots supplement manual review, not replace it.
