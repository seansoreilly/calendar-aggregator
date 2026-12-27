import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { GET, HEAD } from '../../app/api/calendar/[guid]/route'
import {
  CalendarCollection,
  CalendarSource,
  CombineResult,
} from '../../types/calendar'
import { computeICalETag } from '../../lib/calendar-response'
import { DatabaseOperationError } from '../../lib/errors'

vi.mock('../../lib/supabase', () => ({
  findCollectionByGuidInDatabase: vi.fn(),
}))

vi.mock('../../lib/ical-combiner', () => ({
  combineICalFeeds: vi.fn(),
}))

vi.mock('../../lib/analytics', () => ({ trackEvent: vi.fn() }))

import { trackEvent } from '../../lib/analytics'
import { findCollectionByGuidInDatabase } from '../../lib/supabase'
import { combineICalFeeds } from '../../lib/ical-combiner'

const mockFind = vi.mocked(findCollectionByGuidInDatabase)
const mockCombine = vi.mocked(combineICalFeeds)

const BASE_SOURCE: CalendarSource = {
  id: 1,
  url: 'https://example.com/cal.ics',
  name: 'Source 1',
  color: '#3b82f6',
  enabled: true,
  createdAt: new Date().toISOString(),
  syncStatus: 'idle',
}

const DISABLED_SOURCE: CalendarSource = { ...BASE_SOURCE, enabled: false }

const BASE_COLLECTION: CalendarCollection = {
  guid: 'test-guid',
  name: 'My Calendar',
  description: 'Test collection',
  calendars: [BASE_SOURCE],
  createdAt: new Date().toISOString(),
}

const MOCK_ICAL = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:-//Test//Test//EN',
  'BEGIN:VEVENT',
  'UID:event1@test',
  'SUMMARY:Test Event',
  'DTSTART:20240101T090000Z',
  'DTEND:20240101T100000Z',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n')

function makeCombineResult(
  overrides: Partial<CombineResult> = {}
): CombineResult {
  return {
    success: true,
    status: 'ok',
    icalContent: MOCK_ICAL,
    eventsCount: 1,
    calendarsProcessed: 1,
    errors: [],
    warnings: [],
    staleSources: 0,
    ...overrides,
  }
}

function makeRequest(
  guid: string,
  searchParams?: Record<string, string>,
  headers?: Record<string, string>
): {
  request: NextRequest
  params: Promise<{ guid: string }>
} {
  const url = new URL(`http://localhost:3000/api/calendar/${guid}`)
  if (searchParams) {
    Object.entries(searchParams).forEach(([k, v]) => url.searchParams.set(k, v))
  }
  return {
    request: headers
      ? new NextRequest(url.toString(), { headers })
      : new NextRequest(url.toString()),
    params: Promise.resolve({ guid }),
  }
}

