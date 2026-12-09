# Management tokens and rate limiting

Read this before touching PUT/DELETE on collections, the manage UI, or the limiters.

## Tokens

- Column `management_token` (text, nullable) on `collections`, added by `migrations/004_add_management_token.sql`.
- Generated at create time by `generateManagementToken` (`src/lib/collection-service.ts:89`) and stored via `buildCollectionRecord`.
- Stored as `sha256:<hex>` (`hashManagementToken`, `collection-auth.ts`, applied in `saveCollectionToDatabase`); older rows still hold the raw token and are accepted by `authorizeMutation`. Never log or return the stored value.
- Returned **once**, in the `POST /api/collections` response. GET responses strip it with `stripManagementToken` (`src/lib/collection-service.ts:126`).
- PUT and DELETE on `/api/collections/[guid]` call `authorizeMutation` (`src/lib/collection-auth.ts:51`) with the `Authorization: Bearer <token>` header. Comparison is constant-time.
- **Legacy rows** with a null token (created before migration 004) are immutable via the API: `authorizeMutation` throws `ForbiddenError` (403). Backfill a token in the DB to make one editable again (`seansoreilly` has been backfilled).

## Source URL masking

Source URLs often embed secrets (Google `private-<key>`, signed query strings), so `GET /api/collections/[guid]` masks them unless the request carries the token (`hasValidManagementToken`, `src/lib/collection-auth.ts:48`). `maskSourceUrl` (`src/lib/source-mask.ts:27`) keeps scheme, host and a calendar-looking file name, e.g. `https://calendar.google.com/…/basic.ics`; the response sets `urlsMasked`. On PUT, `resolveMaskedSourceUrls` (`:58`) swaps each unchanged masked URL back to the stored original (same position first, each stored source used once) and returns 400 for a masked URL that matches nothing, so a client that round-trips a tokenless GET never overwrites real URLs. Legacy tokenless rows are always masked.

- Failures raise `UnauthorizedError` (`src/lib/errors.ts:49`), which becomes HTTP 401.

## Manage UI

`src/app/manage/[guid]/page.tsx` renders `src/components/manage-collection-form.tsx`. The form caches the token in `localStorage` (`tokenStorageKey` in `src/lib/collection-form.ts`, key `calendar-aggregator:token:<guid>`); the create form writes the same key right after creation. On load the form sends the cached token as a bearer header so the owner sees full source URLs, and shows a notice when the response has `urlsMasked: true`.

## Rate limiting

`src/lib/rate-limit.ts` is a best-effort in-memory sliding window keyed by client IP (`clientKeyFromHeaders`, `:94`). It only counts requests that hit the same warm instance, so treat it as abuse damping, not a guarantee. Vercel overwrites `x-forwarded-for`, so clients cannot spoof the key. Every public route that reads the database is limited:

| Limiter                   | Route                                  | Default       | Env override                |
| ------------------------- | -------------------------------------- | ------------- | --------------------------- |
| `collectionCreateLimiter` | `POST /api/collections`                | 10 per minute | `RATE_LIMIT_CREATE_PER_MIN` |
| `calendarFeedLimiter`     | `GET`/`HEAD /api/calendar/[guid]`      | 60 per minute | `RATE_LIMIT_FEED_PER_MIN`   |
| `collectionReadLimiter`   | `GET /api/collections/[guid]`          | 60 per minute | `RATE_LIMIT_READ_PER_MIN`   |
| `collectionMutateLimiter` | `PUT`/`DELETE /api/collections/[guid]` | 30 per minute | `RATE_LIMIT_MUTATE_PER_MIN` |

`rateLimitResponse` (`:111`) returns 429 with `Retry-After`. Tests: `src/__tests__/rate-limit.test.ts` and `src/__tests__/integration/collection-auth.test.ts`.
