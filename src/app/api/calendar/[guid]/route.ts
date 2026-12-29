import { NextRequest, NextResponse } from 'next/server'
import { combineICalFeeds } from '../../../../lib/ical-combiner'
import { findCollectionByGuidInDatabase } from '../../../../lib/supabase'
import { validateId } from '../../../../lib/validation'
import {
  errorResponse,
  isCalendarCollectionError,
  describeErrorForLog,
} from '../../../../lib/errors'
import {
  computeICalETag,
  createCalendarHeadResponse,
  createCalendarNotModifiedResponse,
  createCalendarSuccessResponse,
  parseCalendarDateRange,
  parseCalendarTimeout,
} from '../../../../lib/calendar-response'
import { trackEvent } from '../../../../lib/analytics'
import {
  calendarFeedLimiter,
  clientKeyFromHeaders,
  rateLimitResponse,
} from '../../../../lib/rate-limit'

async function findValidatedCollection(guid: string) {
  validateId(guid)

  return await findCollectionByGuidInDatabase(guid)
}

/**
 * GET /api/calendar/[guid] - Get combined iCal feed for a collection
 *
 * This is the main endpoint for the GUID-based workflow:
 * 1. Lookup collection by GUID
 * 2. Fetch all calendar sources in parallel
 * 3. Combine into unified iCal output
 * 4. Return as .ics file
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ guid: string }> }
): Promise<NextResponse> {
  try {
    const { guid } = await params

    if (!guid) {
      return NextResponse.json({ error: 'GUID is required' }, { status: 400 })
    }

    // Best-effort per-IP rate limit on the public feed endpoint.
    const rate = calendarFeedLimiter.check(
      clientKeyFromHeaders(request.headers)
    )
    if (!rate.allowed) {
      return rateLimitResponse(rate)
    }

    // Validate query params before touching storage so malformed requests
    // stay cheap.
    const timeoutMs = parseCalendarTimeout(request.url)
    if (timeoutMs === null) {
      return NextResponse.json(
        { error: 'Timeout must be between 1000ms and 30000ms' },
        { status: 400 }
      )
    }

    const dateRange = parseCalendarDateRange(request.url)
    if (dateRange === null) {
      return NextResponse.json(
        {
          error:
            'Invalid date filter: use start/end as YYYY-MM-DD and past/future as <n>d|w|m|y (e.g. past=2w&future=3m)',
        },
        { status: 400 }
      )
    }

    try {
      const collection = await findValidatedCollection(guid)
      if (!collection) {
        trackEvent('calendar_feed_error', { error_type: 'not_found' })
        return NextResponse.json(
          { error: 'Calendar collection not found' },
          { status: 404 }
        )
      }

      const enabledCalendars = collection.calendars.filter(cal => cal.enabled)
      if (enabledCalendars.length === 0) {
        trackEvent(
          'calendar_feed_error',
          { error_type: 'no_enabled_calendars' },
          guid
        )
        return NextResponse.json(
          { error: 'No enabled calendars in collection' },
          { status: 404 }
        )
      }

      const combineResult = await combineICalFeeds(
        collection.calendars,
        timeoutMs,
        dateRange,
        collection.name
      )

      // Any number of failed sources (even all of them) still serves HTTP 200:
      // calendar clients treat non-200 as a broken subscription. Failures are
      // logged here and reported to the client in X-Calendar-Errors.
      if (combineResult.status !== 'ok') {
        console.error(
          `[Calendar API] ${combineResult.status === 'failed' ? 'All sources failed' : 'Partial feed'} for ${guid}:`,
          combineResult.errors
        )
      }
      if (combineResult.status === 'failed') {
        trackEvent(
          'calendar_feed_error',
          { error_type: 'combine_failed' },
          guid
        )
      }

      // Conditional GET: if the client already holds this exact feed (by strong
      // ETag over the combined body), return 304 with no body. The upstream
      // sources were still fetched server-side to derive the ETag; the 304 only
      // saves the client re-downloading and re-parsing the unchanged feed.
      const etag = computeICalETag(combineResult.icalContent)
      const ifNoneMatch = request.headers.get('If-None-Match')
      const notModified = ifNoneMatch !== null && ifNoneMatch === etag

      // Before the 304 return: a client that revalidates is still an active
      // calendar.
      trackEvent(
        'calendar_feed_retrieved',
        {
          events_count: combineResult.eventsCount,
          calendars_count: combineResult.calendarsProcessed,
          partial: combineResult.status === 'ok' ? 0 : 1,
          stale_sources: combineResult.staleSources,
          not_modified: notModified ? 1 : 0,
        },
        guid
      )

      if (notModified) {
        return createCalendarNotModifiedResponse(etag)
      }

      return createCalendarSuccessResponse(collection, combineResult)
    } catch (error) {
      if (isCalendarCollectionError(error)) {
        trackEvent('calendar_feed_error', { error_type: 'collection_error' })
        return errorResponse(error, false)
      }
      throw error
    }
  } catch (error) {
    console.error(
      'Error in calendar GUID endpoint:',
      describeErrorForLog(error)
    )
    trackEvent('calendar_feed_error', { error_type: 'internal_error' })

    return NextResponse.json(
      {
        error: 'Internal server error',
        message:
          'An unexpected error occurred while processing the calendar request',
      },
      { status: 500 }
    )
  }
}

/**
 * HEAD /api/calendar/[guid] - Check if collection exists and get metadata
 * Useful for clients to verify collection exists without downloading content
 */
export async function HEAD(
  request: NextRequest,
  { params }: { params: Promise<{ guid: string }> }
): Promise<NextResponse> {
  try {
    const { guid } = await params

    if (!guid) {
      return new NextResponse(null, { status: 400 })
    }

    // HEAD hits the database like GET, so it shares the feed limiter.
    const rate = calendarFeedLimiter.check(
      clientKeyFromHeaders(request.headers)
    )
    if (!rate.allowed) {
      return new NextResponse(null, {
        status: 429,
        headers: { 'Retry-After': rate.retryAfterSeconds.toString() },
      })
    }

    try {
      const collection = await findValidatedCollection(guid)
      if (!collection) {
        return new NextResponse(null, { status: 404 })
      }

      if (collection.calendars.every(cal => !cal.enabled)) {
        return new NextResponse(null, { status: 404 })
      }

      return createCalendarHeadResponse(collection)
    } catch (error) {
      // Same status the GET would give: 400 for a bad id, 503 when the
      // database is unavailable.
      if (isCalendarCollectionError(error)) {
        return new NextResponse(null, { status: error.statusCode })
      }
      throw error
    }
  } catch {
    return new NextResponse(null, { status: 500 })
  }
}
