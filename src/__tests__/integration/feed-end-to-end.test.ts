/**
 * End-to-end regression tests: create a collection through the real POST
 * route (in-memory storage, no Supabase env), then read its feed through the
 * real GET/HEAD routes with the real combiner. Only the network is stubbed.
 *
 * The feed body is pinned to the same golden files as the combiner-level
 * regression suite, so any default-output change is caught at the HTTP layer
 * too — including changes to headers, status codes and conditional GET.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST as createCollection } from '../../app/api/collections/route'
import {
  GET as getCollection,
  PUT as updateCollection,
} from '../../app/api/collections/[guid]/route'
import {
  GET as getFeed,
  HEAD as headFeed,
} from '../../app/api/calendar/[guid]/route'
import {
  calendarFeedLimiter,
  collectionCreateLimiter,
} from '../../lib/rate-limit'
import { computeICalETag } from '../../lib/calendar-response'
import type { CalendarSource } from '../../types/calendar'

// Creation-time URL validation would hit the network; everything else is real.
vi.mock('../../lib/calendar-utils', async () => {
  const actual = await vi.importActual('../../lib/calendar-utils')
  return {
    ...actual,
    validateCalendarUrl: vi.fn().mockResolvedValue({
      isValid: true,
      statusCode: 200,
      contentType: 'text/calendar',
      hasCalendarData: true,
      eventCount: 5,
      responseTime: 10,
    }),
  }
})

const FIXTURES = join(__dirname, '..', 'fixtures', 'regression')
const WORK_URL = 'https://work.example.com/work.ics'
const PERSONAL_URL = 'https://personal.example.com/personal.ics'

function fixture(name: string): string {
  return readFileSync(join(FIXTURES, name), 'utf8')
}

function stubFetchByUrl(bodies: Record<string, string>): void {
  vi.mocked(fetch).mockImplementation(async input => {
    const url = typeof input === 'string' ? input : input.toString()
    const body = bodies[url]
    if (body === undefined) throw new Error(`connect ECONNREFUSED ${url}`)
    return new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'text/calendar' },
    })
  })
}

function jsonRequest(
  url: string,
  method: string,
  body?: unknown,
  token?: string
): NextRequest {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
  }
  if (token) headers['authorization'] = `Bearer ${token}`
  const init: ConstructorParameters<typeof NextRequest>[1] = { method, headers }
  if (body !== undefined) init.body = JSON.stringify(body)
  return new NextRequest(url, init)
}

function feedRequest(
  guid: string,
  query = '',
  headers: Record<string, string> = {},
  method = 'GET'
): NextRequest {
  return new NextRequest(`http://localhost:3000/api/calendar/${guid}${query}`, {
    method,
    headers,
  })
}

function params(guid: string): { params: Promise<{ guid: string }> } {
  return { params: Promise.resolve({ guid }) }
}

interface Created {
  guid: string
  managementToken: string
}

async function createWorkPersonal(
  overrides: Record<string, unknown> = {}
): Promise<Created> {
  const res = await createCollection(
    jsonRequest('http://localhost:3000/api/collections', 'POST', {
      name: 'Sean - All (test)',
      description: 'Regression fixture collection',
      calendars: [
        { url: WORK_URL, name: 'Work', color: '#ef4444' },
        { url: PERSONAL_URL, name: 'Personal' },
      ],
      ...overrides,
    })
  )
  expect(res.status).toBe(201)
  return (await res.json()) as Created
}

describe('regression: feed end to end (POST → store → GET feed)', () => {
  beforeEach(() => {
    globalThis.calendarCollections = []
    collectionCreateLimiter.reset()
    calendarFeedLimiter.reset()
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('serves the golden combined feed with the expected headers', async () => {
    const { guid } = await createWorkPersonal()
    stubFetchByUrl({
      [WORK_URL]: fixture('work.ics'),
      [PERSONAL_URL]: fixture('personal.ics'),
    })

    const res = await getFeed(feedRequest(guid), params(guid))
    const body = await res.text()

    expect(res.status).toBe(200)
    expect(body).toBe(fixture('combined.golden.ics'))
    expect(res.headers.get('content-type')).toBe('text/calendar; charset=utf-8')
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="Sean---All--test-.ics"'
    )
    expect(res.headers.get('x-calendar-events-count')).toBe('9')
    expect(res.headers.get('x-calendar-sources-processed')).toBe('2')
    expect(res.headers.get('x-calendar-sources-total')).toBe('2')
    expect(res.headers.get('x-calendar-warnings')).toBe(
      '["Removed 1 duplicate events"]'
    )
    expect(res.headers.get('etag')).toBe(computeICalETag(body))
  })

  it('answers a matching If-None-Match with 304 and no body', async () => {
    const { guid } = await createWorkPersonal()
    stubFetchByUrl({
      [WORK_URL]: fixture('work.ics'),
      [PERSONAL_URL]: fixture('personal.ics'),
    })

    const first = await getFeed(feedRequest(guid), params(guid))
    const etag = first.headers.get('etag')
    expect(etag).toBeTruthy()

    const second = await getFeed(
      feedRequest(guid, '', { 'If-None-Match': etag ?? '' }),
      params(guid)
    )

    expect(second.status).toBe(304)
    expect(await second.text()).toBe('')
    expect(second.headers.get('etag')).toBe(etag)
  })

  it('serves the golden partial feed with 206 when one source is down', async () => {
    const { guid } = await createWorkPersonal()
    stubFetchByUrl({ [PERSONAL_URL]: fixture('personal.ics') })

    const res = await getFeed(feedRequest(guid), params(guid))

    expect(res.status).toBe(206)
    expect(await res.text()).toBe(fixture('partial-personal-only.golden.ics'))
    expect(res.headers.get('x-calendar-sources-processed')).toBe('1')
    expect(res.headers.get('x-calendar-sources-total')).toBe('2')
    const errors = JSON.parse(res.headers.get('x-calendar-errors') ?? '[]')
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatch(/^Failed to fetch calendar "Work"/)
  })

  it('returns 503 when every source is down', async () => {
    const { guid } = await createWorkPersonal()
    stubFetchByUrl({})

    const res = await getFeed(feedRequest(guid), params(guid))

    expect(res.status).toBe(503)
  })

  it('applies a date window through the route', async () => {
    const { guid } = await createWorkPersonal()
    stubFetchByUrl({
      [WORK_URL]: fixture('work.ics'),
      [PERSONAL_URL]: fixture('personal.ics'),
    })

    const res = await getFeed(
      feedRequest(guid, '?start=2026-12-09&end=2026-12-16'),
      params(guid)
    )
    const body = await res.text()

    expect(res.status).toBe(200)
    // Kept: overlaps window, plus the open-ended weekly series and its override.
    expect(body).toContain('UID:cancelled-1@work.example.com')
    expect(body).toContain('UID:shared-dinner@example.org')
    expect(body).toContain('UID:weekly-1on1@work.example.com')
    // Dropped: before / after the window.
    expect(body).not.toContain('UID:standup-0001@work.example.com')
    expect(body).not.toContain('UID:birthday-2026@personal.example')
    expect(body).not.toContain('SUMMARY:Event with no UID')
    // Half-open window: ends exactly at the lower bound (00:00Z) → dropped.
    expect(body).not.toContain('UID:doctor@personal.example')
  })

  it('ignores unknown query parameters (output identical to no params)', async () => {
    const { guid } = await createWorkPersonal()
    stubFetchByUrl({
      [WORK_URL]: fixture('work.ics'),
      [PERSONAL_URL]: fixture('personal.ics'),
    })

    const res = await getFeed(
      feedRequest(guid, '?mode=busy&format=json&tag=1&utm_source=x'),
      params(guid)
    )

    expect(res.status).toBe(200)
    expect(await res.text()).toBe(fixture('combined.golden.ics'))
  })

  it.each(['?name=1', '?name=true'])(
    'adds the collection name to the feed with %s',
    async query => {
      const { guid } = await createWorkPersonal()
      stubFetchByUrl({
        [WORK_URL]: fixture('work.ics'),
        [PERSONAL_URL]: fixture('personal.ics'),
      })

      const res = await getFeed(feedRequest(guid, query), params(guid))
      const body = await res.text()

      expect(res.status).toBe(200)
      expect(body).toBe(
        fixture('combined.golden.ics').replace(
          'METHOD:PUBLISH\r\n',
          'METHOD:PUBLISH\r\nNAME:Sean - All (test)\r\nX-WR-CALNAME:Sean - All (test)\r\n'
        )
      )
      expect(res.headers.get('etag')).toBe(computeICalETag(body))
    }
  )

  it.each(['?name=0', '?name=false', '?name=', '?name=yes'])(
    'ignores %s (golden output, never a 400)',
    async query => {
      const { guid } = await createWorkPersonal()
      stubFetchByUrl({
        [WORK_URL]: fixture('work.ics'),
        [PERSONAL_URL]: fixture('personal.ics'),
      })

      const res = await getFeed(feedRequest(guid, query), params(guid))

      expect(res.status).toBe(200)
      expect(await res.text()).toBe(fixture('combined.golden.ics'))
    }
  )

  it('resolves a custom ID case-insensitively to the same feed', async () => {
    await createWorkPersonal({ customId: 'regression-feed' })
    stubFetchByUrl({
      [WORK_URL]: fixture('work.ics'),
      [PERSONAL_URL]: fixture('personal.ics'),
    })

    const res = await getFeed(
      feedRequest('Regression-FEED'),
      params('Regression-FEED')
    )

    expect(res.status).toBe(200)
    expect(await res.text()).toBe(fixture('combined.golden.ics'))
  })

  it('normalises webcal:// source URLs before fetching', async () => {
    const res = await createCollection(
      jsonRequest('http://localhost:3000/api/collections', 'POST', {
        name: 'Webcal',
        calendars: [
          { url: 'webcal://work.example.com/work.ics', name: 'Work' },
        ],
      })
    )
    const { guid } = (await res.json()) as Created
    stubFetchByUrl({ [WORK_URL]: fixture('work.ics') })

    const feed = await getFeed(feedRequest(guid), params(guid))

    expect(feed.status).toBe(200)
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe(WORK_URL)
  })

  it('HEAD returns metadata without fetching any source', async () => {
    const { guid } = await createWorkPersonal()

    const res = await headFeed(feedRequest(guid, '', {}, 'HEAD'), params(guid))

    expect(res.status).toBe(200)
    expect(res.headers.get('x-collection-name')).toBe('Sean - All (test)')
    expect(res.headers.get('x-calendar-sources-count')).toBe('2')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('serves the golden feed for a legacy stored row missing optional source fields', async () => {
    // Rows written by older versions may lack color/syncStatus/updatedAt and
    // carry no management token. Seed the store directly, bypassing POST.
    globalThis.calendarCollections = [
      {
        guid: 'legacy-row',
        name: 'Legacy',
        createdAt: '2025-08-24T00:00:00.000Z',
        calendars: [
          {
            id: 1,
            url: WORK_URL,
            name: 'Work',
            enabled: true,
            createdAt: '2025-08-24T00:00:00.000Z',
          },
          {
            id: 2,
            url: PERSONAL_URL,
            name: 'Personal',
            enabled: true,
            createdAt: '2025-08-24T00:00:00.000Z',
          },
        ] as unknown as CalendarSource[],
      },
    ]
    stubFetchByUrl({
      [WORK_URL]: fixture('work.ics'),
      [PERSONAL_URL]: fixture('personal.ics'),
    })

    const res = await getFeed(feedRequest('legacy-row'), params('legacy-row'))

    expect(res.status).toBe(200)
    expect(await res.text()).toBe(fixture('combined.golden.ics'))
  })

  describe('opt-in source settings through the API', () => {
    const URL_BASE = 'http://localhost:3000/api/collections'

    async function getSources(
      guid: string
    ): Promise<Record<string, unknown>[]> {
      const res = await getCollection(
        jsonRequest(`${URL_BASE}/${guid}`, 'GET'),
        params(guid)
      )
      return ((await res.json()) as { calendars: Record<string, unknown>[] })
        .calendars
    }

    async function put(
      guid: string,
      token: string,
      body: unknown
    ): Promise<Response> {
      return updateCollection(
        jsonRequest(`${URL_BASE}/${guid}`, 'PUT', body, token),
        params(guid)
      )
    }

    it('stores settings given on create; null/false/empty are stored as absent', async () => {
      const { guid } = await createWorkPersonal({
        calendars: [
          {
            url: WORK_URL,
            name: 'Work',
            tagTitle: true,
            busyOnly: true,
            excludeKeywords: [' Lunch ', ''],
          },
          {
            url: PERSONAL_URL,
            name: 'Personal',
            tagTitle: false,
            busyOnly: null,
            includeKeywords: [],
          },
        ],
      })

      const [work, personal] = await getSources(guid)
      expect(work).toMatchObject({
        tagTitle: true,
        busyOnly: true,
        excludeKeywords: ['Lunch'],
      })
      expect(work).not.toHaveProperty('tagCategory')
      expect(Object.keys(personal ?? {}).sort()).toEqual(
        [
          'color',
          'createdAt',
          'enabled',
          'id',
          'name',
          'syncStatus',
          'url',
        ].sort()
      )
    })

    it('a PUT that omits settings keeps them (matched by URL, webcal-normalised)', async () => {
      const { guid, managementToken } = await createWorkPersonal({
        calendars: [
          { url: WORK_URL, name: 'Work', busyOnly: true, tagCategory: true },
          { url: PERSONAL_URL, name: 'Personal' },
        ],
      })

      // What today's manage UI sends: only url/name/color/enabled, reordered.
      const res = await put(guid, managementToken, {
        calendars: [
          {
            url: PERSONAL_URL,
            name: 'Personal',
            color: '#000000',
            enabled: true,
          },
          {
            url: 'webcal://work.example.com/work.ics',
            name: 'Work renamed',
            color: '#ffffff',
            enabled: true,
          },
        ],
      })

      expect(res.status).toBe(200)
      const [personal, work] = await getSources(guid)
      expect(work).toMatchObject({
        name: 'Work renamed',
        busyOnly: true,
        tagCategory: true,
      })
      expect(personal).not.toHaveProperty('busyOnly')
    })

    it('a PUT with null, false or [] clears a setting; other settings are kept', async () => {
      const { guid, managementToken } = await createWorkPersonal({
        calendars: [
          {
            url: WORK_URL,
            name: 'Work',
            busyOnly: true,
            tagTitle: true,
            tagCategory: true,
            includeKeywords: ['a'],
          },
        ],
      })

      await put(guid, managementToken, {
        calendars: [
          {
            url: WORK_URL,
            name: 'Work',
            busyOnly: null,
            tagTitle: false,
            includeKeywords: [],
          },
        ],
      })

      const [work] = await getSources(guid)
      expect(work).not.toHaveProperty('busyOnly')
      expect(work).not.toHaveProperty('tagTitle')
      expect(work).not.toHaveProperty('includeKeywords')
      expect(work).toHaveProperty('tagCategory', true)
    })

    it('a source whose URL changed does not inherit the old settings', async () => {
      const { guid, managementToken } = await createWorkPersonal({
        calendars: [{ url: WORK_URL, name: 'Work', busyOnly: true }],
      })

      await put(guid, managementToken, {
        calendars: [{ url: PERSONAL_URL, name: 'Work' }],
      })

      const [only] = await getSources(guid)
      expect(only).not.toHaveProperty('busyOnly')
    })

    it('serves busy-only and tagged events through the feed route', async () => {
      const { guid } = await createWorkPersonal({
        calendars: [
          { url: WORK_URL, name: 'Work', busyOnly: true },
          { url: PERSONAL_URL, name: 'Personal', tagTitle: true },
        ],
      })
      stubFetchByUrl({
        [WORK_URL]: fixture('work.ics'),
        [PERSONAL_URL]: fixture('personal.ics'),
      })

      const res = await getFeed(feedRequest(guid), params(guid))
      const body = await res.text()

      expect(res.status).toBe(200)
      expect(body).toContain('SUMMARY:Busy')
      expect(body).not.toContain('Planning')
      expect(body).not.toContain('Confidential')
      expect(body).toContain('SUMMARY:[Personal] Doctor appointment')
    })

    it.each([
      ['a non-boolean flag', { busyOnly: 'yes' }],
      ['keywords that are not an array', { includeKeywords: 'lunch' }],
      ['a non-string keyword', { excludeKeywords: [42] }],
      ['a keyword over 100 characters', { excludeKeywords: ['x'.repeat(101)] }],
      ['more than 20 keywords', { excludeKeywords: Array(21).fill('x') }],
      ['a keyword with control characters', { includeKeywords: ['a\r\nb'] }],
    ])('rejects %s with 400 on create and update', async (_, settings) => {
      const createRes = await createCollection(
        jsonRequest(URL_BASE, 'POST', {
          name: 'Bad',
          calendars: [{ url: WORK_URL, name: 'Work', ...settings }],
        })
      )
      expect(createRes.status).toBe(400)

      const { guid, managementToken } = await createWorkPersonal()
      const updateRes = await put(guid, managementToken, {
        calendars: [{ url: WORK_URL, name: 'Work', ...settings }],
      })
      expect(updateRes.status).toBe(400)
    })
  })

  describe('source settings persistence (PUT/GET round-trip)', () => {
    it('stores sources with defaults applied and only known fields', async () => {
      const { guid } = await createWorkPersonal()

      const res = await getCollection(
        jsonRequest(`http://localhost:3000/api/collections/${guid}`, 'GET'),
        params(guid)
      )
      const collection = (await res.json()) as {
        calendars: Record<string, unknown>[]
        managementToken?: string
      }

      expect(collection.managementToken).toBeUndefined()
      expect(collection.calendars).toHaveLength(2)
      const [work, personal] = collection.calendars
      expect(Object.keys(work ?? {}).sort()).toEqual(
        [
          'color',
          'createdAt',
          'enabled',
          'id',
          'name',
          'syncStatus',
          'url',
        ].sort()
      )
      expect(work).toMatchObject({
        id: 1,
        url: WORK_URL,
        name: 'Work',
        color: '#ef4444',
        enabled: true,
        syncStatus: 'idle',
      })
      // Defaults: blue colour, enabled.
      expect(personal).toMatchObject({ id: 2, color: '#3b82f6', enabled: true })
    })

    it('a name-only PUT leaves every stored source field untouched', async () => {
      const { guid, managementToken } = await createWorkPersonal()
      const before = await (
        await getCollection(
          jsonRequest(`http://localhost:3000/api/collections/${guid}`, 'GET'),
          params(guid)
        )
      ).json()

      const res = await updateCollection(
        jsonRequest(
          `http://localhost:3000/api/collections/${guid}`,
          'PUT',
          { name: 'Renamed' },
          managementToken
        ),
        params(guid)
      )
      const after = await res.json()

      expect(res.status).toBe(200)
      expect(after.name).toBe('Renamed')
      expect(after.calendars).toEqual(before.calendars)
    })

    it('a calendars PUT drops unknown source fields and renumbers ids', async () => {
      const { guid, managementToken } = await createWorkPersonal()

      const res = await updateCollection(
        jsonRequest(
          `http://localhost:3000/api/collections/${guid}`,
          'PUT',
          {
            calendars: [
              {
                url: PERSONAL_URL,
                name: 'Personal',
                enabled: false,
                notARealField: 'dropped',
              },
              { url: WORK_URL, name: 'Work' },
            ],
          },
          managementToken
        ),
        params(guid)
      )
      const after = (await res.json()) as {
        calendars: Record<string, unknown>[]
      }

      expect(res.status).toBe(200)
      expect(after.calendars.map(c => c.id)).toEqual([1, 2])
      expect(after.calendars[0]).toMatchObject({
        url: PERSONAL_URL,
        enabled: false,
      })
      expect(after.calendars[0]).not.toHaveProperty('notARealField')
    })

    it('a disabled source is excluded from the served feed', async () => {
      const { guid, managementToken } = await createWorkPersonal()
      await updateCollection(
        jsonRequest(
          `http://localhost:3000/api/collections/${guid}`,
          'PUT',
          {
            calendars: [
              { url: WORK_URL, name: 'Work', enabled: false },
              { url: PERSONAL_URL, name: 'Personal' },
            ],
          },
          managementToken
        ),
        params(guid)
      )
      stubFetchByUrl({
        [WORK_URL]: fixture('work.ics'),
        [PERSONAL_URL]: fixture('personal.ics'),
      })

      const res = await getFeed(feedRequest(guid), params(guid))

      expect(res.status).toBe(200)
      expect(res.headers.get('x-calendar-sources-total')).toBe('1')
      expect(await res.text()).toBe(fixture('partial-personal-only.golden.ics'))
    })
  })
})
