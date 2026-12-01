/**
 * Opt-in, per-source processing of VEVENT blocks: keyword filters, busy-only
 * privacy, and tagging events with the source name.
 *
 * Works on raw iCal text like the rest of the combiner (no parser dependency).
 * Guarantees:
 *  - A source with no active setting gets its events back untouched (the same
 *    array), so default feed output is byte-for-byte unchanged.
 *  - Only depth-1 properties of the VEVENT are inspected or rewritten; nested
 *    components (VALARM) are left alone, or dropped entirely by busyOnly.
 *  - Lines that are not rewritten are emitted as their original physical lines
 *    (original folding preserved); rewritten lines are refolded at 75 octets.
 *  - Keyword matching is case-insensitive literal substring matching — never a
 *    user-supplied regex (the feed endpoint is public; no ReDoS surface).
 */
import type { SourceProcessing } from '../types/calendar'

const CRLF = '\r\n'
const MAX_LINE_OCTETS = 75

/** Properties busyOnly keeps: when, how often, identity, and free/busy state. */
const BUSY_ALLOWLIST = new Set([
  'UID',
  'DTSTAMP',
  'DTSTART',
  'DTEND',
  'DURATION',
  'RRULE',
  'RDATE',
  'EXDATE',
  'RECURRENCE-ID',
  'SEQUENCE',
  'STATUS',
  'TRANSP',
])

/** Properties whose text the keyword filters search. */
const SEARCHED_PROPERTIES = new Set(['SUMMARY', 'LOCATION', 'DESCRIPTION'])

interface LogicalLine {
  /** Unfolded content line. */
  text: string
  /** Original physical lines, to re-emit untouched lines verbatim. */
  raw: string[]
}

interface ParsedProperty {
  name: string
  /** Everything before the value separator, e.g. `SUMMARY;LANGUAGE=en-US`. */
  head: string
  value: string
}

/** Escape a string for an iCal TEXT value; drop non-newline control chars. */
export function escapeICalText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/[\x00-\x1f\x7f]/g, '')
}

function unescapeICalText(text: string): string {
  return text.replace(/\\([\\;,nN])/g, (_, ch: string) =>
    ch === 'n' || ch === 'N' ? '\n' : ch
  )
}

/**
 * Fold a content line at 75 octets (RFC 5545 §3.1) with single-space
 * continuations, never splitting a UTF-8 sequence.
 */
export function foldLine(line: string): string {
  if (Buffer.byteLength(line, 'utf8') <= MAX_LINE_OCTETS) return line
  const parts: string[] = []
  let current = ''
  let currentOctets = 0
  for (const char of line) {
    const octets = Buffer.byteLength(char, 'utf8')
    const limit = parts.length === 0 ? MAX_LINE_OCTETS : MAX_LINE_OCTETS - 1
    if (currentOctets + octets > limit) {
      parts.push(current)
      current = ''
      currentOctets = 0
    }
    current += char
    currentOctets += octets
  }
  parts.push(current)
  return parts.map((part, i) => (i === 0 ? part : ` ${part}`)).join(CRLF)
}

function unfold(event: string): LogicalLine[] {
  const lines: LogicalLine[] = []
  for (const physical of event.split(/\r?\n/)) {
    const previous = lines[lines.length - 1]
    if (previous && (physical.startsWith(' ') || physical.startsWith('\t'))) {
      previous.text += physical.slice(1)
      previous.raw.push(physical)
    } else {
      lines.push({ text: physical, raw: [physical] })
    }
  }
  return lines
}

/** Split `NAME;PARAMS:value`, honouring quoted parameter values. */
function parseProperty(text: string): ParsedProperty | null {
  const nameMatch = /^([A-Za-z0-9-]+)[;:]/.exec(text)
  if (!nameMatch?.[1]) return null
  let inQuotes = false
  for (let i = nameMatch[1].length; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"') inQuotes = !inQuotes
    else if (ch === ':' && !inQuotes) {
      return {
        name: nameMatch[1].toUpperCase(),
        head: text.slice(0, i),
        value: text.slice(i + 1),
      }
    }
  }
  return null
}

/** Component marker (`BEGIN:X` / `END:X`), or null for a property line. */
function componentMarker(text: string): 'begin' | 'end' | null {
  const upper = text.trim().toUpperCase()
  if (upper.startsWith('BEGIN:')) return 'begin'
  if (upper.startsWith('END:')) return 'end'
  return null
}

interface EventShape {
  open: LogicalLine | undefined
  /** Lines between the event's own BEGIN and END. */
  body: LogicalLine[]
  close: LogicalLine | undefined
}

/**
 * Split an event block into its own BEGIN line, body and END line. Blocks come
 * from `extractComponentBlocks`, so the first line is BEGIN:VEVENT and the last
 * is END:VEVENT; the last line is taken as the close regardless of nesting, so
 * a malformed nested component can never swallow the event's END.
 */
function eventShape(lines: LogicalLine[]): EventShape {
  const last = lines[lines.length - 1]
  const closes =
    lines.length > 1 &&
    last !== undefined &&
    componentMarker(last.text) === 'end'
  return {
    open: lines[0],
    body: lines.slice(1, closes ? -1 : undefined),
    close: closes ? last : undefined,
  }
}

/**
 * Walk body lines with nesting depth (1 = the event's own properties). Depth
 * never drops below 1, so a stray END cannot end the event early.
 */
function walkBody(
  body: LogicalLine[],
  visit: (line: LogicalLine, depth: number, isMarker: boolean) => void
): void {
  let depth = 1
  for (const line of body) {
    const marker = componentMarker(line.text)
    if (marker === 'begin') {
      depth++
      visit(line, depth, true)
    } else if (marker === 'end') {
      visit(line, depth, true)
      if (depth > 1) depth--
    } else {
      visit(line, depth, false)
    }
  }
}

