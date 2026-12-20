# revolve. — The listening edition
## UX and visual design specification v2.0 · 19 December 2026

**Purpose:** redesign the existing functional native Revolve app, not rebuild it. This is a delivery-ready supplement to Revolve Specification v1.0, especially docs/02-ux.md and docs/03-design.md. It supersedes their *presentation and interaction defaults* where explicitly changed. Product behaviour, Sonos ownership, on-device architecture, capability gates, query semantics, persistence and existing tested functionality remain authoritative. The reference HTML is a design instrument with fictional data, not a new web frontend or production implementation.

## 1. North star: the pleasure of opening a record sleeve

Revolve should feel like a carefully curated independent record shop after hours: warm, quiet, rich in music, immediately inviting. The interface disappears behind the collection. Not a Sonos administration dashboard, not a streaming feed, not a generic SaaS mobile app. The user opens Revolve to decide what to listen to, then forgets about the controller.

**Design language:** editorial minimalism, tactile album art, warm ink, paper ivory and understated sage. Strong visual hierarchy from size, spacing and typography, not card borders, badges, saturation or gradients. One clear primary action per screen; secondary actions live next to the object they affect. Use original branding and artist artwork supplied by the actual library; do not copy Symfonium, Plexamp, Plastic or any proprietary screen.

The three signature moments:
1. **Open:** immediately see beautiful music, familiar sections, the current room and what is playing. Zero friction.
2. **Choose:** tap a sleeve, see the album, tap Play album. Or shuffle a genre / mix directly.
3. **Listen:** immense artwork, unobtrusive transport, a reliable queue and a clear destination. Controls remain predictable as the room changes.

### What not to build
No oversized greeting, promotional hero, decorative labels, statistics dashboard, excessive rounded cards, pseudo-glass, neon purple AI aesthetic, gradients on every surface, meaningless category icons or extra navigation tabs. No streaming, server, filesystem scanner, audio engine or new recommendation model. No extra permanent bottom-bar button for a feature that already has a natural home.

## 2. Information architecture

Four primary tabs: **Home / Library / Search / Mixes**. Settings remains a single gear in the Home header. Persistent mini-player sits above tabs, not over content. Room picker is always reachable via the current room in the header or mini/expanded player. Full Now Playing is a modal/full-screen route that replaces the mini-player and tab bar. Queue and Rooms are sheets or full screens depending on content height and font scale; they retain the playback context. Back restores exactly where the user was (scroll, active rail, search text, filters, selected view), not the root of a tab.

- Home is discovery, not a list of configuration options.
- Library is structured browsing: albums, artists, genres, tracks, favourites. Default to the album collection; use a horizontally scrollable text category strip with a clearly selected state. Playlists live in Mixes; Library may link to them without duplicating management.
- Search is a dedicated focused experience. Cross-type results, no external search.
- Mixes contains saved smart playlists, static playlists and approachable built-ins. Builder stays one level deep, no nested menu maze.
- All screens must adapt to iPhone 13 mini first; Android and larger devices next, tablet split-view where natural. No desktop-specific UX in the native product.

## 3. Visual system (implementation tokens)

See design-tokens.json. Use existing theme system if present; migrate hard-coded colors to semantic tokens. **No new styling framework** unless a problem justifies it. Font: native system SF Pro / Roboto, use Dynamic Type / font scaling; standard system icons or the existing coherent icon family, 1.7–2px equivalent strokes, no mixed styles. Icons carry meaning, not decoration. Wordmark lowercase revolve. at 29–32 logical units, semibold/bold, tight tracking; only Home/brand moments need it.

| Role | Dark | Light | Purpose |
|---|---|---|---|
| canvas | #141613 | #F7F5EF | main background |
| surface | #1E211C | #FFFFFF | sheets and player |
| raised | #292D25 | #EDEBE3 | active controls |
| hairline | #3B4136 | #D7D8CF | subtle separation |
| primary text | #F5F2E9 | #20251E | high contrast |
| secondary text | #B9BEB2 | #535A50 | artist/metadata |
| tertiary text | #979F91 | #62695F | secondary metadata (must meet contrast) |
| accent | #C9DDB8 | #365C3E | primary action/selection |
| on accent | #192317 | #FFFFFF | text on accent |
| error | #F5B0A6 | #9F3028 | failures |
| focus | #DCECB8 | #275B3A | keyboard focus |

