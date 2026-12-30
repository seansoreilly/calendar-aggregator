import { ConnectionTestResult } from './calendar-utils'
import { describeWrongLink } from './source-link'

/**
 * Why a calendar cannot be used and what to do about it, worded from what the
 * server actually saw. Anything unrecognised keeps the fetch error as it is.
 * Messages must never contain the URL, which is often secret.
 */
export function describeSourceProblem(
  result: ConnectionTestResult,
  url = ''
): string {
  const { statusCode, contentType, error } = result

  // A known web page address says more than whatever it answered with.
  const wrongLink = statusCode === undefined ? null : describeWrongLink(url)
  if (wrongLink) return wrongLink

  if (statusCode === 401 || statusCode === 403) {
    return 'This looks like a private link: the calendar server refused access. Copy the iCal address meant for sharing or subscribing from your calendar’s settings.'
  }
  if (statusCode === 404 || statusCode === 410) {
    return 'Nothing was found at this address. Check you copied the whole link, or copy a fresh one from your calendar’s settings. A private calendar can also answer this way.'
  }
  const reachedPage =
    statusCode !== undefined && statusCode >= 200 && statusCode < 300
  if (reachedPage && error?.includes('calendar data')) {
    return contentType?.includes('text/html')
      ? 'This address opens a web page, not a calendar feed. Use the iCal (.ics) link from your calendar’s sharing settings, not the page you view it on.'
      : 'This address did not return calendar data. Use the iCal (.ics) link from your calendar’s sharing settings.'
  }
  return error ?? 'Unable to fetch calendar'
}
