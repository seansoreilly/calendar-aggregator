// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SetupPage from '../../app/setup/page'
import { SubscribeButtons } from '../../components/subscribe-buttons'
import { openSubscription, webcalUrl } from '../../lib/subscribe-links'

const FEED = 'https://www.example.test/api/calendar/fake-guid'

vi.mock('../../lib/subscribe-links', async importOriginal => ({
  ...(await importOriginal<object>()),
  openSubscription: vi.fn(),
}))

afterEach(cleanup)

describe('subscribe buttons', () => {
  it('turns web addresses into webcal addresses', () => {
    expect(webcalUrl(FEED)).toBe(
      'webcal://www.example.test/api/calendar/fake-guid'
    )
    expect(webcalUrl('http://localhost:3000/a')).toBe(
      'webcal://localhost:3000/a'
    )
  })

  it('subscribes on Apple and sends Google and Outlook to their steps', () => {
    const { container } = render(<SubscribeButtons feedUrl={FEED} />)
    const href = (name: string): string | null =>
      screen.getByRole('link', { name }).getAttribute('href')

    fireEvent.click(screen.getByRole('button', { name: 'Add to Apple' }))
    expect(openSubscription).toHaveBeenCalledWith(FEED)
    // No link carries the collection ID.
    expect(container.innerHTML).not.toContain('fake-guid')
    expect(href('Add to Google: steps')).toBe('/setup#google')
    expect(href('Add to Outlook: steps')).toBe('/setup#outlook')
    // Leaving the page would lose the one-time management token.
    for (const name of ['Add to Google: steps', 'Add to Outlook: steps']) {
      expect(screen.getByRole('link', { name }).getAttribute('target')).toBe(
        '_blank'
      )
    }
  })

  it('only links to sections the setup page has', () => {
    const { container: buttons } = render(<SubscribeButtons feedUrl={FEED} />)
    const anchors = [...buttons.querySelectorAll('a[href^="/setup#"]')].map(
      link => link.getAttribute('href')?.split('#')[1]
    )
    const { container: page } = render(<SetupPage />)

    expect(anchors).toHaveLength(3)
    for (const id of anchors) {
      expect(page.querySelector(`section#${id}`)).not.toBeNull()
    }
  })
})
