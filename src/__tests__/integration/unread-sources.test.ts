import { describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '../../app/api/collections/route'

vi.mock('../../lib/calendar-utils', async () => ({
  ...(await vi.importActual('../../lib/calendar-utils')),
  validateCalendarUrl: vi.fn(async (url: string) =>
    url.includes('down')
      ? { isValid: false, statusCode: 503, error: 'Server error' }
      : { isValid: true, statusCode: 200 }
  ),
}))

const create = async (urls: string[]): Promise<Record<string, unknown>> => {
  const response = await POST(
    new NextRequest('http://localhost/api/collections', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Test',
        calendars: urls.map((url, i) => ({ url, name: `Cal ${i + 1}` })),
      }),
    })
  )
  expect(response.status).toBe(201)
  return response.json()
}

describe('POST /api/collections with a source that is down', () => {
  it('creates it and names the source in the response only', async () => {
    const body = await create([
      'https://example.com/fake.ics',
      'https://example.com/down.ics',
    ])
    expect(body['unreadSources']).toEqual(['Cal 2'])
    expect(body['calendars']).toHaveLength(2)
  })

  it('adds nothing when every source loads', async () => {
    const body = await create(['https://example.com/fake.ics'])
    expect(body).not.toHaveProperty('unreadSources')
  })
})
