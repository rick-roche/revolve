# Shared music query engine

## Concepts
`MusicQuery` selects eligible entities; `HomeSection` references a saved query and presentation settings; `PlaybackPlan` expands results to ordered playable tracks. Static playlists store ordered track IDs (intentional duplicates permitted). Smart playlists store versioned queries; mixes are generated sessions not necessarily saved. UI filters, search refinements, built-ins and home all reuse the same query semantics. Home preview limit never implicitly limits playback or View all; query limit does. Persist queries as validated JSON, not SQL.

## Query semantics
Entity = album, artist, track. Recursively nested ALL/ANY groups, typed fields/operators; reject empty groups (root null means all), unknown versions, invalid range, unsupported field/entity combinations, excessive depth (8), nodes (100), string length (256) and limits (>65,000). Parameterise SQL values; whitelist fields, sort, operator and joins. Inject `now`, household local date and seed for deterministic tests. Sort nulls last regardless of direction; final stable ID tiebreak. Filter only available library entities unless explicit personal-data view. Count before query limit and pagination; result includes totalMatches, returned count, catalogue revision and stable cursor. Revision/seed changes invalidate pagination rather than silently mixing results.

| Field | Entities | Operators / meaning |
|---|---|---|
| genre | all | in/notIn; any associated genre; negative means known genres and none match |
| artist | all | in/notIn; credited artist for track, album artists for album, self for artist |
| albumArtist | album, track | in/notIn; album credits |
| title | all | equals/contains/notEquals; normalised text |
| albumTitle | track | equals/contains; parent album |
| releaseYear | album, track | equals/between/before/after/isUnknown; original release of parent album |
| releaseDate | album, track | before/after/between/startedBy/isUnknown; original release precision-aware |
| editionReleaseDate | album, track | before/after/between/isUnknown; edition release precision-aware |
| addedAt | album, track | withinDays/olderThanDays/isKnown/isUnknown; confirmed or explicitly inferred addition |
| lastPlayedAt | all | withinDays/olderThanDays/isUnknown; matched canonical history |
| playCount | all | lt/gt/eq/between; recorded qualifying track plays, 0 if no matched history |
| favourite | all | eq boolean; explicit favourite of selected entity, no inherited favourite |
| durationSeconds | album, track | lt/gt/eq/between/isUnknown; album total only if complete durations |

Artist genres are union of linked available tracks; album genres likewise. Album artist and track artist are distinct. Use stable IDs for genre/artist selection; text fallback for legacy migration only. Normalise Unicode NFKC + casefold for search, not identity certainty. Unknown metadata does not satisfy positive or negative comparisons; only isUnknown does. No recorded play = `lastPlayedAt isUnknown`, not proof of never listened. Relative days = rolling 24-hour intervals against UTC instant; withinDays includes boundary, olderThanDays strict before boundary. Release date partial precision is interval [first possible day, last possible day]; before/after/between require entire interval to satisfy comparison, exclude indeterminate; release year uses known year directly. Date sorting uses year/month/day lexicographic precision with known values before unknown at same prefix; never show invented dates. Exclude known future release dates from New albums (partial uncertain dates remain eligible only when interval has started, labelled with known precision).

`startedBy` compares the first possible day of a known original release interval with the supplied calendar date, inclusively. Home supplies the local calendar date.

## Home defaults
| Section | Definition |
|---|---|
| Recently added albums | album, addedAt known, addedAt desc |
| New albums | album, original release date known, non-future as defined, releaseDate desc |
| Rediscover albums | album, matched plays >0 and last play >90 days ago, rediscoveryScore desc |
| Random albums | album, random seed |
| Random artists | artist, random seed |
| Favourite albums | album, favourite true, title asc (configurable) |

12 results per rail (presentation default), stable day seed derived from installation ID, section ID, local calendar date and persisted refresh counter. Query results can change when catalogue/history/favourites change; navigation alone does not reroll. View all uses same seed, revision and query. Refresh only that rail; seed derived with counter. Query execution uses seeded deterministic rank/hash of entity ID (stable across pagination), not SQL RANDOM() for persistent order. For full shuffle use seeded Fisher–Yates over canonical ID-sorted eligible items. Use a documented PRNG and golden vectors, not Math.random. Seeds need not be cryptographic.

## Rediscovery defaults (proposed algorithm v1)
Eligible: available entity with matched history, >=1 play, last play strictly more than 90 days ago. Score = .50*recency + .25*affinity + .15*favourite + .10*variation. Recency = min(daysSinceLast/365,1); album affinity = min(log1p(recorded track plays)/log1p(max(20, 3*trackCount)),1), track/artist = min(log1p(plays)/log1p(50),1). Favourite 0/1; variation uniform seeded [0,1). Normalise weights when configurable later; no need for tuning UI in MVP. Store algorithm version; use same clock, seed and snapshot for reproducible rank; ties stable ID. Unexplored separate, no history included only via explicit rule. Explain result via last-play date, count and favourite; no claim about subjective taste.

## Playback expansion and shuffle
1. Evaluate query against one revision; freeze selected result set. Revalidate availability before executing. Expand album/artist selections into tracks; track selection uses matched track only; album mode may expand track matches to complete albums only via explicit user choice. For artist album mode use owned albums credited to artist; for track mode use credited tracks. Deduplicate tracks by internal ID for generated mixes, preserve duplicates in manual playlists. Never merge distinct editions.
2. Album order: documented disc/track position, stable provider order only if proven; never infer from title. If ordering/integrity cannot be verified, exclude from complete-album shuffle with explanation; do not split an album for queue limit.
3. Pure track shuffle equal chance per track; album shuffle equal chance per eligible album, preserve original order; balanced track shuffle seeded permutation then choose next different primary artist when possible, preserve all items and report unavoidable repeats; rediscovery shuffle weighted ranking with seeded variation, not uniform. No repeats within generated session except manual duplicates. Surprise me selects one complete eligible album.
4. Proposed queue bounds: max 250 tracks for track mixes, 20 complete albums and max 250 tracks for album mixes; use lower verified provider limit, never truncate album. If album too large, report and skip only with explicit plan summary. Plain Play album subject to capability/limit and not split silently. When user requests more, show actual queue size and remaining eligible count; never silently relax criteria. No endless replenishment in MVP; Generate another mix while app active. Disable Sonos native shuffle on ordered album queue where supported; external change ends album-order guarantee.

## Built-in queries
Album roulette: available albums random; Forgotten favourites: favourite and last played >90 days; Fresh additions: added within 30 days; Unexplored: no matched history; New releases: original release within current year (or known current release year); From vault: release year <= current year minus 20 (calendar-year rule); Heavy rotation: play count in last 30 days desc (aggregate order extension); Deep cuts: tracks from favourite artists or artists with >=10 recorded plays, track plays <=2 (related artist predicate extension). These last two extensions must be typed/validated before shipping; otherwise defer and label unavailable, not hardcode separate engines. All built-ins editable; reset restores defaults.

## Acceptance
Seed reproducible, query filtering/counts correct against independent reference evaluator, null/partial dates correct, no SQL injection, malformed/deep queries rejected, pagination stable, no duplicate mix entries, album shuffle preserves complete disc sequence, caps respected, empty selection no speaker commands, refresh independent, saved definitions migrate. Benchmark 65k tracks with representative indexes.
