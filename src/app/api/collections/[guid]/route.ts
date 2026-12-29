import { NextRequest, NextResponse } from 'next/server'
import {
  CalendarCollection,
  CalendarSource,
  UpdateCollectionRequest,
} from '../../../../types/calendar'
import { buildCalendarSource } from '../../../../lib/calendar-utils'
import {
  deleteCollectionFromDatabase,
  updateCollectionInDatabase,
  findCollectionByGuidInDatabase,
} from '../../../../lib/supabase'
import {
  validateId,
  validateCollectionUpdateRequest,
} from '../../../../lib/validation'
import {
  CollectionNotFoundError,
  errorResponse,
  isCalendarCollectionError,
  toCalendarCollectionError,
  describeErrorForLog,
} from '../../../../lib/errors'
import {
  authorizeMutation,
  hasValidManagementToken,
} from '../../../../lib/collection-auth'
import {
  maskSources,
  resolveMaskedSourceUrls,
} from '../../../../lib/source-mask'
import { stripManagementToken } from '../../../../lib/collection-service'
import { parseJsonBody } from '../../../../lib/request-body'
import {
  clientKeyFromHeaders,
  collectionMutateLimiter,
  collectionReadLimiter,
  rateLimitResponse,
} from '../../../../lib/rate-limit'

/**
 * GET /api/collections/[guid] - Get specific collection
 *
 * Source URLs often embed secrets (Google private keys, signed links), so
 * they are returned masked unless the request carries the collection's
 * management token. `urlsMasked` tells the client which form it received.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ guid: string }> }
): Promise<NextResponse> {
  try {
    const { guid } = await params
    // Reads cost a database lookup and confirm whether an id exists; cap them
    // so guessable custom ids cannot be enumerated at full speed.
    const rate = collectionReadLimiter.check(
      clientKeyFromHeaders(request.headers)
    )
    if (!rate.allowed) {
      return rateLimitResponse(rate)
    }

    // Validate ID format (UUID or custom ID)
    try {
      validateId(guid)
    } catch (error) {
      if (isCalendarCollectionError(error)) {
        return errorResponse(error)
      }
      throw error
    }

    const collection = await findCollectionByGuidInDatabase(guid)

    if (!collection) {
      return errorResponse(new CollectionNotFoundError(guid), false)
    }

    // Never expose the management token on read paths.
    const publicView = stripManagementToken(collection)
    if (
      hasValidManagementToken(collection, request.headers.get('Authorization'))
    ) {
      return NextResponse.json({ ...publicView, urlsMasked: false })
    }
    return NextResponse.json({
      ...publicView,
      calendars: maskSources(publicView.calendars),
      urlsMasked: true,
    })
  } catch (error) {
    console.error('Error fetching collection:', describeErrorForLog(error))
    const appError = toCalendarCollectionError(error, 'fetch_collection')
    return errorResponse(appError, false)
  }
}

/**
 * PUT /api/collections/[guid] - Update collection
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ guid: string }> }
): Promise<NextResponse> {
  try {
    const { guid } = await params
    const rate = collectionMutateLimiter.check(
      clientKeyFromHeaders(request.headers)
    )
    if (!rate.allowed) {
      return rateLimitResponse(rate)
    }

    const body = await parseJsonBody<UpdateCollectionRequest>(request)

    if (!guid) {
      return NextResponse.json({ error: 'GUID is required' }, { status: 400 })
    }

    // Validate ID format and request body (shared with POST — enforces length
    // caps and control-char/CRLF rejection so a PUT'd name/description can't be
    // used to inject response headers downstream).
    try {
      validateId(guid)
      validateCollectionUpdateRequest(body)
    } catch (error) {
      if (isCalendarCollectionError(error)) {
        return errorResponse(error)
      }
      throw error
    }

    // Ownership check: fetch the collection to read its stored token. A 404 here
    // (no such collection) is returned before any auth error so we don't leak
    // existence. authorizeMutation() denies (403) legacy tokenless collections
    // and otherwise requires a matching Authorization: Bearer <token> header.
    const existing = await findCollectionByGuidInDatabase(guid)
    if (!existing) {
      return errorResponse(new CollectionNotFoundError(guid), false)
    }
    try {
      authorizeMutation(existing, request.headers.get('Authorization'))
    } catch (error) {
      if (isCalendarCollectionError(error)) {
        return errorResponse(error)
      }
      throw error
    }

    // Prepare update object
    const updates: Partial<CalendarCollection> = {}
    if (body.name !== undefined) updates.name = body.name
    if (body.description !== undefined) updates.description = body.description
    if (body.calendars !== undefined) {
      // A client that loaded the collection without its token holds masked
      // URLs; an unchanged masked URL keeps the stored original.
      let resolved: NonNullable<UpdateCollectionRequest['calendars']>
      try {
        resolved = resolveMaskedSourceUrls(body.calendars, existing.calendars)
      } catch (error) {
        if (isCalendarCollectionError(error)) {
          return errorResponse(error)
        }
        throw error
      }
      const processedCalendars: CalendarSource[] =
        resolved.map(buildCalendarSource)

      updates.calendars = processedCalendars
    }

    // Update in database. updateCollectionInDatabase returns null when no row
    // matched, so we can map that straight to 404 without a pre-lookup.
    const updatedCollection = await updateCollectionInDatabase(guid, updates)

    if (!updatedCollection) {
      return errorResponse(new CollectionNotFoundError(guid), false)
    }

    // Never expose the management token on the update response.
    return NextResponse.json(stripManagementToken(updatedCollection))
  } catch (error) {
    console.error('Error updating collection:', describeErrorForLog(error))
    const appError = toCalendarCollectionError(error, 'update_collection')
    return errorResponse(appError, false)
  }
}

/**
 * DELETE /api/collections/[guid] - Delete collection
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ guid: string }> }
): Promise<NextResponse> {
  try {
    const { guid } = await params
    const rate = collectionMutateLimiter.check(
      clientKeyFromHeaders(request.headers)
    )
    if (!rate.allowed) {
      return rateLimitResponse(rate)
    }

    if (!guid) {
      return NextResponse.json({ error: 'GUID is required' }, { status: 400 })
    }

    // Validate ID format (UUID or custom ID)
    try {
      validateId(guid)
    } catch (error) {
      if (isCalendarCollectionError(error)) {
        return errorResponse(error)
      }
      throw error
    }

    // Ownership check: fetch to read the stored token before deleting. 404 is
    // returned ahead of any auth error so existence isn't leaked.
    // authorizeMutation() denies (403) legacy tokenless collections and
    // otherwise requires a matching Authorization: Bearer <token> header.
    const existing = await findCollectionByGuidInDatabase(guid)
    if (!existing) {
      return errorResponse(new CollectionNotFoundError(guid), false)
    }
    try {
      authorizeMutation(existing, request.headers.get('Authorization'))
    } catch (error) {
      if (isCalendarCollectionError(error)) {
        return errorResponse(error)
      }
      throw error
    }

    // Delete from database. deleteCollectionFromDatabase returns false when no
    // row matched, so that maps straight to 404 without a pre-lookup.
    const deleted = await deleteCollectionFromDatabase(guid)

    if (!deleted) {
      return errorResponse(new CollectionNotFoundError(guid), false)
    }

    return NextResponse.json({
      message: 'Collection deleted successfully',
      guid,
    })
  } catch (error) {
    console.error('Error deleting collection:', describeErrorForLog(error))
    const appError = toCalendarCollectionError(error, 'delete_collection')
    return errorResponse(appError, false)
  }
}
