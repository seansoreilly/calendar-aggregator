import { describe, it, expect, beforeEach, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '../../app/api/collections/route'
import { GET, PUT } from '../../app/api/collections/[guid]/route'
import {
  calendarFeedLimiter,
  collectionCreateLimiter,
} from '../../lib/rate-limit'
import { MASK_MARKER } from '../../lib/source-mask'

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
      responseTime: 100,
    }),
  }
})

const SECRET_A = 'private-deadbeefdeadbeefdeadbeefdeadbeef'
const SECRET_B = 'Signature=FAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE'
const URL_A = `https://calendar.google.com/calendar/ical/a%40group.calendar.google.com/${SECRET_A}/basic.ics`
const URL_B = `https://gym.example.com/Api/GetCalendarFile?MemberId=1&${SECRET_B}`

interface Source {
  url: string
  name: string
  color?: string
  enabled?: boolean
}

function request(method: string, body?: unknown, token?: string): NextRequest {
  const headers: Record<string, string> = {}
  if (body) headers['content-type'] = 'application/json'
  if (token) headers['authorization'] = `Bearer ${token}`
  const init: ConstructorParameters<typeof NextRequest>[1] = { method, headers }
  if (body) init.body = JSON.stringify(body)
  return new NextRequest('http://localhost:3000/api/collections', init)
}

async function create(): Promise<{ guid: string; token: string }> {
  const response = await POST(
    request('POST', {
      name: 'Masking Test',
      calendars: [
        { url: URL_A, name: 'Private Google', color: '#3b82f6', enabled: true },
        { url: URL_B, name: 'Signed Gym', color: '#3f7d58', enabled: true },
      ],
    })
  )
  const body = await response.json()
  return { guid: body.guid, token: body.managementToken }
}

async function get(
  guid: string,
  token?: string
): Promise<{
  status: number
  body: { calendars: Source[]; urlsMasked: boolean }
}> {
  const response = await GET(request('GET', undefined, token), {
    params: Promise.resolve({ guid }),
  })
  return { status: response.status, body: await response.json() }
}

async function put(
  guid: string,
  calendars: Source[],
  token: string
): Promise<{ status: number; body: { calendars?: Source[]; error?: string } }> {
  const response = await PUT(request('PUT', { calendars }, token), {
    params: Promise.resolve({ guid }),
  })
  return { status: response.status, body: await response.json() }
}

function storedUrls(guid: string): string[] {
  const stored = globalThis.calendarCollections.find(c => c.guid === guid)
  return stored?.calendars.map(c => c.url) ?? []
}

describe('source URL masking on GET /api/collections/[guid]', () => {
  beforeEach(() => {
    globalThis.calendarCollections = []
    collectionCreateLimiter.reset()
    calendarFeedLimiter.reset()
  })

  it('masks source URLs on a tokenless GET', async () => {
    const { guid } = await create()
    const { status, body } = await get(guid)

    expect(status).toBe(200)
    expect(body.urlsMasked).toBe(true)
    expect(body.calendars.map(c => c.url)).toEqual([
      `https://calendar.google.com/${MASK_MARKER}/basic.ics`,
      `https://gym.example.com/${MASK_MARKER}`,
    ])
    const raw = JSON.stringify(body)
    expect(raw).not.toContain(SECRET_A)
    expect(raw).not.toContain(SECRET_B)
    // Names and other fields are unchanged.
    expect(body.calendars.map(c => c.name)).toEqual([
      'Private Google',
      'Signed Gym',
    ])
  })

  it('returns full URLs when the management token is sent', async () => {
    const { guid, token } = await create()
    const { body } = await get(guid, token)

    expect(body.urlsMasked).toBe(false)
    expect(body.calendars.map(c => c.url)).toEqual([URL_A, URL_B])
  })

  it('masks URLs when a wrong token is sent', async () => {
    const { guid } = await create()
    const { body } = await get(guid, 'not-the-token')

    expect(body.urlsMasked).toBe(true)
    expect(JSON.stringify(body)).not.toContain(SECRET_A)
  })

  it('masks URLs on legacy collections that have no token', async () => {
    const now = new Date().toISOString()
    globalThis.calendarCollections.push({
      guid: 'legacy-cal',
      name: 'Legacy',
      description: '',
      calendars: [
        {
          id: 1,
          url: URL_A,
          name: 'c',
          color: '#3b82f6',
          enabled: true,
          createdAt: now,
          syncStatus: 'idle',
        },
      ],
      createdAt: now,
      updatedAt: now,
    })
    const { body } = await get('legacy-cal', 'anything')

    expect(body.urlsMasked).toBe(true)
    expect(JSON.stringify(body)).not.toContain(SECRET_A)
  })
})

describe('saving masked URLs back via PUT', () => {
  beforeEach(() => {
    globalThis.calendarCollections = []
    collectionCreateLimiter.reset()
    calendarFeedLimiter.reset()
  })

  it('keeps the stored URLs when a tokenless GET is saved back unchanged', async () => {
    const { guid, token } = await create()
    const { body: loaded } = await get(guid)

    // What the manage page does: edit a name, send every row back.
    const edited = loaded.calendars.map((c, i) =>
      i === 0 ? { ...c, name: 'Renamed' } : c
    )
    const { status, body } = await put(guid, edited, token)

    expect(status).toBe(200)
    expect(storedUrls(guid)).toEqual([URL_A, URL_B])
    expect(body.calendars?.[0]?.name).toBe('Renamed')
    // The PUT response is authorized, so it carries full URLs.
    expect(body.calendars?.map(c => c.url)).toEqual([URL_A, URL_B])
  })

  it('follows reordering of masked rows', async () => {
    const { guid, token } = await create()
    const { body: loaded } = await get(guid)

    const { status } = await put(guid, [...loaded.calendars].reverse(), token)

    expect(status).toBe(200)
    expect(storedUrls(guid)).toEqual([URL_B, URL_A])
  })

  it('accepts a new full URL alongside masked ones', async () => {
    const { guid, token } = await create()
    const { body: loaded } = await get(guid)
    const fresh = 'https://example.com/new.ics'

    const { status } = await put(
      guid,
      [
        ...loaded.calendars,
        { url: fresh, name: 'New', color: '#3b82f6', enabled: true },
      ],
      token
    )

    expect(status).toBe(200)
    expect(storedUrls(guid)).toEqual([URL_A, URL_B, fresh])
  })

  it('rejects an edited masked URL with 400 and changes nothing', async () => {
    const { guid, token } = await create()
    const { body: loaded } = await get(guid)
    const tampered = loaded.calendars.map((c, i) =>
      i === 0
        ? { ...c, url: `https://other.example.com/${MASK_MARKER}/basic.ics` }
        : c
    )

    const { status, body } = await put(guid, tampered, token)

    expect(status).toBe(400)
    expect(body.error).toMatch(/Calendar 1/)
    expect(storedUrls(guid)).toEqual([URL_A, URL_B])
  })

  it('still requires the token to save', async () => {
    const { guid } = await create()
    const { body: loaded } = await get(guid)

    const { status } = await put(guid, loaded.calendars, 'wrong')

    expect(status).toBe(401)
    expect(storedUrls(guid)).toEqual([URL_A, URL_B])
  })
})
