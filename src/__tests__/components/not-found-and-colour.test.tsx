// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import CreateCollectionForm from '../../components/create-collection-form'

afterEach(cleanup)

describe('colour picker', () => {
  it('says the colours do not change the calendar', () => {
    render(<CreateCollectionForm />)
    expect(screen.getByText(/don’t change your calendar/)).toBeTruthy()
  })
})

describe('404', () => {
  it('offers a way back', async () => {
    const path = '../../app/not-found'
    const { default: NotFound } = await import(/* @vite-ignore */ path)
    render(<NotFound />)
    expect(
      screen.getByRole('link', { name: 'Go to the home page' })
    ).toBeTruthy()
  })
})
