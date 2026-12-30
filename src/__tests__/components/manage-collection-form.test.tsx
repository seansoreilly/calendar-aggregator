// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ManageCollectionForm from '../../components/manage-collection-form'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

const MASKED = 'https://example.com/…/fake.ics'
const REAL = 'https://example.com/private-fake/fake.ics'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  window.localStorage.clear()
})

const open = async (): Promise<void> => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get('Authorization')
      const owner = auth === 'Bearer good-token'
      if (String(input).endsWith('/status')) {
        return Response.json({ checkedAt: new Date(0), sources: [] })
      }
      if (init?.method === 'PUT' && !owner) {
        return Response.json({}, { status: 401 })
      }
      return Response.json({
        name: 'Saved name',
        calendars: [
          {
            url: owner ? REAL : MASKED,
            name: 'A',
            color: '#000000',
            enabled: true,
          },
        ],
        urlsMasked: !owner,
      })
    })
  )
  render(<ManageCollectionForm guid="fake-id" />)
  await screen.findByLabelText('Management token')
}

const field = (label: string): HTMLInputElement =>
  screen.getByLabelText(label) as HTMLInputElement

const paste = (value: string): void => {
  const token = field('Management token')
  fireEvent.paste(token, { clipboardData: { getData: () => value } })
  fireEvent.change(token, { target: { value } })
}

describe('pasting the token', () => {
  it('shows the full links, keeping edits already made', async () => {
    await open()
    fireEvent.change(field('Name'), { target: { value: 'Edited' } })
    paste('good-token')
    await waitFor(() => expect(field('Calendar URL').value).toBe(REAL))
    expect(field('Name').value).toBe('Edited')
  })

  it('clears an old token error', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByRole('alert')
    paste('good-token')
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('says when the pasted token is wrong', async () => {
    await open()
    paste('bad-token')
    expect((await screen.findByRole('alert')).textContent).toContain(
      'not valid'
    )
  })
})