describe('GET /api/calendar/[guid]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('validation', () => {
    it('returns 400 when guid is empty', async () => {
      const { request, params } = makeRequest('')
      const response = await GET(request, { params })
      expect(response.status).toBe(400)
    })

    it('returns 400 for an invalid ID format', async () => {
      // Starts with dash — invalid custom ID
      const { request, params } = makeRequest('-bad-id')
      const response = await GET(request, { params })
      expect(response.status).toBe(400)
    })

    it('returns 400 when timeout is below minimum', async () => {
      mockFind.mockResolvedValue(BASE_COLLECTION)
      const { request, params } = makeRequest('test-collection', {
        timeout: '500',
      })
      const response = await GET(request, { params })
      expect(response.status).toBe(400)
      const body = await response.json()
      expect(body.error).toContain('Timeout')
    })

    it('returns 400 when timeout is above maximum', async () => {
      mockFind.mockResolvedValue(BASE_COLLECTION)
      const { request, params } = makeRequest('test-collection', {
        timeout: '99999',
      })
      const response = await GET(request, { params })
      expect(response.status).toBe(400)
    })

    it.each([
      { start: '2024-13-01' },
      { start: '2024-02-30' },
      { end: 'next-week' },
      { past: '2x' },
      { past: '0d' },
      { future: '' },
      { start: '2024-06-10', end: '2024-06-01' },
    ])('returns 400 for invalid date filter %o', async query => {
      mockFind.mockResolvedValue(BASE_COLLECTION)
      const { request, params } = makeRequest('test-collection', query)
      const response = await GET(request, { params })
      expect(response.status).toBe(400)
      const body = await response.json()
      expect(body.error).toContain('date filter')
      expect(mockCombine).not.toHaveBeenCalled()
    })

    it('rejects invalid date filters before looking up the collection', async () => {
      const { request, params } = makeRequest('test-collection', {
        past: 'bogus',
      })
      const response = await GET(request, { params })
      expect(response.status).toBe(400)
      expect(mockFind).not.toHaveBeenCalled()
    })
  })

  describe('collection lookup', () => {
    it('returns 404 when collection does not exist', async () => {
      mockFind.mockResolvedValue(null)
      const { request, params } = makeRequest('missing-collection')
      const response = await GET(request, { params })
      expect(response.status).toBe(404)
      const body = await response.json()
      expect(body.error).toContain('not found')
    })

    it('returns 404 when all calendars are disabled', async () => {
      mockFind.mockResolvedValue({
        ...BASE_COLLECTION,
        calendars: [DISABLED_SOURCE],
      })
      const { request, params } = makeRequest('test-collection')
      const response = await GET(request, { params })
      expect(response.status).toBe(404)
      const body = await response.json()
      expect(body.error).toContain('No enabled calendars')
    })
  })

  describe('successful feed', () => {
    it('returns 200 with text/calendar content type', async () => {
      mockFind.mockResolvedValue(BASE_COLLECTION)
      mockCombine.mockResolvedValue(makeCombineResult())

      const { request, params } = makeRequest('test-collection')
      const response = await GET(request, { params })

      expect(response.status).toBe(200)
      expect(response.headers.get('Content-Type')).toContain('text/calendar')
      const body = await response.text()
      expect(body).toContain('BEGIN:VCALENDAR')
      expect(body).toContain('SUMMARY:Test Event')
    })

    it('sets Content-Disposition with sanitized collection name', async () => {
      mockFind.mockResolvedValue({
        ...BASE_COLLECTION,
        name: 'My Calendar & Events!',
      })
      mockCombine.mockResolvedValue(makeCombineResult())

      const { request, params } = makeRequest('test-collection')
      const response = await GET(request, { params })

      const disposition = response.headers.get('Content-Disposition')
      expect(disposition).toContain('attachment')
      expect(disposition).toContain('.ics')
      // Special chars replaced with dashes
      expect(disposition).not.toContain('&')
      expect(disposition).not.toContain('!')
    })

    it('sets event count and sources headers', async () => {
      mockFind.mockResolvedValue(BASE_COLLECTION)
      mockCombine.mockResolvedValue(makeCombineResult({ eventsCount: 5 }))

      const { request, params } = makeRequest('test-collection')
      const response = await GET(request, { params })

      expect(response.headers.get('X-Calendar-Events-Count')).toBe('5')
      expect(response.headers.get('X-Calendar-Sources-Processed')).toBe('1')
      expect(response.headers.get('X-Calendar-Sources-Total')).toBe('1')
    })

    it('sets warnings header when warnings are present', async () => {
      mockFind.mockResolvedValue(BASE_COLLECTION)
      mockCombine.mockResolvedValue(
        makeCombineResult({
          eventsCount: 0,
          warnings: ['No events found in calendar: Source 1'],
        })
      )

      const { request, params } = makeRequest('test-collection')
      const response = await GET(request, { params })

      expect(response.status).toBe(200)
      const warnings = response.headers.get('X-Calendar-Warnings')
      expect(warnings).toBeTruthy()
      expect(JSON.parse(warnings ?? '')).toContain(
        'No events found in calendar: Source 1'
      )
    })

    it('passes custom timeout to combineICalFeeds', async () => {
      mockFind.mockResolvedValue(BASE_COLLECTION)
      mockCombine.mockResolvedValue(makeCombineResult())

      const { request, params } = makeRequest('test-collection', {
        timeout: '8000',
      })
      await GET(request, { params })

      expect(mockCombine).toHaveBeenCalledWith(
        BASE_COLLECTION.calendars,
        8000,
        undefined,
        BASE_COLLECTION.name
      )
    })

    it('defaults the per-source timeout to 5000ms', async () => {
      mockFind.mockResolvedValue(BASE_COLLECTION)
      mockCombine.mockResolvedValue(makeCombineResult())

      const { request, params } = makeRequest('test-collection')
      await GET(request, { params })

      expect(mockCombine.mock.calls[0]?.[1]).toBe(5000)
    })

    it('passes a parsed date range to combineICalFeeds', async () => {
      mockFind.mockResolvedValue(BASE_COLLECTION)
      mockCombine.mockResolvedValue(makeCombineResult())

      const { request, params } = makeRequest('test-collection', {
        start: '2024-06-01',
        end: '2024-06-30',
      })
      const response = await GET(request, { params })

      expect(response.status).toBe(200)
      expect(mockCombine).toHaveBeenCalledWith(
        BASE_COLLECTION.calendars,
        5000,
        {
          lower: new Date('2024-06-01T00:00:00.000Z'),
          upper: new Date('2024-07-01T00:00:00.000Z'),
        },
        BASE_COLLECTION.name
      )
    })

    it('passes a relative window to combineICalFeeds', async () => {
      mockFind.mockResolvedValue(BASE_COLLECTION)
      mockCombine.mockResolvedValue(makeCombineResult())

      const { request, params } = makeRequest('test-collection', {
        past: '2w',
        future: '3m',
      })
      await GET(request, { params })

      const range = mockCombine.mock.calls[0]?.[2]
      expect(range?.lower).toBeInstanceOf(Date)
      expect(range?.upper).toBeInstanceOf(Date)
      expect(range?.lower?.getTime()).toBeLessThan(Date.now())
      expect(range?.upper?.getTime()).toBeGreaterThan(Date.now())
    })

    it('accepts UUID as guid', async () => {
      const uuid = '550e8400-e29b-41d4-a716-446655440000'
      mockFind.mockResolvedValue({ ...BASE_COLLECTION, guid: uuid })
      mockCombine.mockResolvedValue(makeCombineResult())

      const { request, params } = makeRequest(uuid)
      const response = await GET(request, { params })

      expect(response.status).toBe(200)
    })
  })

  describe('conditional GET (ETag / If-None-Match)', () => {
    it('sets a strong ETag matching the sha-256 of the body on 200', async () => {
      mockFind.mockResolvedValue(BASE_COLLECTION)
      mockCombine.mockResolvedValue(makeCombineResult())

      const { request, params } = makeRequest('test-collection')
      const response = await GET(request, { params })

      const etag = response.headers.get('ETag')
      expect(etag).toBe(computeICalETag(MOCK_ICAL))
      // Strong validator: quoted, no weak "W/" prefix.
      expect(etag?.startsWith('"')).toBe(true)
      expect(etag?.startsWith('W/')).toBe(false)
    })

    it('sets an ETag on partial responses', async () => {
      mockFind.mockResolvedValue(BASE_COLLECTION)
      mockCombine.mockResolvedValue(
        makeCombineResult({
          success: false,
          status: 'partial',
          errors: ['Failed to fetch calendar "Source 2": timeout'],
        })
      )

      const { request, params } = makeRequest('test-collection')
      const response = await GET(request, { params })

      expect(response.status).toBe(200)
      expect(response.headers.get('ETag')).toBe(computeICalETag(MOCK_ICAL))
    })

    it('returns 304 with empty body when If-None-Match matches', async () => {
      mockFind.mockResolvedValue(BASE_COLLECTION)
      mockCombine.mockResolvedValue(makeCombineResult())

      const { request, params } = makeRequest('test-collection', undefined, {
        'If-None-Match': computeICalETag(MOCK_ICAL),
      })
      const response = await GET(request, { params })

      expect(response.status).toBe(304)
      expect(response.headers.get('ETag')).toBe(computeICalETag(MOCK_ICAL))
      expect(response.headers.get('Cache-Control')).toBeTruthy()
      const body = await response.text()
      expect(body).toBe('')
    })

    it('returns 200 with body when If-None-Match does not match', async () => {
      mockFind.mockResolvedValue(BASE_COLLECTION)
      mockCombine.mockResolvedValue(makeCombineResult())

      const { request, params } = makeRequest('test-collection', undefined, {
        'If-None-Match': '"stale-etag"',
      })
      const response = await GET(request, { params })

      expect(response.status).toBe(200)
      const body = await response.text()
      expect(body).toContain('BEGIN:VCALENDAR')
    })
  })

  describe('analytics', () => {
    it.each([
      ['a full response', undefined, 200, 0],
      ['a 304', { 'If-None-Match': computeICalETag(MOCK_ICAL) }, 304, 1],
    ])(
      'counts %s as a retrieved feed, without the guid in the params',
      async (_label, headers, status, notModified) => {
        vi.mocked(trackEvent).mockClear()
        mockFind.mockResolvedValue(BASE_COLLECTION)
        mockCombine.mockResolvedValue(makeCombineResult())
        const { request, params } = makeRequest('test-guid', undefined, headers)
        const response = await GET(request, { params })

        expect(response.status).toBe(status)
        expect(trackEvent).toHaveBeenCalledTimes(1)
        const [name, eventParams, guid] =
          vi.mocked(trackEvent).mock.calls[0] ?? []
        expect(name).toBe('calendar_feed_retrieved')
        expect(eventParams).toMatchObject({ not_modified: notModified })
        expect(JSON.stringify(eventParams)).not.toContain('test-guid')
        expect(guid).toBe('test-guid')
      }
    )
  })

  describe('partial and total failure', () => {
    it('returns 200 with partial content when some calendars fail', async () => {
      mockFind.mockResolvedValue(BASE_COLLECTION)
      mockCombine.mockResolvedValue(
        makeCombineResult({
          success: false,
          status: 'partial',
          errors: ['Failed to fetch calendar "Source 2": timeout'],
        })
      )

      const { request, params } = makeRequest('test-collection')
      const response = await GET(request, { params })

      expect(response.status).toBe(200)
      expect(response.headers.get('Content-Type')).toContain('text/calendar')
      const errors = response.headers.get('X-Calendar-Errors')
      expect(JSON.parse(errors ?? '')).toHaveLength(1)
    })

    it('returns 200 with an empty calendar when all calendars fail to fetch', async () => {
      const EMPTY_ICAL = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR'
      mockFind.mockResolvedValue(BASE_COLLECTION)
      mockCombine.mockResolvedValue(
        makeCombineResult({
          success: false,
          status: 'failed',
          icalContent: EMPTY_ICAL,
          eventsCount: 0,
          calendarsProcessed: 0,
          errors: ['Failed to fetch calendar "Source 1": Network error'],
        })
      )

      const { request, params } = makeRequest('test-collection')
      const response = await GET(request, { params })

      expect(response.status).toBe(200)
      expect(response.headers.get('Content-Type')).toContain('text/calendar')
      expect(response.headers.get('X-Calendar-Events-Count')).toBe('0')
      const errors = response.headers.get('X-Calendar-Errors')
      expect(JSON.parse(errors ?? '')).toHaveLength(1)
      expect(await response.text()).toBe(EMPTY_ICAL)
    })

    it('omits X-Calendar-Errors when every source succeeds', async () => {
      mockFind.mockResolvedValue(BASE_COLLECTION)
      mockCombine.mockResolvedValue(makeCombineResult())

      const { request, params } = makeRequest('test-collection')
      const response = await GET(request, { params })

      expect(response.status).toBe(200)
      expect(response.headers.get('X-Calendar-Errors')).toBeNull()
    })
  })
})

