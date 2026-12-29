import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { store, cache } = vi.hoisted(() => {
  const store = new Map<string, unknown>()
  return {
    store,
    cache: {
      get: vi.fn(async (key: string) => store.get(key) ?? null),
      set: vi.fn(
        async (key: string, value: unknown, _options?: { ttl?: number }) => {
          store.set(key, value)
        }
      ),
    },
  }
})
vi.mock('@vercel/functions', () => ({ getCache: () => cache }))

import { combineICalFeeds } from '../lib/ical-combiner'
import {
  SNAPSHOT_TTL_SECONDS,
  loadSourceSnapshot,
  saveSourceSnapshot,
} from '../lib/source-snapshot'
import { checkSources } from '../lib/source-status'
import { CalendarSource } from '../types/calendar'

const URL_A = 'https://example.com/private-fake-key/a.ics'
const URL_B = 'https://example.com/b.ics'

const calendar = (...uids: string[]): string =>
  [
    'BEGIN:VCALENDAR',
    ...uids.flatMap(uid => [
      'BEGIN:VEVENT',
      `UID:${uid}`,
      'DTSTART:20270101T090000Z',
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
  ].join('\r\n')

const source = (
  url: string,
  overrides: Partial<CalendarSource> = {}
): CalendarSource => ({
  id: 1,
  url,
  name: url === URL_A ? 'A' : 'B',
  color: '#000000',
  enabled: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
})

/** Serve each URL's body, or a 503 when it is null. */
const upstream = (bodies: Record<string, string | null>): void => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL) => {
      const body = bodies[String(input)]
      return body
        ? new Response(body, { headers: { 'content-type': 'text/calendar' } })
        : new Response('down', { status: 503 })
    })
  )
}

beforeEach(() => {
  store.clear()
  vi.clearAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('source snapshots', () => {
  it('round-trips a body and expires it after 7 days', async () => {
    await saveSourceSnapshot(URL_A, calendar('é-1'))
    expect((await loadSourceSnapshot(URL_A))?.body).toBe(calendar('é-1'))
    expect(cache.set.mock.calls[0]?.[2]).toEqual({ ttl: SNAPSHOT_TTL_SECONDS })

    vi.useFakeTimers({
      now: Date.now() + (SNAPSHOT_TTL_SECONDS + 60) * 1000,
      toFake: ['Date'],
    })
    expect(await loadSourceSnapshot(URL_A)).toBeNull()
  })

  it('leaves neither the URL nor the events readable in the cache', async () => {
    await saveSourceSnapshot(URL_A, calendar('secret-event'))
    const raw = JSON.stringify([...store])
    expect(raw).not.toContain('private-fake-key')
    expect(raw).not.toContain('secret-event')
  })

  it('refuses an entry written for another URL', async () => {
    await saveSourceSnapshot(URL_A, calendar('a'))
    await saveSourceSnapshot(URL_B, calendar('b'))
    const [keyA, keyB] = [...store.keys()]
    store.set(String(keyB), store.get(String(keyA)))
    expect(await loadSourceSnapshot(URL_B)).toBeNull()
  })

  it('never throws when the cache fails or hangs', async () => {
    cache.set.mockRejectedValueOnce(new Error('cache down'))
    await expect(saveSourceSnapshot(URL_A, 'x')).resolves.toBeUndefined()
    cache.get.mockImplementationOnce(() => new Promise(() => {}))
    await expect(loadSourceSnapshot(URL_A)).resolves.toBeNull()
  })

  it('skips a body too large for the cache', async () => {
    const { randomBytes } = await import('node:crypto')
    await saveSourceSnapshot(URL_A, randomBytes(2_000_000).toString('base64'))
    expect(cache.set).not.toHaveBeenCalled()
  })
})

describe('combined feed with a failing source', () => {
  const loadOnceThenFail = async (sources: CalendarSource[]): Promise<void> => {
    upstream({ [URL_A]: calendar('a-1', 'a-2'), [URL_B]: calendar('b-1') })
    await combineICalFeeds(sources)
    await vi.waitFor(() => expect(store.size).toBe(sources.length))
  }

  it('still returns its last known events', async () => {
    const sources = [source(URL_A), source(URL_B)]
    await loadOnceThenFail(sources)

    upstream({ [URL_A]: null, [URL_B]: calendar('b-1', 'b-2') })
    const result = await combineICalFeeds(sources)

    for (const uid of ['a-1', 'a-2', 'b-1', 'b-2']) {
      expect(result.icalContent).toContain(`UID:${uid}`)
    }
    expect(result).toMatchObject({
      status: 'partial',
      staleSources: 1,
      calendarsProcessed: 1,
      eventsCount: 4,
    })
    expect(result.errors[0]).toMatch(/calendar "A".*last good copy from \d{4}-/)
    // Let the background save of the healthy source land before the next test.
    await vi.waitFor(() => expect(cache.set).toHaveBeenCalledTimes(3))
  })

  it('does not empty the feed when every source is down', async () => {
    await loadOnceThenFail([source(URL_A)])
    upstream({ [URL_A]: null })
    const result = await combineICalFeeds([source(URL_A)])
    expect(result.icalContent).toContain('UID:a-1')
    expect(result.status).toBe('partial')
  })

  it('reports failure as before when there is no copy', async () => {
    upstream({ [URL_A]: null })
    const result = await combineICalFeeds([source(URL_A)])
    expect(result).toMatchObject({ status: 'failed', staleSources: 0 })
  })
})

describe('checkSources', () => {
  it('takes the time and event count of a failing source from one cached read', async () => {
    vi.useFakeTimers({
      now: new Date('2027-01-05T00:00:00Z'),
      toFake: ['Date'],
    })
    await saveSourceSnapshot(URL_A, calendar('a-1', 'a-2', 'a-3'))
    vi.setSystemTime(new Date('2027-01-06T00:00:00Z'))
    upstream({ [URL_A]: null })
    expect((await checkSources([source(URL_A)]))[0]).toMatchObject({
      lastGoodAt: '2027-01-05T00:00:00.000Z',
      eventCount: 3,
    })
  })

  it('has no time or count for a source it holds no copy of', async () => {
    upstream({ [URL_A]: null })
    expect((await checkSources([source(URL_A)]))[0]).toMatchObject({
      lastGoodAt: null,
      eventCount: null,
    })
  })

  it('reports each source in order, with the time of the last good copy', async () => {
    await saveSourceSnapshot(URL_A, calendar('a-1'))
    upstream({ [URL_A]: null, [URL_B]: calendar('b-1') })
    const statuses = await checkSources([
      source(URL_A),
      source(URL_B),
      source(URL_B, { enabled: false }),
    ])
    expect(statuses).toEqual([
      {
        state: 'failing',
        error: expect.stringContaining('Server error') as string,
        lastGoodAt: expect.stringMatching(/^\d{4}-/) as string,
        eventCount: 1,
      },
      {
        state: 'ok',
        lastGoodAt: expect.stringMatching(/^\d{4}-/) as string,
        eventCount: 1,
      },
      { state: 'disabled' },
    ])
  })
})
