// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import SetupPage from '../../app/setup/page'
import { DEFAULT_FETCH_TIMEOUT_MS } from '../../lib/calendar-fetch'
import { SNAPSHOT_TTL_SECONDS } from '../../lib/source-snapshot'

afterEach(cleanup)

describe('setup troubleshooting', () => {
  it('covers the three problems with the limits the code really uses', () => {
    const { container } = render(<SetupPage />)
    for (const name of [
      'Events are missing',
      'Updates are slow',
      'It has stopped updating',
    ]) {
      expect(screen.getByRole('heading', { name })).toBeTruthy()
    }
    const text = container.querySelector('#troubleshooting')?.textContent
    expect(text).toContain(`longer than ${DEFAULT_FETCH_TIMEOUT_MS / 1000} sec`)
    expect(text).toContain(`up to ${SNAPSHOT_TTL_SECONDS / 86_400} days`)
  })
})
