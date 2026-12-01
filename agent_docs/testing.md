# Testing

Vitest with jsdom, configured in `vitest.config.ts`. `src/__tests__/setup.ts` only loads jest-dom matchers. `@` aliases `src/`.

## Layout

```
src/__tests__/
├── example.test.tsx              # HomePage smoke test
├── utils.test.ts                 # cn()
├── validation.test.ts            # validators, UUID_REGEX, SSRF checks
├── calendar-utils.test.ts        # URL normalisation and validateCalendarUrl
├── calendar-response.test.ts     # ETag, timeout and date-range parsers, response builders
├── collection-service.test.ts    # processCalendarInputs / buildCollectionRecord (mocks calendar-utils)
├── ical-combiner.test.ts         # combineICalFeeds (stubs globalThis.fetch)
├── safe-fetch.test.ts            # SSRF guard and redirect handling
├── ip-ranges.test.ts             # private/reserved IP classification (v4, v6 forms)
├── concurrency.test.ts           # mapSettledWithConcurrency
├── rate-limit.test.ts            # RateLimiter windows
├── security-headers.test.ts      # next.config.ts headers()
├── supabase-helpers.test.ts      # escapeLikePattern / applyGuidFilter
├── regression/
│   └── combined-feed.test.ts     # golden byte-for-byte combined output + iCal edge cases
├── fixtures/regression/          # messy source .ics files + *.golden.ics (exact bytes; see .gitattributes)
└── integration/
    ├── collections.test.ts           # POST /api/collections
    ├── collections-crud.test.ts      # PUT/DELETE /api/collections/[guid]
    ├── collection-auth.test.ts       # bearer token enforcement + rate limiting
    ├── custom-ids.test.ts            # custom ID validation and collision
    ├── calendar-feed.test.ts         # GET/HEAD /api/calendar/[guid] (mocks supabase + ical-combiner)
    ├── feed-end-to-end.test.ts       # real POST → in-memory store → GET feed vs golden; PUT round-trip
    └── supabase-guid-types.test.ts   # live DB; skipped without Supabase env vars
```

## Conventions

- Integration tests run **without** Supabase env vars, so the DB layer takes the in-memory path described in [storage-supabase.md](storage-supabase.md). Only `calendar-feed.test.ts` mocks `../../lib/supabase` directly.
- Route tests mock `../../lib/calendar-utils` to replace `validateCalendarUrl`, so no network calls happen. Copy the `vi.mock` block from `integration/collections.test.ts:8` when adding a new route test.
- Under `NODE_ENV=test` `safeFetch` uses `globalThis.fetch` (mocks are honoured) and skips the pinned transport; `createPinnedLookup` and `pinnedRequest` are exported and tested directly.
- The Husky pre-commit hook (`.husky/pre-commit`) runs lint-staged only. It no longer bumps the version (that caused merge conflicts between parallel branches); `/api/health` appends `VERCEL_GIT_COMMIT_SHA` to the version instead.

## Regression goldens

`src/__tests__/fixtures/regression/*.golden.ics` pin the default combined-feed output byte-for-byte (`regression/combined-feed.test.ts`, `integration/feed-end-to-end.test.ts`). Every feed-processing feature must be opt-in, so a collection with no new settings must still match them. If a golden diff appears, treat it as a backward-compatibility break for existing subscribers. Only regenerate (`npx vitest run src/__tests__/regression -u`) when the output change is intended and called out in the PR.
