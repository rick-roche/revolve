# Portable listening-history import

The History & enrichment screen accepts a JSON or CSV file, pasted text, or an HTTPS URL. Imports are local and do not contact Last.fm. Files and URL responses are limited to 10 MB; URL requests time out after 15 seconds. Only HTTPS URLs are accepted.

Each record requires artist, track, and an ISO-8601 `playedAt` timestamp with a timezone. `album` is optional.

## JSON

Provide an array of records:

```json
[
  {
    "artist": "Example Artist",
    "album": "Example Album",
    "track": "Example Track",
    "playedAt": "2026-01-02T03:04:05Z"
  }
]
```

## CSV

The first row must contain `artist`, `track`, and `playedAt`; `album` is optional. Columns may be in any order. Quote values containing commas and double embedded quotes. A UTF-8 BOM and trailing blank lines are accepted.

```csv
artist,album,track,playedAt
Example Artist,"Example Album, Vol. 2","Example ""Live"" Track",2026-01-02T03:04:05Z
```

Repeated records are imported idempotently. Entries that do not match the local catalogue remain in history as unmatched observations.
