// Calendar source configuration
export interface CalendarSource {
  id: number
  url: string
  name: string
  color: string
  enabled: boolean
  createdAt: string
  updatedAt?: string
  lastSyncAt?: string
  syncStatus?: 'idle' | 'syncing' | 'error' | 'success'
  errorMessage?: string
}

// Calendar collection for GUID-based workflow
export interface CalendarCollection {
  guid: string
  name: string
  description?: string
  calendars: CalendarSource[]
  createdAt: string
  updatedAt?: string
  // Opaque bearer token authorizing mutations. Present on freshly-created
  // collections and returned ONCE in the POST response; it is stripped from all
  // GET responses (see mapRow / serialization). Legacy collections have none.
  managementToken?: string
}

// Extended interface for database storage with Supabase

// iCal combiner result.
// `status` is the explicit tri-state outcome of a combine:
//   - 'ok'      → every enabled source fetched OK
//   - 'partial' → at least one source failed, but there is something to serve
//                 (another source, or a failed source's last good copy)
//   - 'failed'  → no source could be fetched and none has a last good copy
//                 (icalContent is an empty VCALENDAR)
// The feed route serves HTTP 200 for all three; failures are reported in the
// X-Calendar-Errors header so a flaky source never breaks a subscription.
// `success` is retained for compatibility and is equivalent to status === 'ok'.
export type CombineStatus = 'ok' | 'partial' | 'failed'

export interface CombineResult {
  success: boolean
  status: CombineStatus
  icalContent: string
  eventsCount: number
  calendarsProcessed: number
  errors: string[]
  warnings: string[]
  /** Failed sources whose last good copy was served instead. */
  staleSources: number
}

/**
 * Result of checking one source calendar for its owner. `lastGoodAt` and
 * `eventCount` always describe the same successful read: the one just made, or
 * the cached last good copy. The count is before duplicates and date filters.
 */
export type SourceStatus =
  | { state: 'ok'; lastGoodAt: string; eventCount: number }
  | { state: 'disabled' }
  | {
      state: 'failing'
      error: string
      lastGoodAt: string | null
      eventCount: number | null
    }

/** Statuses are in the same order as the collection's calendars. */
export interface SourceStatusResponse {
  /** ISO time this check ran. */
  checkedAt: string
  sources: SourceStatus[]
}

/**
 * Optional half-open window [lower, upper) applied to the combined feed.
 * Either bound may be absent. Built by `parseCalendarDateRange` from the
 * feed URL's start/end/past/future query params.
 */
export interface CalendarDateRange {
  lower?: Date
  upper?: Date
}

// API request types for collections
export interface CreateCollectionRequest {
  name: string
  description?: string
  customId?: string
  calendars: Array<{
    url: string
    name: string
    color?: string
    enabled?: boolean
  }>
}

export interface UpdateCollectionRequest {
  name?: string
  description?: string
  calendars?: Array<{
    url: string
    name: string
    color?: string
    enabled?: boolean
  }>
}

// Public (GET-facing) collection shape returned by the collections API —
// the management token is never included. Mirrors collection-service.ts's
// PublicCollection but is declared here for use by client components.
export type PublicCollectionResponse = Omit<
  CalendarCollection,
  'managementToken'
> & {
  // GET only: true when source URLs are masked because the request carried
  // no valid management token (see src/lib/source-mask.ts).
  urlsMasked?: boolean
}

// Error body shape returned by the collections API on non-2xx responses.
export interface ApiErrorBody {
  error?: string
  code?: string
  details?: unknown
}
