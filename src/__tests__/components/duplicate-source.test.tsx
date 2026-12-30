// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import CreateCollectionForm from '../../components/create-collection-form'

afterEach(cleanup)

describe('the same feed twice', () => {
  it('is flagged on the second row only', () => {
    render(<CreateCollectionForm />)
    fireEvent.click(screen.getByRole('button', { name: 'Add source' }))
    const [first, second] = screen.getAllByLabelText('Calendar URL')
    fireEvent.change(first as Element, {
      target: { value: 'https://example.com/fake.ics' },
    })
    fireEvent.change(second as Element, {
      target: { value: 'webcal://example.com/fake.ics' },
    })
    expect(screen.getAllByText(/Same link as calendar 1/)).toHaveLength(1)
  })
})