/** Visit the event's own (depth-1) property lines. */
function forEachEventProperty(
  lines: LogicalLine[],
  visit: (property: ParsedProperty, line: LogicalLine) => void
): void {
  walkBody(eventShape(lines).body, (line, depth, isMarker) => {
    if (isMarker || depth !== 1) return
    const property = parseProperty(line.text)
    if (property) visit(property, line)
  })
}

function cleanKeywords(keywords: string[] | undefined): string[] {
  return (keywords ?? [])
    .map(k => k.trim().toLowerCase())
    .filter(k => k.length > 0)
}

/** True when the source has any setting that would change its events. */
export function hasSourceProcessing(processing: SourceProcessing): boolean {
  return (
    processing.tagTitle === true ||
    processing.tagCategory === true ||
    processing.busyOnly === true ||
    cleanKeywords(processing.includeKeywords).length > 0 ||
    cleanKeywords(processing.excludeKeywords).length > 0
  )
}

interface EventInfo {
  lines: LogicalLine[]
  uid: string | null
  isOverride: boolean
  searchText: string
}

function describeEvent(event: string): EventInfo {
  const lines = unfold(event)
  let uid: string | null = null
  let isOverride = false
  const searchable: string[] = []
  forEachEventProperty(lines, property => {
    if (property.name === 'UID' && uid === null) uid = property.value.trim()
    if (property.name === 'RECURRENCE-ID') isOverride = true
    if (SEARCHED_PROPERTIES.has(property.name)) {
      searchable.push(unescapeICalText(property.value))
    }
  })
  return {
    lines,
    uid,
    isOverride,
    searchText: searchable.join('\n').toLowerCase(),
  }
}

function matchesKeywords(
  searchText: string,
  include: string[],
  exclude: string[]
): boolean {
  if (exclude.some(k => searchText.includes(k))) return false
  if (include.length > 0) return include.some(k => searchText.includes(k))
  return true
}

/**
 * Per-UID keyword filter: plain events and recurring masters are judged on
 * their own text; overrides (RECURRENCE-ID) follow their master's decision
 * when the master is in this source, else are judged on their own text.
 */
function filterByKeywords(
  infos: EventInfo[],
  include: string[],
  exclude: string[]
): boolean[] {
  const masterDecision = new Map<string, boolean>()
  const decisions = infos.map(info => {
    if (info.isOverride) return null
    const keep = matchesKeywords(info.searchText, include, exclude)
    if (info.uid !== null && !masterDecision.has(info.uid)) {
      masterDecision.set(info.uid, keep)
    }
    return keep
  })
  return infos.map((info, index) => {
    const decision = decisions[index]
    if (decision !== null && decision !== undefined) return decision
    const master = info.uid !== null ? masterDecision.get(info.uid) : undefined
    return master ?? matchesKeywords(info.searchText, include, exclude)
  })
}

function rewriteEvent(
  lines: LogicalLine[],
  processing: SourceProcessing,
  escapedName: string
): string {
  const busy = processing.busyOnly === true
  const tagTitle = processing.tagTitle === true
  const out: string[] = []
  let titleTagged = false

  const closingLines = (): string[] => {
    const extra: string[] = []
    if (busy) {
      extra.push(`SUMMARY:${tagTitle ? `[${escapedName}] ` : ''}Busy`)
    } else if (tagTitle && !titleTagged) {
      extra.push(`SUMMARY:[${escapedName}]`)
    }
    if (processing.tagCategory === true) {
      extra.push(`CATEGORIES:${escapedName}`)
    }
    return extra.map(foldLine)
  }

  const { open, body, close } = eventShape(lines)
  if (open) out.push(...open.raw)

  walkBody(body, (line, depth, isMarker) => {
    // Nested components (VALARM etc.) and their markers, and any stray END at
    // depth 1: kept verbatim, or dropped entirely in busy mode.
    if (isMarker || depth !== 1) {
      if (!busy) out.push(...line.raw)
      return
    }
    const property = parseProperty(line.text)
    if (busy) {
      if (property && BUSY_ALLOWLIST.has(property.name)) out.push(...line.raw)
      return
    }
    if (tagTitle && !titleTagged && property?.name === 'SUMMARY') {
      titleTagged = true
      out.push(foldLine(`${property.head}:[${escapedName}] ${property.value}`))
      return
    }
    out.push(...line.raw)
  })

  out.push(...closingLines(), ...(close ? close.raw : ['END:VEVENT']))
  return out.join(CRLF)
}

/**
 * Apply a source's processing settings to its events. Filters run first on the
 * original text, then busyOnly, then title/category tagging. Returns the input
 * array unchanged when no setting is active.
 */
export function applySourceProcessing(
  events: string[],
  source: SourceProcessing & { name: string }
): string[] {
  if (!hasSourceProcessing(source)) return events

  const include = cleanKeywords(source.includeKeywords)
  const exclude = cleanKeywords(source.excludeKeywords)
  const rewrites =
    source.busyOnly === true ||
    source.tagTitle === true ||
    source.tagCategory === true
  const escapedName = escapeICalText(source.name)

  const infos = events.map(describeEvent)
  const keep =
    include.length > 0 || exclude.length > 0
      ? filterByKeywords(infos, include, exclude)
      : infos.map(() => true)

  const result: string[] = []
  events.forEach((event, index) => {
    if (!keep[index]) return
    const info = infos[index]
    result.push(
      rewrites && info ? rewriteEvent(info.lines, source, escapedName) : event
    )
  })
  return result
}
