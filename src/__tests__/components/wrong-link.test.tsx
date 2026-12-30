// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CreateCollectionForm from '../../components/create-collection-form'
import { processCalendarInputs } from '../../lib/collection-service'
import { validateCalendarSourceUrl } from '../../lib/validation'

const GOOGLE = 'https://calendar.google.com/calendar/u/0/r'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const urlField = (): HTMLInputElement =>
  screen.getByLabelText('Calendar URL') as HTMLInputElement

const type = (value: string): void => {
  fireEvent.change(urlField(), { target: { value } })
}

describe('pasting the wrong address', () => {
  beforeEach(() => render(<CreateCollectionForm />))

  it('says what to copy instead of a Google Calendar page', () => {
    type(GOOGLE)
    expect(
      screen.getByText(/This is the Google Calendar web page/)
    ).toBeTruthy()
  })

  it('asks for https:// in the browser validation bubble', () => {
    type('example.com/fake.ics')
    expect(urlField().validationMessage).toBe(
      'Add https:// to the start of this address.'
    )
    type('https://example.com/fake.ics')
    expect(urlField().validationMessage).toBe('')
  })
})

describe('server messages', () => {
  it('explains a page address after it fails to load', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('<html></html>', {
            headers: { 'content-type': 'text/html' },
          })
      )
    )
    const { validationErrors } = await processCalendarInputs([
      { url: GOOGLE, name: 'Work' },
    ])
    expect(validationErrors[0]).toContain('Secret address in iCal format')
    expect(validationErrors[0]).not.toContain('calendar/u/0')
  })

  it('asks for https:// when it is missing', () => {
    expect(() => validateCalendarSourceUrl('example.com/fake.ics')).toThrow(
      'Add https:// to the start of this address'
    )
  })
})
