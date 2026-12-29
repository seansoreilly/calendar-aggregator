/**
 * How each calendar service can be offered a live subscription (checked against
 * vendor help pages, 29 December 2026).
 *
 * Apple's iPhone guide says you can subscribe by tapping a link to an .ics
 * calendar; webcal: is the scheme that hands that link to Calendar. Google and
 * Microsoft document no subscribe link, so those go to the steps on /setup.
 */

export function webcalUrl(feedUrl: string): string {
  return feedUrl.replace(/^https?:/i, 'webcal:')
}

/**
 * Navigates from script rather than a link, so the feed address (it holds the
 * collection ID) is never an href that analytics could pick up on click.
 */
export function openSubscription(feedUrl: string): void {
  window.location.assign(webcalUrl(feedUrl))
}
