// Shared helpers for the create/manage collection forms: token storage,
// shared field styling, and row id generation for calendar source rows.

export function tokenStorageKey(guid: string): string {
  return `calendar-aggregator:token:${guid}`
}

export const FIELD_CLASS =
  'w-full border border-rule bg-paper px-3 py-2.5 text-sm text-ink placeholder-graphite transition-colors focus:border-ink focus:outline-hidden focus:ring-0'

let rowIdCounter = 0

export function createRowId(prefix: string): string {
  rowIdCounter += 1
  return `${prefix}-${Date.now()}-${rowIdCounter}`
}

export interface CalendarRow {
  id: string
  url: string
  name: string
  color: string
  enabled: boolean
}

export function createEmptyCalendarRow(
  name: string,
  color: string
): CalendarRow {
  return { id: createRowId('cal'), url: '', name, color, enabled: true }
}

/** Swatch colours for new calendar sources; match the --stamp and --ok tokens. */
export const PRIMARY_SOURCE_COLOR = '#1b3a6b'
export const ADDED_SOURCE_COLOR = '#3f7d58'
