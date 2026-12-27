import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { afterMock } = vi.hoisted(() => ({ afterMock: vi.fn() }))
vi.mock('next/server', () => ({ after: afterMock }))

import { trackEvent } from '../lib/analytics'

beforeEach(() => {
  vi.stubEnv('VERCEL_ENV', 'production')
  vi.stubEnv('GA_API_SECRET', 'test-secret')
  afterMock.mockReset()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const afterCallback = (): (() => Promise<unknown>) =>
  afterMock.mock.calls[0]?.[0] as () => Promise<unknown>

describe('server trackEvent', () => {
  it('hands after() a callback that returns the pending fetch', async () => {
    let resolveFetch: (r: Response) => void = () => {}
    const fetchMock = vi.fn(
      () => new Promise<Response>(resolve => (resolveFetch = resolve))
    )
    vi.stubGlobal('fetch', fetchMock)

    trackEvent('calendar_feed_retrieved', { source_count: 2 })

    expect(afterMock).toHaveBeenCalledTimes(1)
    const pending = afterCallback()()

    // after() only keeps the function alive for a promise it is given;
    // a void callback lets Vercel freeze the instance mid-request.
    expect(pending).toBeInstanceOf(Promise)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    let settled = false
    void pending.then(() => (settled = true))
    await Promise.resolve()
    expect(settled).toBe(false)

    resolveFetch(new Response(null, { status: 204 }))
    await pending
    expect(settled).toBe(true)
  })

  it('bounds the send with an abort signal', () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(null)))
    vi.stubGlobal('fetch', fetchMock)

    trackEvent('calendar_feed_retrieved', { source_count: 1 })
    void afterCallback()()

    const init = (fetchMock.mock.calls[0] as unknown[] | undefined)?.[1] as
      RequestInit | undefined
    expect(init?.method).toBe('POST')
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('logs a dropped event as a warning and never rejects', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.reject(new DOMException('signal timed out', 'TimeoutError'))
      )
    )

    trackEvent('calendar_feed_error', { error_type: 'internal_error' })

    await expect(afterCallback()()).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledWith(
      '[Analytics] event dropped:',
      'signal timed out'
    )
    expect(error).not.toHaveBeenCalled()
  })

  it('sends nothing outside production', () => {
    vi.stubEnv('VERCEL_ENV', 'preview')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    trackEvent('calendar_feed_retrieved', { source_count: 1 })

    expect(afterMock).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('server trackEvent secret and client id', () => {
  const GUID = '11111111-2222-4333-8444-555555555555'

  const sentRequest = (
    params: Parameters<typeof trackEvent>
  ): { url: URL; clientId: string; body: string } => {
    afterMock.mockReset()
    const fetchMock = vi.fn(() => Promise.resolve(new Response(null)))
    vi.stubGlobal('fetch', fetchMock)
    trackEvent(...params)
    void afterCallback()()
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      { body: string },
    ]
    const { client_id: clientId } = JSON.parse(init.body) as {
      client_id: string
    }
    return { url: new URL(url), clientId, body: init.body }
  }

  // Production lost every event from May to December 2026 to this.
  it.each([
    'test-secret\n',
    'test-secret\r\n',
    'test-secret\\n',
    ' test-secret ',
  ])('sends a clean api_secret when the stored value is %j', stored => {
    vi.stubEnv('GA_API_SECRET', stored)
    const { url } = sentRequest(['calendar_feed_retrieved', {}])
    expect(url.searchParams.get('api_secret')).toBe('test-secret')
  })

  it('sends nothing when the secret is only whitespace', () => {
    vi.stubEnv('GA_API_SECRET', '\n')
    trackEvent('calendar_feed_retrieved', {})
    expect(afterMock).not.toHaveBeenCalled()
  })

  it('uses one stable client id per calendar without revealing the guid', () => {
    const first = sentRequest(['calendar_feed_retrieved', {}, GUID])
    const again = sentRequest(['calendar_feed_retrieved', {}, GUID])
    const other = sentRequest(['calendar_feed_retrieved', {}, 'other-id'])

    expect(first.clientId).toMatch(/^\d+\.\d+$/)
    expect(again.clientId).toBe(first.clientId)
    expect(other.clientId).not.toBe(first.clientId)
    expect(first.body).not.toContain(GUID)
  })

  it('treats custom ids that differ only in case as the same calendar', () => {
    expect(sentRequest(['e', {}, 'My-Cal']).clientId).toBe(
      sentRequest(['e', {}, 'my-cal']).clientId
    )
  })
})