describe('HEAD /api/calendar/[guid]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 200 with metadata headers when collection exists', async () => {
    mockFind.mockResolvedValue(BASE_COLLECTION)
    const { request, params } = makeRequest('test-collection')
    const response = await HEAD(request, { params })

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('text/calendar')
    expect(response.headers.get('X-Collection-Name')).toBe('My Calendar')
    expect(response.headers.get('X-Calendar-Sources-Count')).toBe('1')
  })

  it('returns 404 when collection does not exist', async () => {
    mockFind.mockResolvedValue(null)
    const { request, params } = makeRequest('missing-collection')
    const response = await HEAD(request, { params })
    expect(response.status).toBe(404)
  })

  it('returns 404 when all calendars are disabled', async () => {
    mockFind.mockResolvedValue({
      ...BASE_COLLECTION,
      calendars: [DISABLED_SOURCE],
    })
    const { request, params } = makeRequest('test-collection')
    const response = await HEAD(request, { params })
    expect(response.status).toBe(404)
  })

  it('returns 400 for invalid ID', async () => {
    const { request, params } = makeRequest('-invalid')
    const response = await HEAD(request, { params })
    expect(response.status).toBe(400)
  })

  it('does not call combineICalFeeds', async () => {
    mockFind.mockResolvedValue(BASE_COLLECTION)
    const { request, params } = makeRequest('test-collection')
    await HEAD(request, { params })
    expect(mockCombine).not.toHaveBeenCalled()
  })

  it('returns 503 (not 400) when the database is unavailable', async () => {
    mockFind.mockRejectedValue(
      new DatabaseOperationError('find', new Error('connection refused'))
    )
    const { request, params } = makeRequest('test-collection')
    const response = await HEAD(request, { params })
    expect(response.status).toBe(503)
  })
})

