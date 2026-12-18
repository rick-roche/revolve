# Home previews — M4.2

Requirements: P03, P04. Home reads the published local catalogue and shows six ordered horizontal previews of up to 12 items. Cards open the existing cached album or artist browser. The no-cache state points to the offline library for explicit import; demo previews use a separate synthetic catalogue.

- Recently added includes known addition dates, including today's additions. Post-baseline detections are labelled “First seen”; unknown dates are excluded.
- New uses original release dates, excludes known future releases, and preserves available precision. The current Sonos catalogue adapter supplies no original release dates.
- Rediscover requires recorded plays and a last play strictly older than 90 days. Empty copy points to the Random albums rail. The canonical history pipeline and affinity ordering are covered by M6.2.
- Random albums and artists use a deterministic date/section seed for previews. Favourites show explicit album favourites. Editing favourites, persisted refresh state and View all are covered by M4.3.

`pnpm verify` passed lint and typecheck, 148 tests, and dedicated reruns of 13 contract and 47 database tests. The cached-library tests verify that Home returns the same saved previews after reopening and after a failed source refresh, and that the 12-item preview does not cap library browsing.

The iOS Release build passed. `testHomeRailsDemoPreviews` passed on the iPhone 18 Pro simulator (iOS 27.3): it opened demo previews, checked rail headings and Rediscover empty copy, opened a cached album, and returned to Home. Screenshots of Home, album details and the return to Home were reviewed.

Physical iPhone and Sonos acceptance remains open.
