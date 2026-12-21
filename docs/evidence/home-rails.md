# Home previews and sections — M4.3c

Requirements: P03, P04, P06. Home reads the published local catalogue and shows six ordered horizontal previews of up to 12 items. Cards open the existing cached album or artist browser. Each rail has View all; random albums and artists also have Refresh, which updates the selected preview without disturbing other rails. Sections page through all matches in batches of 20, report the total, and recover stale cursors with Reload section. The no-cache state points to the offline library for explicit import; demo previews use a separate synthetic catalogue.

- Recently added includes known addition dates, including today's additions. Post-baseline detections are labelled “First seen”; unknown dates are excluded.
- New uses original release dates, excludes known future releases, and preserves available precision. The current Sonos catalogue adapter supplies no original release dates.
- Rediscover requires recorded plays and a last play strictly older than 90 days. Empty copy points to the Random albums rail. The canonical history pipeline and affinity ordering are covered by M6.2.
- Random albums and artists use a deterministic date/section seed for previews; Refresh advances persisted rail state. Favourites show explicit album favourites.

`NO_COLOR=1 pnpm verify && git diff --check` passed. The iOS Expo export completed. Cached-library tests verify that Home returns the same saved previews after reopening and after a failed source refresh, and paginated reads are independent of the 12-item preview limit.

The iOS Release build passed. `testHomeRailsDemoPreviews` passed on the iPhone 18 Pro simulator (iOS 27.3): it opened demo previews, checked rail headings and Rediscover empty copy, opened a cached album, and returned to Home. Screenshots of Home, album details and the return to Home were reviewed.

Owner-confirmed physical-system evidence (2026-12-19): discovery and collection reading work; artwork downloads over Wi-Fi, but do not appear to persist reliably. The owner also confirmed playback on the real system. A later undated report says G1–G5, G8–G9, and G11 work, with G7 requiring a manual Connect tap after restart before Now Playing synchronizes; G6 remains partial and G10 was not run. These are smoke-test reports, not captured artifacts; catalogue completeness/pagination, artwork persistence, and detailed playback/queue acceptance remain open. Tapping the Refresh button on the app's main Home screen crashes the app on the owner's iPhone. The trigger is not established; investigate with the resulting device crash report before attributing it to this handler or changing behavior.