// Header values must be ByteStrings: a code point above U+00FF throws a
// TypeError. Names are user-chosen, so a curly apostrophe or an emoji used to
// turn a partial feed (and every HEAD) into a 500.
describe('non-Latin-1 names in response headers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const UNICODE_NAME = 'Sean’s ☕ calendar – 日本'

  it('GET still serves 200 when an error names a non-Latin-1 source', async () => {
    mockFind.mockResolvedValue(BASE_COLLECTION)
    mockCombine.mockResolvedValue(
      makeCombineResult({
        success: false,
        status: 'partial',
        errors: [`Failed to fetch calendar "${UNICODE_NAME}": timeout`],
        warnings: [`No events found in calendar: ${UNICODE_NAME}`],
      })
    )

    const { request, params } = makeRequest('test-collection')
    const response = await GET(request, { params })

    expect(response.status).toBe(200)
    const errors = JSON.parse(
      response.headers.get('X-Calendar-Errors') ?? ''
    ) as string[]
    expect(errors[0]).toContain(UNICODE_NAME)
    const warnings = JSON.parse(
      response.headers.get('X-Calendar-Warnings') ?? ''
    ) as string[]
    expect(warnings[0]).toContain(UNICODE_NAME)
  })

  it('HEAD serves 200 for a collection with a non-Latin-1 name', async () => {
    mockFind.mockResolvedValue({
      ...BASE_COLLECTION,
      name: UNICODE_NAME,
      description: UNICODE_NAME,
    })
    const { request, params } = makeRequest('test-collection')
    const response = await HEAD(request, { params })

    expect(response.status).toBe(200)
    expect(
      decodeURIComponent(response.headers.get('X-Collection-Name') ?? '')
    ).toBe(UNICODE_NAME)
    expect(
      decodeURIComponent(response.headers.get('X-Collection-Description') ?? '')
    ).toBe(UNICODE_NAME)
  })

  it('HEAD leaves plain ASCII names readable', async () => {
    mockFind.mockResolvedValue({ ...BASE_COLLECTION, name: 'Team 100% (A&B)' })
    const { request, params } = makeRequest('test-collection')
    const response = await HEAD(request, { params })
    expect(response.headers.get('X-Collection-Name')).toBe('Team 100%25 (A&B)')
    expect(
      decodeURIComponent(response.headers.get('X-Collection-Name') ?? '')
    ).toBe('Team 100% (A&B)')
  })
})
