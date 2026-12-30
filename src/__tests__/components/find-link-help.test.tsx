// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import CreateCollectionForm from '../../components/create-collection-form'

afterEach(cleanup)

describe('where do I find my link', () => {
  it('sits by the first URL field with a guide for each source', () => {
    render(<CreateCollectionForm />)
    expect(screen.getAllByText('Where do I find my link?')).toHaveLength(1)
    for (const name of [
      'Google Calendar',
      'Apple iCloud',
      'Outlook on the web',
      'School and club sites',
    ]) {
      expect(screen.getByRole('heading', { name })).toBeTruthy()
    }
    expect(screen.getByText(/Secret address in iCal format/)).toBeTruthy()
    expect(screen.getByText(/anyone who has it can read/i)).toBeTruthy()
    const links = screen
      .getAllByRole('link')
      .map(a => a.getAttribute('href') ?? '')
    expect(links.filter(h => h.startsWith('https://support.'))).toHaveLength(4)
  })
})
