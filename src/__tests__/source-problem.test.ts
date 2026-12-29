import { beforeEach, describe, expect, it, vi } from 'vitest'
import { processCalendarInputs } from '../lib/collection-service'
import { validateCreateCollectionRequest } from '../lib/validation'

const SOURCE = { url: 'https://example.com/fake.ics', name: 'Team: rota' }

const answer = (status: number, body: string, type: string): void => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(body, { status, headers: { 'content-type': type } })
    )
  )
}

beforeEach(() => vi.unstubAllGlobals())

describe('why a calendar cannot be used', () => {
  it.each([
    [401, 'no', 'text/plain', 'private link'],
    [403, 'no', 'text/plain', 'private link'],
    [404, 'no', 'text/plain', 'Nothing was found'],
    [200, '<html></html>', 'text/html', 'web page, not a calendar feed'],
    [200, 'hello', 'text/plain', 'did not return calendar data'],
    [429, 'slow', 'text/plain', 'Calendar server rejected the request'],
  ])('explains a %i answer', async (status, body, type, expected) => {
    answer(status, body, type)
    const { validationErrors } = await processCalendarInputs([SOURCE])
    expect(validationErrors[0]).toContain('Calendar 1 (Team: rota): ')
    expect(validationErrors[0]).toContain(expected)
    expect(validationErrors[0]).not.toContain('example.com')
  })

  it('says which row has a blocked address', () => {
    expect.assertions(1)
    try {
      validateCreateCollectionRequest({
        name: 'Test',
        calendars: [SOURCE, { url: 'http://127.0.0.1/a.ics', name: 'B' }],
      })
    } catch (error) {
      expect(error).toMatchObject({
        details: { field: 'calendars[1].url' },
      })
    }
  })
})
