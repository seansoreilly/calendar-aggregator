// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CreateCollectionForm from '../../components/create-collection-form'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  window.localStorage.clear()
})

const create = async (extra: object = {}): Promise<HTMLElement> => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json(
        { guid: 'fake-id', managementToken: 'fake-token', ...extra },
        { status: 201 }
      )
    )
  )
  render(<CreateCollectionForm />)
  const type = (label: string, value: string): void => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  }
  type('Name', 'Test')
  type('Calendar URL', 'https://example.com/fake.ics')
  fireEvent.click(screen.getByRole('button', { name: 'Create collection' }))
  return screen.findByRole('heading', { name: 'Collection created' })
}

describe('after creating', () => {
  it('scrolls to and focuses the success heading', async () => {
    const scrolled = vi.fn()
    Element.prototype.scrollIntoView = scrolled
    const heading = await create()
    await waitFor(() => expect(document.activeElement).toBe(heading))
    expect(scrolled).toHaveBeenCalled()
  })

  it('still succeeds when storage is blocked', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    await create()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('names sources that could not be read yet', async () => {
    await create({ unreadSources: ['Footy club'] })
    expect(screen.getByText(/Could not read Footy club yet/)).toBeTruthy()
  })

  it('forgets the token when the new collection is deleted', async () => {
    await create()
    vi.stubGlobal(
      'confirm',
      vi.fn(() => true)
    )
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await screen.findByRole('button', { name: 'Create collection' })
    expect(window.localStorage.length).toBe(0)
  })
})
