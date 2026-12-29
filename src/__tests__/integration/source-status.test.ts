import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from '../../app/api/collections/[guid]/status/route'
import { collectionStatusLimiter } from '../../lib/rate-limit'
import { CalendarCollection } from '../../types/calendar'

vi.mock('../../lib/supabase', () => ({
  findCollectionByGuidInDatabase: vi.fn(),
}))
vi.mock('../../lib/source-status', () => ({ checkSources: vi.fn() }))

import { checkSources } from '../../lib/source-status'
import { findCollectionByGuidInDatabase } from '../../lib/supabase'

const TOKEN = 'fake-management-token'
const COLLECTION: CalendarCollection = {
  guid: 'test-guid',
  name: 'Test',
  calendars: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  managementToken: TOKEN,
}

const get = (token?: string): Promise<Response> =>
  GET(
    new NextRequest('http://localhost/api/collections/test-guid/status', {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    }),
    { params: Promise.resolve({ guid: 'test-guid' }) }
  )

beforeEach(() => {
  collectionStatusLimiter.reset()
  vi.mocked(checkSources)
    .mockReset()
    .mockResolvedValue([{ state: 'disabled' }])
  vi.mocked(findCollectionByGuidInDatabase).mockResolvedValue(COLLECTION)
})

describe('GET /api/collections/[guid]/status', () => {
  it('returns statuses to the owner, uncached', async () => {
    const response = await get(TOKEN)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(await response.json()).toEqual({
      checkedAt: expect.stringMatching(/^\d{4}-/) as string,
      sources: [{ state: 'disabled' }],
    })
  })

  it.each([undefined, 'wrong-token'])(
    'fetches nothing for token %s',
    async token => {
      expect((await get(token)).status).toBe(401)
      expect(checkSources).not.toHaveBeenCalled()
    }
  )

  it('returns 404 for an unknown collection', async () => {
    vi.mocked(findCollectionByGuidInDatabase).mockResolvedValue(null)
    expect((await get(TOKEN)).status).toBe(404)
  })

  it('is rate limited', async () => {
    const codes: number[] = []
    for (let i = 0; i < 11; i++) codes.push((await get(TOKEN)).status)
    expect(codes.at(-1)).toBe(429)
  })
})