**Rhythm:** multiples of 4; 16 side margin on widths <375, 20 at 375–479, 24 at 480+; section spacing 24–32; artwork gap 10–12 grid, 12–14 rails; 6–8 image corners; 12–16 mini-player/sheet corners; pills only for compact controls. No shadows under individual album cards. Sheet background and fine border suffice. Artwork never has text overlay unless contrast is guaranteed. Album art square and edge-to-edge within its bounds, no frame. Artist mosaic square clipped circle. Missing art uses restrained custom monogram/record pattern based on stable ID; no loading flash.

**Typography in logical units (not fixed pixels):** brand 30/34, screen title 30/36 bold, section 20/26 semibold, album detail title 28/33 bold (wrap), body/track 16/22, rail title 14/19 medium, artist label 13/18, captions 12/17. Time/volume numbers use tabular numerals; avoid arbitrary upper-case. Lines and containers expand with text. Rail captions may use up to 2 lines at standard scale; accessibility label exposes complete title; detail never truncates. Prioritise scannability, not ultra-light weights. Headings are semantic; voiceover heading rotor should find each rail.

## 4. Mobile shell and geometry

At 375pt portrait excluding safe areas: 20pt margins = 335 content width. Home rails use ~144–148pt art at this width, 12pt gap, so two complete covers plus a useful hint of the next. At 320pt use 16pt margins and ~128pt covers. Adaptive widths formula: clamp(124, (availableWidth - 2*gap - 22)/2, 188); larger phones may show 2–3 cards. At enlarged font settings use wider cards and/or accessible list mode, never shrink font to fit. Horizontal rails may scroll; no horizontal page overflow. General library album grid uses two balanced columns at compact sizes, 3 only when titles and minimum artwork width fit. Tablet 4+ with readable bounds.

### Persistent bottom listening bar
- Mini-player row 62–72pt depending on text, 44–52pt square artwork, title (1–2 lines), artist and room beneath; Play/Pause and Next each accessible 44pt iOS / 48dp Android hit target. A narrow, optional progress line on bottom only when position/duration known. Tap the metadata/artwork area to expand, not entire bar wrapping buttons. No nested interactive nodes. When idle, show selected room and “Nothing playing” with no fake art or progress, or an actionable Choose a room when none selected. If offline, say “Living room · Unavailable” and disable commands; don't imply paused. External source: display available metadata without fake library membership.
- Bottom tab bar 52–60pt plus device safe inset, icon above label, active color and filled/tinted marker (not color alone). Keep all four readable; no elevated oversized central control. Reserve actual measured mini-player + tabs + safe inset in the scroll view. Keyboard Search hides player/tab chrome when needed, restores after dismiss and never obscures search results.
- All app chrome remains reachable with one hand. Keep primary Play on album detail within first typical viewport rather than pinned over tracks; after scrolling optional compact sticky album action only if it does not duplicate controls or occlude content.

## 5. Golden screens

### Home — the record-shop window
At launch render cached sections immediately. Header: wordmark left, compact outlined room selector with speaker + name + chevron, settings gear (separate targets). No greeting, sync banner unless action required. Then one compact accent button “Surprise me” (dice icon + label, chevron; opens choice sheet, does not play from an ambiguous tap). Optionally place edit-home control beside button as neutral icon/button.

