// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import HomePage from '@/app/page'

vi.mock('@/components/live-status', () => ({ default: () => null }))

afterEach(cleanup)

describe('home page form position', () => {
  it('asks for the calendar links before the name', () => {
    render(<HomePage />)
    const url = screen.getByLabelText('Calendar URL')
    const name = screen.getByLabelText('Name')
    expect(
      url.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it('hides the decorative diagram on phones', () => {
    const { container } = render(<HomePage />)
    const diagram =
      container.querySelector('.animate-rule-draw')?.parentElement
        ?.parentElement
    expect(diagram?.className).toContain('hidden')
    expect(diagram?.className).toContain('md:grid')
  })
})
