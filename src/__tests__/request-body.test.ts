import { describe, it, expect } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '../app/api/collections/route'
import { PUT } from '../app/api/collections/[guid]/route'
import { collectionCreateLimiter } from '../lib/rate-limit'
import { parseJsonBody } from '../lib/request-body'

function badJsonRequest(method: string): NextRequest {
  return new NextRequest('http://localhost:3000/api/collections', {
    method,
    headers: { 'content-type': 'application/json' },
    body: '{not json',
  })
}

describe('malformed JSON bodies', () => {
  it('parseJsonBody rejects with a ValidationError', async () => {
    await expect(parseJsonBody(badJsonRequest('POST'))).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      statusCode: 400,
    })
  })

  it('POST /api/collections returns 400, not 503', async () => {
    collectionCreateLimiter.reset()
    const res = await POST(badJsonRequest('POST'))
    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('VALIDATION_ERROR')
  })

  it('PUT /api/collections/[guid] returns 400, not 503', async () => {
    const res = await PUT(badJsonRequest('PUT'), {
      params: Promise.resolve({ guid: 'my-collection' }),
    })
    expect(res.status).toBe(400)
  })
})