Six default rails in exact order: Recently added albums / New albums / Rediscover albums / Random albums / Random artists / Favourite albums. No large hero before the first rail. Each heading left, View all affordance right, refresh on seeded/random/rediscover rails (can collapse to accessible ellipsis at small widths or large fonts). Use flex/wrap rather than forcing long title into tiny font. Horizontal album card: art, title, artist; optional truthful context on the third line only if it helps differentiate the rail (e.g. original year on New albums, “Last played 8 months ago” on Rediscover; no invented dates). Favorite toggle stays in detail/context menu, not a heart on every sleeve. Tap cover or caption opens detail, long press and accessible action menu expose actions. Refresh swaps only that rail with a brief fade, keep other rails and position. View all uses identical query seed and results beyond presentation cap. Edit home access at top or footer, reorder/hide/add custom query; preserve defaults. For initial empty dates show compact explanatory text and one helpful action; no tall empty placeholder. If no data connection, cached music still scrolls normally.

### Album detail — the sleeve
Navigation bar back, album context menu, title only when artwork has scrolled out. Compact centered square 216–260pt (adaptive) with tasteful art-derived tinted header, title left-aligned below, album artist as link, original year and track count/duration in one metadata row, no fabricated metadata. Actions: accent pill Play album (dominant), shuffle icon button labelled “Shuffle tracks”, favourite icon button, overflow (play next / append / playlist / track list actions). Make Play album accessible immediately on typical small phone with dynamic header size; don't let artwork monopolise screen. Track rows: track/disc position, title, time, overflow; track artist second line only if different or needed. Disc headings for multidisc. Tap track only if play-from-here semantics obvious, else expose explicit Play in row; never make a title ambiguously destructive. Current track uses icon + text/accent, not color alone. Add related albums only after tracklist, no external suggestions. Optional subdued history “Last played … · N track plays”, never a score badge.

### Library — a collection, not a menu
Title Library; text category strip Albums / Artists / Genres / Tracks / Favourites. Albums selected on first use; remember preference. Secondary control line count, sort, filter, grid/list (accessible labels). One clear Shuffle action adjacent to count or toolbar opens modes (track/album/rediscovery/balanced as eligible); show scope in sheet. Two-column sleeve grid on phone; list variant for fast scanning. Artists use circles, not generic account avatars. Genres as tidy rows with owned count and optional small representative album mosaic; no fabricated artist photos. Artist/genre detail: title, count, Play / Shuffle / filter, Albums/Tracks tabs, pin/create mix in overflow. Filter sheet progressive controls: multi-select genre/artist, release year, favourites, recorded history with matching count; apply/clear; saved filters become smart queries. Preserve view on back.

### Search — immediate and forgiving
Title Search and native search field with clear and keyboard focus; query updates debounced, show existing results and pending indicator only if necessary. Empty query: recent searches if enabled, otherwise simple guidance. Display category chips All/Albums/Artists/Tracks/Genres with selected state. Group results in purposeful rows: artwork, title, type/artist, optional overflow. Search full collection, including diacritics; avoid showing 5 result types per track. When zero result “No matches for …” + clear filters or change search. Search does not replace queue. Keyboard return/dismiss behaves natively; row tap opens detail and restores query on back.

### Mixes — the power hidden behind a simple button
One accent New mix button. Built-in mixes rendered as editorial list with icon, name and rule summary, small play action; user mixes section separate, not a grid of rainbow cards. Tap opens matching music; play action explicitly uses saved/default mode; context menu pin, edit, duplicate, delete. Smart vs manual indicated in subtitle only when useful.
Builder: name → Choose music type (Albums by default) → Match all/any → rules as human-readable rows, not developer jargon. Example “Genre is any of Post-punk, New Wave” / “Last played more than 180 days ago.” Tap opens focussed field/operator/value sheet; values use appropriate picker; nested groups behind Add rule group. Add rule button, ordering, limit and playback mode distinct from query; preview count and first 3 matching records. Pin to home toggle. Save primary bottom action keeps above safe area; cancel with unsaved changes prompt. Never dispatch playback from Save. Show invalidity next to affected rule, positive/unknown states truthful; no silent filter relaxation. For a common query, 3–5 clear decisions, not a long configuration form.

