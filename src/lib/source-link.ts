// Recognises addresses that cannot be a calendar feed, and says what to copy
// instead. Safe for client and server. Messages must never contain the URL,
// which is often secret.

const GOOGLE_HOSTS = new Set(['calendar.google.com', 'www.google.com'])
// Page paths only: real feeds live under /calendar/ical/.
const GOOGLE_PAGE =
  /^\/calendar(\/u\/\d+)?(\/(r(\/.*)?|embed|htmlembed|render))?\/?$/
const OUTLOOK_HOSTS = new Set([
  'outlook.live.com',
  'outlook.office.com',
  'outlook.office365.com',
  'outlook.cloud.microsoft',
])
const OUTLOOK_PAGE = /^\/(calendar(\/.*)?|owa\/?|owa\/calendar\/.*\.html)$/
const ICLOUD_PAGE = /^\/(calendar\/?.*)?$/
const HOST_WITHOUT_SCHEME = /^[\w-]+(\.[\w-]+)+([/?#:]\S*)?$/

export const MISSING_SCHEME_MESSAGE =
  'Add https:// to the start of this address.'
export const GOOGLE_PAGE_MESSAGE =
  'This is the Google Calendar web page, not its feed. In Google Calendar open Settings, choose your calendar, then copy “Secret address in iCal format”.'
export const OUTLOOK_PAGE_MESSAGE =
  'This is an Outlook web page, not a calendar feed. In Outlook on the web, publish the calendar in Settings and copy the ICS link, not the HTML link.'
export const ICLOUD_PAGE_MESSAGE =
  'This is the iCloud web page, not a calendar feed. Turn on “Public Calendar” for your calendar and copy that link.'

export function describeWrongLink(input: string): string | null {
  const value = input.trim()
  if (!value.includes('://')) {
    return HOST_WITHOUT_SCHEME.test(value) ? MISSING_SCHEME_MESSAGE : null
  }

  let url: URL
  try {
    url = new URL(value.replace(/^webcal:/i, 'https:'))
  } catch {
    return null
  }
  const host = url.hostname.toLowerCase()
  const path = url.pathname

  if (GOOGLE_HOSTS.has(host) && GOOGLE_PAGE.test(path)) {
    return GOOGLE_PAGE_MESSAGE
  }
  if (OUTLOOK_HOSTS.has(host) && OUTLOOK_PAGE.test(path)) {
    return OUTLOOK_PAGE_MESSAGE
  }
  if (
    (host === 'www.icloud.com' || host === 'icloud.com') &&
    ICLOUD_PAGE.test(path)
  ) {
    return ICLOUD_PAGE_MESSAGE
  }
  return null
}

/** Same feed written differently (webcal, host case) gives the same key. */
function feedKey(input: string): string {
  const value = input.trim().replace(/^webcal:/i, 'https:')
  try {
    return new URL(value).href
  } catch {
    return value
  }
}

/**
 * For each URL, the 1-based position of an earlier identical feed, if any.
 * Masked URLs (containing …) are skipped: different secrets look the same.
 */
export function findRepeatedFeeds(urls: string[]): (number | undefined)[] {
  const seen = new Map<string, number>()
  return urls.map((url, index) => {
    if (!url.trim() || url.includes('…')) return undefined
    const key = feedKey(url)
    const first = seen.get(key)
    if (first === undefined) seen.set(key, index + 1)
    return first
  })
}
