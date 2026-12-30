// Shared helpers for the create/manage collection forms: token storage,
// shared field styling, and row id generation for calendar source rows.

const TOKEN_KEY_PREFIX = 'calendar-aggregator:token:'

export function tokenStorageKey(guid: string): string {
  return `${TOKEN_KEY_PREFIX}${guid}`
}

// localStorage throws when the browser blocks it, so every access is guarded.
export function readStoredToken(guid: string): string | null {
  try {
    return window.localStorage.getItem(tokenStorageKey(guid))
  } catch {
    return null
  }
}

export function storeToken(guid: string, token: string): void {
  try {
    window.localStorage.setItem(tokenStorageKey(guid), token)
  } catch {
    // Blocked or full: the token is still on screen to copy.
  }
}

export function forgetToken(guid: string): void {
  try {
    window.localStorage.removeItem(tokenStorageKey(guid))
  } catch {
    // Nothing to forget if storage is blocked.
  }
}

/** Ids of collections this browser holds a token for. */
export function storedCollectionIds(): string[] {
  try {
    return Object.keys(window.localStorage)
      .filter(key => key.startsWith(TOKEN_KEY_PREFIX))
      .filter(key => window.localStorage.getItem(key))
      .map(key => key.slice(TOKEN_KEY_PREFIX.length))
  } catch {
    return []
  }
}

export const FIELD_CLASS =
  'w-full border border-rule bg-paper px-3 py-2.5 text-base md:text-sm text-ink placeholder-graphite transition-colors focus:border-ink focus:outline-hidden focus:ring-0'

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