### Now Playing — the listening room
Full-screen, subtle dynamic artwork-derived backdrop darkened in dark theme, no blur needed if contrast cannot be guaranteed. Top close/down, target (speaker icon + name, group count if appropriate), overflow. Giant square art centered with max available size based on viewport; prefer ~300–325pt on 375pt screen but shrink height for small phone, landscape or larger type. Never sacrifice playback controls to art. Metadata: track large and readable, artist link, album link/subtitle, favourite. Progress bar with elapsed and duration, accessible adjustable control; visual track can be 4pt but hit target ≥44/48; seek on release, not hundreds of commands. Skip/previous and large circular primary Play/Pause ~64pt; shuffle/repeat secondary and indication when active. Volume adjustable control, room and Queue buttons in bottom action row. Up Next optional below primary controls if space; do not cram on compact devices. Scrollable content where necessary, dismiss always accessible. “Local library” source label only where known; quality chip only if confirmed. No always-on background promises; app foreground reflects confirmed state. Artwork tint never changes semantic accent meaning, and text/palette contrast verified per artwork.

### Queue — transparent, never a competing player
Show actual target, session origin when confirmed, current track and upcoming tracks, item count. Active song distinct via equalizer/play indicator + label. Queue as virtualised ordered list; reorder handle and accessible Move earlier/later alternative; removal via menu/swipe with alternative; do not invent occurrence IDs. When album shuffle is intact, group contiguous complete albums as collapsible blocks and allow reorder of complete upcoming blocks where supported. When externally modified, flatten based on authoritative order, no unsolicited repair. Clear queue destructive action in overflow + confirm. Save local queue as playlist only with verified local tracks; explain omissions first. External modifications update without jumping scroll if possible.

### Rooms — explicit target, separate group operation
Bottom sheet at normal font, full-screen if accessibility size demands. Title “Rooms”, current target summary, room/group rows with playing metadata where known; selected check + label. Tap row changes *view/control target*, never plays or groups. Separate button “Edit group” / “Group rooms” takes user to explicit group membership editor with anchor group named and Apply. Show group and per-room volume in relevant view only. Offline room clearly unavailable (not automatically substituted). If operation could interrupt another active room, confirm specific consequence, not generic warning. Use actual supported capabilities and confirmed state.

### Settings / first run
First run short connection flow with purpose-specific local permission explanation (“Find and control the Sonos speakers on your Wi-Fi network.”). Ask when needed; denial → Open Settings or retry where platform supports it. No account onboarding, mandatory Last.fm or enrichment setup. Initial sync progress with counts from real data; cached app never blocked by routine sync. Settings: Appearance, Sonos connection / Sync status, Integrations, library coverage, backups/data, About. Health/diagnostics subpage, not front and centre. Destructive reset separate, confirmation and export recommendation. Existing app features not listed in these screen sketches retain discoverable homes.

## 6. Interaction grammar and trust

- Immediate pressed state (opacity or surface change), optional light haptic for explicit play selection/favourite success only; no repeated buzz while dragging sliders. Motion 120ms button, 180ms screen content fade, 240ms sheet; use platform transitions and reduced-motion variants. No spring spectacle. Long press is supplementary; always offer visible equivalent via overflow/action.
- Universal context menu in this order where relevant: Play now, Shuffle tracks, Shuffle albums, Play next, Add to queue, Favourite, Add to playlist, Go to artist/album, Create mix, Pin to home. Hide inapplicable actions, disable unsupported ones when useful with explanation. Explicit labels (“Shuffle albums” vs “Shuffle tracks”), never unlabeled ambiguous shuffle on a collection.
- For preview or choice sheets, default to the selected scope and room, display selection count when available and queue cap, user confirms explicit Play. No silent switches or accidental queue replacements. Follow docs/07-playback; external or unknown active session replacement requires confirmation.
- Keep local favourite/setting update optimistic with failure rollback; speaker controls pending then confirmed, not fake optimism. If timeout say “Couldn’t confirm playback in Living room. Refresh status.” Do not imply stopped or resend non-idempotent operations.
- Transient feedback toast/snackbar for append (“Added to queue”) or favourite (“Added to favourites”), accessible live region; no notifications for routine sync. Retry at the point of failure, persistent issues inline. Keep toast above mini-player, not overlapping tabs or controls. Prefer compact actionable states to repeated modal alerts.
- Cache artwork, reserve exact aspect ratio, shimmer/skeleton only on true initial load, respect reduced motion. Cached offline browsing/favourites/mixes work where existing contracts allow; no deferred speaker command replay. Stale state clearly marked but no enormous disconnected banner.
- Scrollable sheets have clear title, close/back, focus management and accessible escape/back; use native modal/sheet conventions. Buttons should be distinguishable from tappable list rows by meaning, not all look like pill buttons. One pressed target per action (no nested button ambiguity).

