# Calendar Aggregator

Combine multiple iCal calendar feeds into a single subscription URL. Works with Google Calendar, Outlook, iCloud, and any public `.ics` feed.

**Live:** https://www.calendar-aggregator.online

## How it works

1. Paste your iCal feed URLs into the form
2. Give the collection a name (and optionally a custom ID)
3. Save the management token shown after creation
4. Subscribe to the generated URL in any calendar app

When your calendar app fetches the feed, events are pulled from all sources in real time, deduplicated by UID, and returned as a single `.ics` file. Nothing is cached — only the collection metadata (name, source URLs, and any per-source processing settings) is stored.

Collections can be edited later at `/manage/{guid}` using the management token.

## API

### Create a collection

```bash
curl -X POST https://www.calendar-aggregator.online/api/collections \
  -H "Content-Type: application/json" \
  -d '{
    "name": "All Calendars",
    "customId": "my-cals",
    "calendars": [
      { "url": "https://...", "name": "Work" },
      { "url": "webcal://...", "name": "Personal" }
    ]
  }'
```

`customId` is optional — omit it to get an auto-generated UUID. `webcal://` URLs are converted to `https://` automatically.

The response includes a `managementToken`. **It is returned only once** — save it. It is required to update or delete the collection and is never included in any later response.

### Per-source processing (opt-in)

Each source can carry optional settings. They are all off by default: a source without them is passed through byte-for-byte, exactly as before.

| Setting           | Type     | Effect                                                                                                                                                                                  |
| ----------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tagTitle`        | boolean  | Prefix each event title with `[source name] `                                                                                                                                           |
| `tagCategory`     | boolean  | Add the source name as an extra `CATEGORIES` value                                                                                                                                      |
| `busyOnly`        | boolean  | Keep only scheduling data (times, recurrence, UID, status, free/busy) and set the title to `Busy`; descriptions, locations, attendees, reminders, links and `X-` properties are removed |
| `includeKeywords` | string[] | Keep only events whose title, location or description contains one of these (case-insensitive, literal text)                                                                            |
| `excludeKeywords` | string[] | Drop events whose title, location or description contains one of these; exclude wins over include                                                                                       |

```json
{
  "url": "https://...",
  "name": "Work",
  "busyOnly": true,
  "excludeKeywords": ["lunch"]
}
```

Keyword lists hold at most 20 entries of up to 100 characters. Settings apply to that source's own events before duplicates across sources are removed, and moved occurrences of a recurring series are kept or dropped together with the series. `busyOnly` is a stored setting on purpose: it cannot be switched off from the feed URL. It hides detail in the combined feed only. `GET /api/collections/{guid}` needs no token and returns each source URL (and keyword lists), so anyone who has the feed link can still find and open the original calendar. Do not rely on `busyOnly` to keep a calendar private from people who have the feed link.

On `PUT`, settings are matched to the existing source by URL. Omitting a setting keeps its stored value; send `null`, `false` or `[]` to clear it.

### Feed visibility

Feed URLs are not authenticated: anyone who has the URL can read the combined feed. This is by design, because calendar apps subscribe to a plain URL and cannot send credentials.

- An auto-generated UUID is effectively unguessable, so treat the feed URL like a password and share it only with people who should see your events.
- A custom ID is **public by nature**. Slugs like `my-cals` are short and guessable, and a feed at `/api/calendar/my-cals` should be assumed readable by anyone. Use a custom ID only for calendars you are happy to make public; leave it blank for anything private.

Editing or deleting a collection is a separate matter and does require the management token returned once at creation.

### Get the combined feed

```
GET /api/calendar/{guid}
```

Returns `text/calendar`. Subscribe to this URL in any calendar app.

Optional query parameters:

- `timeout=5000` — per-source fetch timeout in milliseconds (1000–30000, default 15000)
- `name=1` — label the feed with the collection name (`NAME` / `X-WR-CALNAME`) so calendar apps show it; any other value is ignored
- `start=YYYY-MM-DD` / `end=YYYY-MM-DD` — only include events overlapping this inclusive date range (UTC days)
- `past=<n><d|w|m|y>` / `future=<n><d|w|m|y>` — rolling window relative to the request time, e.g. `past=2w` drops events that ended more than two weeks ago, `future=3m` drops events starting more than three months ahead

Any combination works (`start`/`end` win over `past`/`future` for the same bound).

Examples:

```
# Last 2 weeks plus everything upcoming
/api/calendar/{guid}?past=2w

# Last 2 weeks and the next 3 months
/api/calendar/{guid}?past=2w&future=3m

# Only the next 30 days
/api/calendar/{guid}?past=1d&future=30d

# A fixed range, e.g. one academic term
/api/calendar/{guid}?start=2026-09-01&end=2026-12-18

# Everything from a fixed date until 1 year from now
/api/calendar/{guid}?start=2026-01-01&future=1y
```

Invalid values (e.g. `past=2x`, `start=2026-02-30`, or `start` after `end`) return HTTP 400.

Filtering is approximate by design: recurring series are kept whole whenever they could still occur in the window (the client expands the rule), and timezone-qualified times are compared as UTC.

Response behaviour:

- Responses carry a strong `ETag`; conditional requests with `If-None-Match` get `304 Not Modified`
- If some source calendars fail, the feed is still served from the working sources with status `206 Partial Content`
- A collection may contain at most 25 source calendars (create/update return `400` beyond that); sources are fetched at most 5 at a time

### Update or delete a collection

```bash
curl -X PUT https://www.calendar-aggregator.online/api/collections/{guid} \
  -H "Authorization: Bearer <managementToken>" \
  -H "Content-Type: application/json" \
  -d '{ "name": "New Name" }'
```

`PUT` and `DELETE` require the collection's management token as a bearer token. Collections created before tokens were introduced have no token and are locked (`403`) until one is set. A web UI for editing, including the per-source processing settings, lives at `/manage/{guid}`.

### Other endpoints

| Method   | Path                      | Description                           |
| -------- | ------------------------- | ------------------------------------- |
| `GET`    | `/api/collections/{guid}` | Get a collection                      |
| `PUT`    | `/api/collections/{guid}` | Update a collection                   |
| `DELETE` | `/api/collections/{guid}` | Delete a collection                   |
| `HEAD`   | `/api/calendar/{guid}`    | Check feed exists without downloading |
| `GET`    | `/api/health`             | Service health check                  |

## Development

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # run tests
npm run type-check # TypeScript validation
npm run lint       # lint
```

### Environment variables

```
SUPABASE_URL=...                # falls back to NEXT_PUBLIC_SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY=...   # server-only secret; never expose to the browser
```

Without Supabase configured, collections fall back to in-memory storage (lost on restart).

## Tech stack

- [Next.js 16](https://nextjs.org) — App Router, serverless API routes
- [Supabase](https://supabase.com) — Postgres (custom schema `calendar_aggregator`)
- [Tailwind CSS](https://tailwindcss.com) — styling
- [Vitest](https://vitest.dev) — tests

## Privacy

Calendar event data is never stored. See the [Privacy Policy](https://www.calendar-aggregator.online/privacy) for details.

## License

MIT
