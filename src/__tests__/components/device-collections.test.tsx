// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import HomePage from '@/app/page'

vi.mock('@/components/live-status', () => ({ default: () => null }))

const KEY = 'calendar-aggregator:token:'
const HEADING = 'Your calendars on this device'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  window.localStorage.clear()
})

const stubApi = (statuses: Record<string, number>) => {
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, _init?: RequestInit) => {
      const id = String(input).split('/').pop() ?? ''
      const status = statuses[id] ?? 200
      return Response.json({ name: `Name of ${id}` }, { status })
    }
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe(HEADING, () => {
  it('links each saved collection to its manage page without the token', async () => {
    window.localStorage.setItem(`${KEY}fake-one`, 'secret-token')
    const fetchMock = stubApi({})
    render(<HomePage />)
    const link = await screen.findByRole('link', { name: /Name of fake-one/ })
    expect(link.getAttribute('href')).toBe('/manage/fake-one')
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain('secret-token')
  })

  it('forgets a deleted one and keeps one it cannot check', async () => {
    window.localStorage.setItem(`${KEY}gone`, 't')
    window.localStorage.setItem(`${KEY}busy`, 't')
    stubApi({ gone: 404, busy: 503 })
    render(<HomePage />)
    expect(await screen.findByRole('link', { name: 'busy' })).toBeTruthy()
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: /gone/ })).toBeNull()
    )
    expect(window.localStorage.getItem(`${KEY}gone`)).toBeNull()
    expect(window.localStorage.getItem(`${KEY}busy`)).toBe('t')
  })

  it('shows nothing when there is nothing, or storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    window.localStorage.setItem(`${KEY}x`, 't')
    stubApi({})
    render(<HomePage />)
    expect(screen.queryByText(HEADING)).toBeNull()
  })
})
