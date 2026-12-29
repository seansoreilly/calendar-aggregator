/**
 * The "management details" text file. Built and saved entirely in the browser:
 * the token must never travel in a URL, to the server logs or to analytics.
 */

export const MANAGEMENT_DETAILS_FILENAME =
  'calendar-aggregator-management-details.txt'

export interface ManagementDetails {
  origin: string
  guid: string
  token: string
}

export function buildManagementDetails({
  origin,
  guid,
  token,
}: ManagementDetails): string {
  return [
    'Calendar Aggregator: management details',
    '',
    'KEEP THIS FILE PRIVATE. Anyone who has the token below can edit or delete',
    'this collection.',
    '',
    `Manage page: ${origin}/manage/${guid}`,
    `Management token: ${token}`,
    `Subscription URL: ${origin}/api/calendar/${guid}`,
    '',
    'To edit or delete the collection, open the manage page and paste in the token.',
    '',
  ].join('\r\n')
}

/** Offer the file as a download. The link holds a local blob: id, not the text. */
export function downloadManagementDetails(details: ManagementDetails): void {
  const blob = new Blob([buildManagementDetails(details)], {
    type: 'text/plain;charset=utf-8',
  })
  const url = URL.createObjectURL(blob)
  // Left detached so no page-level click listener sees it.
  const link = document.createElement('a')
  link.href = url
  link.download = MANAGEMENT_DETAILS_FILENAME
  link.click()
  // Some browsers start reading the blob only after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 1_000)
}
