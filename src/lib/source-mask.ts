/**
 * Source URL masking for tokenless reads of a collection.
 *
 * Source URLs often embed a secret (Google `private-<key>`, Outlook and TripIt
 * path GUIDs, signed query strings). A tokenless GET returns each URL masked to
 * `scheme://host/…[/file.ics]`, enough to tell sources apart without exposing
 * the secret. A PUT that sends a masked URL back unchanged keeps the stored
 * original, so clients that round-trip a tokenless GET (the manage page) never
 * overwrite real URLs with masked ones.
 */

import { CalendarSource } from '../types/calendar'
import { ValidationError } from './errors'

/** Marks a URL as masked. Never produced by real calendar URLs we accept. */
export const MASK_MARKER = '…'

// Keep the last path segment only when it looks like a calendar file name;
// for some providers the last segment is itself the secret.
const SAFE_FILE_NAME = /^[\w-]{1,40}\.(ics|ical|ifb|vcs)$/i

/**
 * Mask a source URL to its scheme, host and (if harmless) calendar file name.
 * Path, query, fragment and any userinfo are dropped. Unparseable input masks
 * to the bare marker.
 */
export function maskSourceUrl(url: string): string {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return MASK_MARKER
  }
  const lastSegment = parsed.pathname.split('/').filter(Boolean).at(-1)
  const fileName =
    lastSegment && SAFE_FILE_NAME.test(lastSegment) ? `/${lastSegment}` : ''
  return `${parsed.protocol}//${parsed.host}/${MASK_MARKER}${fileName}`
}

export function isMaskedSourceUrl(url: string): boolean {
  return url.includes(MASK_MARKER)
}

/** A collection's sources with every URL masked, for tokenless reads. */
export function maskSources(sources: CalendarSource[]): CalendarSource[] {
  return sources.map(source => ({ ...source, url: maskSourceUrl(source.url) }))
}

/**
 * Replace masked URLs in a PUT's calendars with the stored originals they
 * mask. A masked URL matches a stored source whose mask is identical,
 * preferring the source at the same position, and each stored source is used
 * at most once. Unmasked URLs pass through untouched.
 *
 * Throws ValidationError for a masked URL that matches no stored source
 * (edited, or from another collection), rather than storing it literally.
 */
export function resolveMaskedSourceUrls<T extends { url: string }>(
  submitted: T[],
  stored: CalendarSource[]
): T[] {
  const used = new Set<number>()
  return submitted.map((cal, index) => {
    if (!isMaskedSourceUrl(cal.url)) return cal

    const matches = (i: number): boolean =>
      !used.has(i) && maskSourceUrl(stored[i]?.url ?? '') === cal.url
    const samePosition = index < stored.length && matches(index)
    const match = samePosition ? index : stored.findIndex((_, i) => matches(i))

    if (match === -1) {
      throw new ValidationError(
        `Calendar ${index + 1}: the URL is hidden (${cal.url}) and does not match a saved calendar. Enter the full URL.`,
        `calendars[${index}].url`
      )
    }
    used.add(match)
    return { ...cal, url: stored[match]?.url ?? cal.url }
  })
}
