// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CreateCollectionForm from '../../components/create-collection-form'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const submit = (response: unknown): void => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(response, { status: 400 }))
  )
  render(<CreateCollectionForm />)
  const type = (label: string, value: string): void => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  }
  type('Name', 'Test')
  type('Calendar URL', 'https://example.com/fake.ics')
  fireEvent.click(screen.getByRole('button', { name: 'Create collection' }))
}

describe('create screen errors', () => {
  it('names the calendar and shows the whole reason under its address', async () => {
    submit({
      error: 'Calendar validation failed',
      details: ['Calendar 1 (Main calendar): Nothing was found: check it.'],
    })
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Could not use calendar 1 (Main calendar)'
    )
    expect(screen.getByText('Nothing was found: check it.')).toBeTruthy()
  })

  it('does the same for an address refused before it is fetched', async () => {
    submit({
      error: 'Validation failed: Calendar URL hostname is not permitted',
      details: { field: 'calendars[0].url' },
    })
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Could not use calendar 1'
    )
    expect(
      screen.getByText('Calendar URL hostname is not permitted.')
    ).toBeTruthy()
  })
})
