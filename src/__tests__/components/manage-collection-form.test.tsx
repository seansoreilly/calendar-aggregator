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

describe('unsaved edits', () => {
  const leave = (): { confirmed: number; followed: boolean } => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const link = document.createElement('a')
    link.href = '/setup'
    link.addEventListener('click', e => e.preventDefault())
    const followed = vi.fn()
    link.addEventListener('click', followed)
    document.body.append(link)
    fireEvent.click(link)
    link.remove()
    const result = {
      confirmed: confirm.mock.calls.length,
      followed: followed.mock.calls.length > 0,
    }
    confirm.mockRestore()
    return result
  }

  const unload = (): boolean => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }

  it('asks before leaving, and stays if told to', async () => {
    await open()
    expect(leave()).toEqual({ confirmed: 0, followed: true })
    expect(unload()).toBe(false)
    fireEvent.change(field('Name'), { target: { value: 'Edited' } })
    expect(leave()).toEqual({ confirmed: 1, followed: false })
    expect(unload()).toBe(true)
  })

  it('does not ask after saving, or after only unlocking', async () => {
    await open()
    paste('good-token')
    await waitFor(() => expect(field('Calendar URL').value).toBe(REAL))
    expect(unload()).toBe(false)
    fireEvent.change(field('Name'), { target: { value: 'Edited' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByText('Changes saved.')
    expect(unload()).toBe(false)
  })
})
