// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import CreateCollectionForm from '../../components/create-collection-form'

afterEach(cleanup)

describe('phone sizes', () => {
  it('uses 16 px text in every typed input, so iOS does not zoom', () => {
    const { container } = render(<CreateCollectionForm />)
    const inputs = container.querySelectorAll('input:not([type="color"])')
    expect(inputs.length).toBeGreaterThanOrEqual(4)
    inputs.forEach(input => {
      const classes = input.className.split(' ')
      expect(classes).toContain('text-base')
      expect(classes).not.toContain('text-xs')
      expect(classes).not.toContain('text-sm')
    })
  })

  it('gives Add source a 44 px tap target', () => {
    render(<CreateCollectionForm />)
    expect(
      screen.getByRole('button', { name: 'Add source' }).className
    ).toContain('min-h-11')
  })
})