## 7. Accessibility is a design input, not a final audit

- Min touch hit area 44x44 logical points iOS and 48x48dp Android; icon glyph may be 20–24, hit region not smaller. Sufficient gaps for neighbouring controls. Android back, iOS back and native screen-reader gestures must work.
- WCAG 2.2 AA contrast goal: body/secondary text ≥4.5:1, large text ≥3:1, essential nontext UI ≥3:1 against adjacent background. Validate dark/light + dynamic album tint. Never use disabled-looking low contrast for active controls; color never sole indication. Focus indicator visible on hardware keyboard and switch access.
- Native accessible labels include action, entity and target when context matters. Example “Play Mezzanine in Living room”; active favourite and shuffle expose selected/checked state; tab announces selected; slider announces current value and adjustable action. Decorative artwork next to identical title does not repeat title. Album artwork interactive label announces title/artist, row action independent. Respect system text-to-speech reading order.
- Dynamic Type and Android font scale: test default, 135%, 200% or maximum relevant accessibility size. Reflow headers, stacks and tabs; use scrollable areas; no fixed text-height clipping, text autoshrink or horizontal page scroll. Fullscreen sheets when needed. User must still reach play, room, pause, skip, favourites and save; no gesture-only reorder/seek.
- Reduce Motion eliminates decorative movement and skeleton animation; meaningful state remains. Respect system theme; provide dark/light/system preference; status/navigation bars match surface. Safe areas, keyboard, notches, landscape and tablet checked. Do not lock text scaling.
- Screen-reader announcements for query preview counts only after settling, avoid per-second playback time announcements. Restore focus after sheet closes and when returning from detail. In queue reorder, announce moved position. Test VoiceOver on physical iPhone and TalkBack on Android; automated labels/axe-style checks do not replace manual use.

## 8. Implementation & visual quality contract

Before changing code, inspect current repository, routes, theme, data hooks, simulator, tests and actual screenshots. Record which features already work, baseline screenshots (no private library in public fixtures), and concrete UX defects. Map the reference components to current modules. Do not rewrite routing/data/queries or Sonos adapter just for cosmetics. Keep state, migrations, playback semantics and existing tests. The HTML reference is not React Native source; reproduce its hierarchy, layout and visual character using native primitives. Fictional cover art is preview-only; actual app uses existing Sonos cache and licensed fixtures.

Recommended sequence, PR per slice:
1. **Foundations:** semantic tokens, typography, spacing, icon/button variants, safe-area shell, reusable image and state components. Capture baseline and after screenshots for small phone.
2. **Home + mini-player:** rails, hierarchy, navigation, stable seed/scroll, compact empty states; maintain mini-player in every tab.
3. **Library + detail + search:** unified browsing, album sleeve, context menu, sortable/filtered library, keyboard and back state.
4. **Now Playing + queue + rooms:** controls, capability/confirmed state, explicit target/grouping, sheet behavior, contrast for cover tint.
5. **Mixes + editor + settings:** natural-language rules, preview, progressive disclosure, valid save and accessible reordering; preserve all query capabilities.
6. **Polish audit:** real-device performance, dynamic type, contrast; inspect visual baselines at all states; fix discrepancies before sign-off.

