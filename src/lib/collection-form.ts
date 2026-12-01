import type { SourceProcessing } from '../types/calendar'

// Shared helpers for the create/manage collection forms: token storage,
// shared field styling, and row id generation for calendar source rows.

export function tokenStorageKey(guid: string): string {
  return `calendar-aggregator:token:${guid}`
}

export const FIELD_CLASS =
  'w-full border border-rule bg-paper px-3 py-2.5 text-sm text-ink placeholder-graphite/60 transition-colors focus:border-ink focus:outline-hidden focus:ring-0'

let rowIdCounter = 0

export function createRowId(prefix: string): string {
  rowIdCounter += 1
  return `${prefix}-${Date.now()}-${rowIdCounter}`
}

/**
 * Per-source processing settings as edited in a form row. Keyword lists are
 * edited as comma-separated text.
 */
export interface ProcessingRowFields {
  tagTitle: boolean
  tagCategory: boolean
  busyOnly: boolean
  includeKeywords: string
  excludeKeywords: string
}

export interface CalendarRow extends ProcessingRowFields {
  id: string
  url: string
  name: string
  color: string
  enabled: boolean
}

export const EMPTY_PROCESSING: ProcessingRowFields = {
  tagTitle: false,
  tagCategory: false,
  busyOnly: false,
  includeKeywords: '',
  excludeKeywords: '',
}

export function createEmptyCalendarRow(
  name: string,
  color: string
): CalendarRow {
  return {
    id: createRowId('cal'),
    url: '',
    name,
    color,
    enabled: true,
    ...EMPTY_PROCESSING,
  }
}

/** Split comma-separated keyword text into trimmed, non-empty keywords. */
export function parseKeywordList(text: string): string[] {
  return text
    .split(',')
    .map(k => k.trim())
    .filter(k => k.length > 0)
}

/** Stored source settings -> editable row fields. */
export function processingToRowFields(
  source: SourceProcessing
): ProcessingRowFields {
  return {
    tagTitle: source.tagTitle === true,
    tagCategory: source.tagCategory === true,
    busyOnly: source.busyOnly === true,
    includeKeywords: (source.includeKeywords ?? []).join(', '),
    excludeKeywords: (source.excludeKeywords ?? []).join(', '),
  }
}

/**
 * Row fields -> explicit PUT payload. Every key is sent (false / [] clear a
 * setting server-side) because this form knows all of them.
 */
export function rowToProcessingPayload(
  row: ProcessingRowFields
): Required<SourceProcessing> {
  return {
    tagTitle: row.tagTitle,
    tagCategory: row.tagCategory,
    busyOnly: row.busyOnly,
    includeKeywords: parseKeywordList(row.includeKeywords),
    excludeKeywords: parseKeywordList(row.excludeKeywords),
  }
}

/** Short labels for the settings active on a row (for a collapsed summary). */
export function activeProcessingLabels(row: ProcessingRowFields): string[] {
  const labels: string[] = []
  if (row.busyOnly) labels.push('busy only')
  if (row.tagTitle) labels.push('tag titles')
  if (row.tagCategory) labels.push('category')
  if (parseKeywordList(row.includeKeywords).length > 0) labels.push('include')
  if (parseKeywordList(row.excludeKeywords).length > 0) labels.push('exclude')
  return labels
}

/** Feed URL, with the opt-in calendar name flag when requested. */
export function buildFeedUrl(
  origin: string,
  guid: string,
  includeName: boolean
): string {
  return `${origin}/api/calendar/${guid}${includeName ? '?name=1' : ''}`
}
