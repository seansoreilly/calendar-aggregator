import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '../../app/api/collections/route'
import { collectionCreateLimiter } from '../../lib/rate-limit'
import { validateCustomId } from '../../lib/validation'

vi.mock('../../lib/supabase', () => ({
  findCollectionByGuidInDatabase: vi.fn(async () => null),
  saveCollectionToDatabase: vi.fn(),
}))
vi.mock('../../lib/calendar-utils', async importOriginal => ({
  ...(await importOriginal<object>()),
  validateCalendarUrl: vi.fn(async () => ({ isValid: true })),
}))

import { DatabaseOperationError } from '../../lib/errors'
import { saveCollectionToDatabase } from '../../lib/supabase'

const SECRET = 'FAKE-SECRET-KEY'
const logged: unknown[][] = []

beforeEach(() => {
  logged.length = 0
  collectionCreateLimiter.reset()
  for (const method of ['log', 'warn', 'error', 'info'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      logged.push(args)
    })
  }
})

afterEach(() => vi.restoreAllMocks())

const create = async (url: string): Promise<string> => {
  const response = await POST(
    new NextRequest('http://localhost/api/collections', {
      method: 'POST',
      body: JSON.stringify({ name: 'T', calendars: [{ url, name: 'A' }] }),
    })
  )
  return response.text()
}

/** Everything console would print, nested objects included. */
const output = async (): Promise<string> => {
  const { inspect } = await import('node:util')
  return logged.map(args => inspect(args, { depth: null })).join('\n')
}

describe('rejected and stored values stay out of errors', () => {
  it.each([
    `http://127.0.0.1/${SECRET}.ics`,
    `ftp://example.com/${SECRET}.ics`,
    `http://localhost/${SECRET}.ics`,
    `not a url ${SECRET}`,
  ])('for the rejected address %s', async url => {
    const body = await create(url)
    expect(body).toContain('calendars[0].url')
    expect(body).not.toContain(SECRET)
    expect(await output()).not.toContain(SECRET)
  })

  it('when saving fails with a database error that quotes the row', async () => {
    const url = `https://example.com/${SECRET}.ics`
    vi.mocked(saveCollectionToDatabase).mockRejectedValue(
      new DatabaseOperationError('save', {
        details: `Failing row contains (${url})`,
      })
    )
    const body = await create(url)
    expect(logged.length).toBeGreaterThan(0)
    expect(body).not.toContain(SECRET)
    expect(await output()).not.toContain(SECRET)
  })

  it('for a rejected custom ID', () => {
    expect.assertions(1)
    try {
      validateCustomId(`${SECRET}!`)
    } catch (error) {
      expect(JSON.stringify(error)).not.toContain(SECRET)
    }
  })
})