Each slice must implement loading, empty, offline/stale, unavailable, failure and success as appropriate. Do not replace functional controls with stubs. Review screenshots side by side and provide actual device recordings for critical flows. Use deterministic test fixtures, no arbitrary visual tweaks to mask failures. Add component tests, navigation tests, simulator E2E and targeted hardware checks depending on scope. No new dependencies merely to achieve a visual effect.

## 9. Explicit measurable acceptance gates

Treat these as proposed quality requirements in addition to original P01–P17. Reference width 375pt (13 mini), narrow 320, Android 360/412dp, tablet 768+, safe areas including notch/home indicator. At 200% font, all controls visible or reachable by scrolling; no clipped/overlapping labels.

| ID | Outcome / evidence |
|---|---|
| UX01 | Cold/warm home displays cached art/content; default six sections appear in correct order; title + at least two sleeves visible without needless chrome in typical viewport; no flicker on back. |
| UX02 | From Home, opening any visible album then tapping Play album takes two explicit taps given selected room; commands preserve existing confirmation rules. |
| UX03 | Random rail refresh affects that section only; returning from details preserves scroll and seed; View all is same full query. |
| UX04 | Shuffle genre or artist with explicit track/album selection, selected target and no ambiguous commands. |
| UX05 | Create, preview, save and pin a two-rule smart playlist without losing draft on validation; update matching query when library changes. |
| UX06 | Mini-player present across all four tabs; content never hidden underneath; tapping art expands Now Playing, pause/next independent buttons. |
| UX07 | Room selection changes control view only; grouping separate explicit workflow; no wrong-room playback. |
| UX08 | Actual queue reflects external edits; controls gate capabilities; unknown command outcome prompts reconcile, not duplicate mutation. |
| UX09 | VoiceOver/TalkBack traversal and labels correct on Home, detail, player, sheets and editor; no duplicate artwork labels. |
| UX10 | All size/theme combinations screenshot-reviewed; AA contrast for normal and dynamic surfaces; no clipping or page overflow at compact or enlarged text. |
| UX11 | Search keyboard usable, correct clear and Back behavior; dark/light/system theme changes do not reset navigation or scroll. |
| UX12 | Large-library scroll remains smooth using existing virtualisation, cached artwork, stable item keys; profile actual native build with 65k fixture, uphold agreed performance goals or document measured reasons. |
| UX13 | Using app offline still exposes cached library; no commands replay automatically; no fake states or bogus date/quality labels. |
| UX14 | Regression: all existing unit/integration/E2E suites pass, persisted preferences/history/queries and user data unaffected; no Sonos or architecture rewrite. |

**Review checklist for all screens:** Is the main action obvious? Is the artwork the strongest visual element? Can the user tell what room will play? Are controls accessible without gestures? Do states reflect truth? Can the user return without losing context? Does it feel like a music app, not an admin tool? Have screenshots and real interactions been inspected, not just tests passed?

## 10. Hand-off prompt

Read this document, design-tokens.json, the original v1.0 specs and the interactive reference. Inspect the existing application first. Make a short baseline UX audit with screenshots and a mapping of current screens to the proposed design. Confirm any conflicts before altering functionality. Implement the six slices in order, preserving all domain/persistence/provider semantics. Treat visual quality and accessibility as release gates. For each slice, capture native simulator/device screenshots in dark and light, execute the corresponding acceptance paths, test large text and show corrections. Do not declare the redesign complete until all UX01–UX14 are demonstrated or explicitly marked blocked with evidence. Avoid adding features or framework abstractions that are not needed. Deliver a beautiful, coherent native app that Rick wants to open every day.

### Decisions and limits
This brief uses the v1.0 approved direction and makes new proposed presentation choices (palette refinement, Library default, sheet patterns, card widths, typography and visual hierarchy). It has not inspected the current repository or device screenshots; agent must reconcile those choices against implementation and platform constraints. Reference art/titles/room state are fictional. No live Sonos, device accessibility, native performance or integration behaviour is claimed by this design artifact.
