# Calendar Aggregator

Combine multiple iCal calendar feeds into a single subscription URL. Works with Google Calendar, Outlook, iCloud, and any public `.ics` feed.

**Live:** https://www.calendar-aggregator.online

## How it works

1. Paste your iCal feed URLs into the form
2. Give the collection a name (and optionally a custom ID)
3. Save the management token shown after creation
4. Subscribe to the generated URL in any calendar app

When your calendar app fetches the feed, events are pulled from all sources, deduplicated by UID, and returned as a single `.ics` file. Only the collection metadata (name, source URLs) is stored; event data is never saved to it. An encrypted copy of each source is kept in a temporary cache for up to 7 days and served if that source stops loading, and combined feed responses may be served from the CDN cache for up to 5 minutes.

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

If a source's server answers with a 5xx error, the collection is still created and the response lists those source names in `unreadSources`.

The response includes a `managementToken`. **It is returned only once** — save it. It is required to update or delete the collection and is never included in any later response.

### Feed visibility

Feed URLs are not authenticated: anyone who has the URL can read the combined feed. This is by design, because calendar apps subscribe to a plain URL and cannot send credentials.

- An auto-generated UUID is effectively unguessable, so treat the feed URL like a password and share it only with people who should see your events.
- A custom ID is **public by nature**. Slugs like `my-cals` are short and guessable, and a feed at `/api/calendar/my-cals` should be assumed readable by anyone. Use a custom ID only for calendars you are happy to make public; leave it blank for anything private.

Editing or deleting a collection is a separate matter and does require the management token returned once at creation.

Source calendar URLs are more sensitive than the feed: they often contain secret keys (for example Google's `private-…` address) that give lasting access to the whole calendar. `GET /api/collections/{guid}` therefore returns them masked, e.g. `https://calendar.google.com/…/basic.ics`, unless the request includes the management token as `Authorization: Bearer <token>`. The response's `urlsMasked` field says which you received. Sending a masked URL back unchanged in a `PUT` keeps the saved URL.

### Get the combined feed

```
GET /api/calendar/{guid}
```

Returns `text/calendar`. Subscribe to this URL in any calendar app.

Optional query parameters:

- `timeout=5000` — how long to wait for **each source calendar**, in milliseconds (1000–30000, default 5000). It is not a limit on the combined feed: sources are fetched in parallel, and any source slower than this is skipped and reported in `X-Calendar-Errors`, so the combined feed answers in roughly this time even when a source is down. Raise it only for a source that is slow but working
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

- The combined calendar carries `X-WR-CALNAME` set to the collection name, so calendar apps show a readable name
- Responses carry a strong `ETag`; conditional requests with `If-None-Match` get `304 Not Modified`. The ETag ignores `DTSTAMP` values and event order, so it only changes when the events do
- The feed always returns `200 OK`, even if some or all source calendars fail: it is served from the working sources (an empty calendar if none work), and the failures are listed in the `X-Calendar-Errors` header
- Responses are cacheable for 5 minutes (`Cache-Control: public, max-age=300`)
- Diagnostic headers: `X-Calendar-Events-Count`, `X-Calendar-Sources-Processed`, `X-Calendar-Sources-Total`, `X-Calendar-Warnings` (e.g. duplicates removed) and `X-Calendar-Errors` (sources that failed). The last two are JSON arrays with non-ASCII characters escaped as `\uXXXX`; `HEAD` returns `X-Collection-Name` and `X-Collection-Description` percent-encoded (decode with `decodeURIComponent`)
- A collection may contain at most 25 source calendars (create/update return `400` beyond that); sources are fetched at most 5 at a time

### Update or delete a collection

```bash
curl -X PUT https://www.calendar-aggregator.online/api/collections/{guid} \
  -H "Authorization: Bearer <managementToken>" \
  -H "Content-Type: application/json" \
  -d '{ "name": "New Name" }'
```

`PUT` and `DELETE` require the collection's management token as a bearer token. Collections created before tokens were introduced have no token and return `403` until one is assigned. A web UI for editing lives at `/manage/{guid}`.

### Rate limits

Requests are rate limited per IP (best-effort, in-memory per serverless instance): 10 collection creates per minute and 60 feed reads per minute by default. Denied requests receive `429` with a `Retry-After` header. Override the limits with `RATE_LIMIT_CREATE_PER_MIN` and `RATE_LIMIT_FEED_PER_MIN`.

### Other endpoints

| Method   | Path                      | Description                                             |
| -------- | ------------------------- | ------------------------------------------------------- |
| `GET`    | `/api/collections/{guid}` | Get a collection (source URLs masked without the token) |
| `PUT`    | `/api/collections/{guid}` | Update a collection                                     |
| `DELETE` | `/api/collections/{guid}` | Delete a collection                                     |
| `HEAD`   | `/api/calendar/{guid}`    | Check feed exists without downloading                   |
| `GET`    | `/api/health`             | Service health check                                    |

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

Calendar event data is never stored in the database; an encrypted copy of each source is kept in a temporary cache for up to 7 days as a fallback. See the [Privacy Policy](https://www.calendar-aggregator.online/privacy) for details.

## License

MIT
