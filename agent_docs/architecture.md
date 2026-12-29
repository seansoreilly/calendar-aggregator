# Architecture

Routes, library modules, and the two request flows. Read this before touching anything under `src/app/api` or `src/lib`.

## API routes

| Route                                    | Handler                                          | Notes                                                                                                         |
| ---------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `POST /api/collections`                  | `src/app/api/collections/route.ts:27`            | Create. No GET is exported, so listing returns 405. Rate limited.                                             |
| `GET/PUT/DELETE /api/collections/[guid]` | `src/app/api/collections/[guid]/route.ts`        | GET at `:40` (source URLs masked without the token), PUT at `:85`, DELETE at `:169`. PUT/DELETE need a token. |
| `GET /api/collections/[guid]/status`     | `src/app/api/collections/[guid]/status/route.ts` | Owner only. Fetches every source now and reports which fail. Rate limited.                                    |
| `GET/HEAD /api/calendar/[guid]`          | `src/app/api/calendar/[guid]/route.ts`           | The iCal feed. GET at `:40`, HEAD at `:198`. Rate limited, ETag/304.                                          |
| `GET /api/health`                        | `src/app/api/health/route.ts:5`                  | Reports Supabase connection status via `getSupabaseHealth`.                                                   |

Feed query params: `timeout` (`parseCalendarTimeout`, `src/lib/calendar-response.ts:64`) and the date window `start`/`end` (`YYYY-MM-DD`) or `past`/`future` (`<n>d|w|m|y`) (`parseCalendarDateRange`, `src/lib/calendar-response.ts:163`). See [ical-processing.md](ical-processing.md) for how the window is applied.

## Library modules (`src/lib/`)

| File                    | Purpose                                                                                                                                        |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `supabase.ts`           | DB CRUD (`:216` save, `:251` list, `:273` find, `:298` update, `:337` delete), health (`:151`), guid filter (`:78`)                            |
| `ical-combiner.ts`      | `combineICalFeeds` (`:379`) is the only export. Text-level merge of source calendars.                                                          |
| `calendar-fetch.ts`     | `fetchCalendarBody` (`:104`): the single size-capped, timeout-bound fetch path for every source calendar                                       |
| `safe-fetch.ts`         | SSRF-hardened `fetch` wrapper (`:59`): textual guard, DNS-rebinding guard, redirect re-validation                                              |
| `collection-service.ts` | POST logic: `processCalendarInputs` (`:57`), `buildCollectionRecord` (`:93`), `generateGuid` (`:133`), token helpers                           |
| `collection-auth.ts`    | `extractBearerToken` (`:21`), `hasValidManagementToken` (`:48`), `authorizeMutation` (`:66`). See [management-tokens.md](management-tokens.md) |
| `source-mask.ts`        | `maskSourceUrl` (`:27`) and `resolveMaskedSourceUrls` (`:58`): masked source URLs on tokenless GET, restored on PUT                            |
| `calendar-response.ts`  | iCal response builders (`:256` feed (always 200), `:286` 304, `:296` HEAD), `computeICalETag` (`:59`), param parsers                           |
| `calendar-utils.ts`     | `normalizeCalendarUrl` (`:19`), `buildCalendarSource` (`:26`), `validateCalendarUrl` (`:97`)                                                   |
| `validation.ts`         | `UUID_REGEX` (`:12`), id/name/description validators, SSRF checks (`:219`, `:239`), request validators (`:291`, `:345`)                        |
| `rate-limit.ts`         | `RateLimiter` (`:40`) plus the two shared limiters (`:140` create, `:146` feed)                                                                |
| `errors.ts`             | Error hierarchy (`:8` base, `:27` not-found, `:39` validation, `:49` unauthorized, `:56` database), `errorResponse` (`:94`)                    |
| `analytics.ts`          | Server-side GA Measurement Protocol `trackEvent` (`:28`); needs `GA_API_SECRET`                                                                |
| `gtag.ts`               | Client-side GA `trackEvent` wrapper around `window.gtag`                                                                                       |
| `utils.ts`              | `cn()` (`:6`) and the in-memory store helpers on `globalThis.calendarCollections` (`:26` onward)                                               |

## Data flow

**Create a collection.** `POST /api/collections` runs the create rate limiter, then `validateCreateCollectionRequest`, `processCalendarInputs` (which calls `validateCalendarUrl` per source), `buildCollectionRecord`, and `saveCollectionToDatabase`. The response is the only place the management token is ever returned.

**Serve a feed.** `GET /api/calendar/[guid]` runs the feed rate limiter, parses the timeout and date window, loads the collection with `findCollectionByGuidInDatabase`, calls `combineICalFeeds`, computes the ETag, and returns 304 or 200 (even when some or all sources failed; see `X-Calendar-Errors`) via the builders in `calendar-response.ts`.

## Collection ID (guid) rules

`guid` is either a UUID (exact match) or a custom slug such as `seansoreilly` (case-insensitive: `ilike` in the DB via `applyGuidFilter` at `src/lib/supabase.ts:78`, lowercased comparison in memory at `src/lib/utils.ts:19`). `UUID_REGEX` at `src/lib/validation.ts:12` is the single detection pattern; do not add another. `UBIQUITOUS_LANGUAGE.md` at the repo root defines the preferred terms (Collection, Calendar Source, Combined Feed, Partial Feed, Custom ID).

## Security headers

The static headers (X-Frame-Options, HSTS, Permissions-Policy, etc.) live in `next.config.ts` under the source pattern `/(.*)`, which covers `/api/*` too. The Content-Security-Policy is the exception: it carries a per-request nonce, so `src/proxy.ts` (Next 16's renamed middleware) generates the nonce, builds the policy with `buildCsp` in `src/lib/csp.ts`, sets it as the response header and forwards `x-nonce` plus the CSP as request headers. `script-src` is `'self' 'nonce-…' 'strict-dynamic' https://www.googletagmanager.com`, with `'unsafe-eval'` added only when `NODE_ENV === 'development'`; there is no `'unsafe-inline'` for scripts. The proxy matcher skips `_next/static`, `_next/image`, favicon/icon/opengraph-image and prefetch requests; API routes still get the CSP. Because `src/app/layout.tsx` reads `x-nonce` via `headers()`, every page renders dynamically (no static prerender). `src/__tests__/security-headers.test.ts` pins the static headers and `src/__tests__/csp-proxy.test.ts` pins the CSP.

## Google Analytics

The measurement id is hardcoded at `src/components/google-analytics.tsx:16` and injected from `src/app/layout.tsx`. The `window.gtag` type lives in the same component. Client events fire from `src/components/create-collection-form.tsx` through `src/lib/gtag.ts`: `collection_created`, `collection_creation_failed`, `collection_deleted`, `feed_url_copied`; `src/components/subscribe-buttons.tsx` sends `calendar_add_clicked` (provider only) and `src/components/download-management-details.tsx` sends `management_details_downloaded` (no params). Server-side events go through `src/lib/analytics.ts`: they are sent only when `VERCEL_ENV=production` and `GA_API_SECRET` is set, run inside `after()` so they never delay the response, are aborted after 2s, and a failed send logs `[Analytics] event dropped:` as a warning. GA answers 204 even to a wrong secret, so prove a change with the GA realtime report, not the status code. `calendar_feed_retrieved` uses a keyed hash of the guid as the GA client ID, so its daily users are the distinct active calendars; never put a guid in event params. `?notrack=1` keeps a browser out of GA, and GA does not run on `/manage/`.
