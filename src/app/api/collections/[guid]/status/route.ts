import { NextRequest, NextResponse } from 'next/server'
import { authorizeMutation } from '../../../../../lib/collection-auth'
import {
  CollectionNotFoundError,
  errorResponse,
  isCalendarCollectionError,
  toCalendarCollectionError,
  describeErrorForLog,
} from '../../../../../lib/errors'
import {
  clientKeyFromHeaders,
  collectionStatusLimiter,
  rateLimitResponse,
} from '../../../../../lib/rate-limit'
import { checkSources } from '../../../../../lib/source-status'
import { findCollectionByGuidInDatabase } from '../../../../../lib/supabase'
import { validateId } from '../../../../../lib/validation'
import { SourceStatusResponse } from '../../../../../types/calendar'

/**
 * GET /api/collections/[guid]/status - Check each source calendar now
 *
 * Owner only (management token): it makes the server fetch every source, and
 * the errors describe calendars the public view hides. Statuses are in the
 * same order as the collection's calendars.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ guid: string }> }
): Promise<NextResponse> {
  try {
    const { guid } = await params
    const rate = collectionStatusLimiter.check(
      clientKeyFromHeaders(request.headers)
    )
    if (!rate.allowed) {
      return rateLimitResponse(rate)
    }

    validateId(guid)
    const collection = await findCollectionByGuidInDatabase(guid)
    if (!collection) {
      return errorResponse(new CollectionNotFoundError(guid), false)
    }
    authorizeMutation(collection, request.headers.get('Authorization'))

    const sources = await checkSources(collection.calendars)
    // Stamped afterwards, so no source appears to be read after the check.
    const body: SourceStatusResponse = {
      checkedAt: new Date().toISOString(),
      sources,
    }
    return NextResponse.json(body, {
      headers: { 'Cache-Control': 'private, no-store' },
    })
  } catch (error) {
    if (isCalendarCollectionError(error)) {
      return errorResponse(error, false)
    }
    console.error('Error checking sources:', describeErrorForLog(error))
    return errorResponse(
      toCalendarCollectionError(error, 'check_sources'),
      false
    )
  }
}
