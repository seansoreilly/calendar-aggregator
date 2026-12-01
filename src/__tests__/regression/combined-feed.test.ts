/**
 * Regression (characterisation) tests for the combined feed.
 *
 * These pin the CURRENT output of `combineICalFeeds` for realistic, messy
 * source calendars. New processing features must be opt-in: a collection with
 * no new settings must keep producing exactly this output. If a change makes
 * the golden file differ, that is a backward-compatibility break for every
 * existing subscriber — fix the change, don't regenerate the golden, unless
 * the output change is intended and called out in the PR.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { combineICalFeeds } from '@/lib/ical-combiner'
import { computeICalETag } from '@/lib/calendar-response'
import { CalendarSource } from '@/types/calendar'

const FIXTURES = join(__dirname, '..', 'fixtures', 'regression')
const WORK_URL = 'https://work.example.com/work.ics'
const PERSONAL_URL = 'https://personal.example.com/personal.ics'

function fixture(name: string): string {
  return readFileSync(join(FIXTURES, name), 'utf8')
}

function source(
  url: string,
  name: string,
  overrides: Partial<CalendarSource> = {}
): CalendarSource {
  return {
    id: 1,
    url,
    name,
    color: '#3b82f6',
    enabled: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    syncStatus: 'idle',
    ...overrides,
  }
}

/** Route each stubbed fetch by URL; unknown URLs reject like a dead host. */
function stubFetchByUrl(bodies: Record<string, string | Response>): void {
  vi.mocked(fetch).mockImplementation(async input => {
    const url = typeof input === 'string' ? input : input.toString()
    const body = bodies[url]
    if (body === undefined) throw new Error(`connect ECONNREFUSED ${url}`)
    if (body instanceof Response) return body
    return new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'text/calendar; charset=utf-8' },
    })
  })
}

function calendar(lines: string[], eol = '\r\n'): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Edge//Case//EN',
    ...lines,
    'END:VCALENDAR',
  ].join(eol)
}

function eventBlocks(ics: string): string[] {
  return ics.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g) ?? []
}

const BOTH_SOURCES = [
  source(WORK_URL, 'Work'),
  source(PERSONAL_URL, 'Personal', { id: 2 }),
]

describe('regression: combined feed output', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('golden output', () => {
    it('combines the work + personal fixtures byte-for-byte', async () => {
      stubFetchByUrl({
        [WORK_URL]: fixture('work.ics'),
        [PERSONAL_URL]: fixture('personal.ics'),
      })

      const result = await combineICalFeeds(BOTH_SOURCES)

      expect(result.status).toBe('ok')
      expect(result.calendarsProcessed).toBe(2)
      // 6 work + 4 personal events, minus 1 duplicate shared-dinner UID.
      expect(result.eventsCount).toBe(9)
      expect(result.warnings).toEqual(['Removed 1 duplicate events'])
      expect(result.errors).toEqual([])
      await expect(result.icalContent).toMatchFileSnapshot(
        '../fixtures/regression/combined.golden.ics'
      )
    })

    it('produces a stable ETag for identical inputs', async () => {
      stubFetchByUrl({
        [WORK_URL]: fixture('work.ics'),
        [PERSONAL_URL]: fixture('personal.ics'),
      })

      const first = await combineICalFeeds(BOTH_SOURCES)
      const second = await combineICalFeeds(BOTH_SOURCES)

      expect(first.icalContent).toBe(second.icalContent)
      expect(computeICalETag(first.icalContent)).toBe(
        computeICalETag(second.icalContent)
      )
    })

    it('serves only the healthy source when the other is down (partial)', async () => {
      stubFetchByUrl({ [PERSONAL_URL]: fixture('personal.ics') })

      const result = await combineICalFeeds(BOTH_SOURCES)

      expect(result.status).toBe('partial')
      expect(result.calendarsProcessed).toBe(1)
      expect(result.eventsCount).toBe(4)
      expect(result.errors).toHaveLength(1)
      expect(result.errors[0]).toMatch(/^Failed to fetch calendar "Work": /)
      await expect(result.icalContent).toMatchFileSnapshot(
        '../fixtures/regression/partial-personal-only.golden.ics'
      )
    })
  })

  describe('output envelope', () => {
    it('always emits the aggregator header, never a source header or calendar name', async () => {
      stubFetchByUrl({
        [WORK_URL]: fixture('work.ics'),
        [PERSONAL_URL]: fixture('personal.ics'),
      })

      const { icalContent } = await combineICalFeeds(BOTH_SOURCES)

      expect(
        icalContent.startsWith(
          'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Calendar Aggregator//EN\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\n'
        )
      ).toBe(true)
      expect(icalContent.endsWith('END:VEVENT\r\nEND:VCALENDAR')).toBe(true)
      expect(icalContent).not.toContain('X-WR-CALNAME')
      expect(icalContent).not.toContain('X-WR-TIMEZONE')
      expect(icalContent).not.toContain('Google Inc')
      expect(icalContent).not.toContain('Apple Inc')
      expect(icalContent).not.toContain('﻿')
    })

    it('normalises every line ending to CRLF, including LF-only sources', async () => {
      stubFetchByUrl({
        [WORK_URL]: fixture('work.ics'),
        [PERSONAL_URL]: fixture('personal.ics'),
      })

      const { icalContent } = await combineICalFeeds(BOTH_SOURCES)

      expect(icalContent).not.toMatch(/[^\r]\n/)
    })

    it('emits only the header and footer when every source is empty', async () => {
      stubFetchByUrl({ [WORK_URL]: calendar([]) })

      const result = await combineICalFeeds([source(WORK_URL, 'Empty')])

      expect(result.status).toBe('ok')
      expect(result.eventsCount).toBe(0)
      expect(result.warnings).toEqual(['No events found in calendar: Empty'])
      expect(result.icalContent).toBe(
        'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Calendar Aggregator//EN\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\nEND:VCALENDAR'
      )
    })

    it('keeps timezones from a source that has no events', async () => {
      stubFetchByUrl({
        [WORK_URL]: calendar([
          'BEGIN:VTIMEZONE',
          'TZID:Europe/London',
          'END:VTIMEZONE',
        ]),
      })

      const { icalContent, eventsCount } = await combineICalFeeds([
        source(WORK_URL, 'Zones only'),
      ])

      expect(eventsCount).toBe(0)
      expect(icalContent).toContain(
        'BEGIN:VTIMEZONE\r\nTZID:Europe/London\r\nEND:VTIMEZONE'
      )
    })
  })

  describe('event content is passed through untouched', () => {
    async function combinedWorkEvents(): Promise<string[]> {
      stubFetchByUrl({ [WORK_URL]: fixture('work.ics') })
      const { icalContent } = await combineICalFeeds([source(WORK_URL, 'Work')])
      return eventBlocks(icalContent)
    }

    it('preserves folded continuation lines verbatim (no unfolding or refolding)', async () => {
      const [standup] = await combinedWorkEvents()
      expect(standup).toContain(
        'DESCRIPTION:Agenda:\\n1. Roadmap\\; priorities\\n2. A deliberately long line that\r\n  is folded across two physical lines per RFC 5545 section 3.1'
      )
    })

    it('preserves escaped text, attendees, organiser and X- properties', async () => {
      const [standup] = await combinedWorkEvents()
      expect(standup).toContain('SUMMARY:Planning\\, review & sync')
      expect(standup).toContain('LOCATION:Room 4\\, Level 2')
      expect(standup).toContain(
        'ORGANIZER;CN=Alex Lead:mailto:alex@work.example.com'
      )
      expect(standup).toContain('PARTSTAT=ACCEPTED;CN=Sam Dev')
      expect(standup).toContain(
        'X-GOOGLE-CONFERENCE:https://meet.example.com/abc-defg-hij'
      )
    })

    it('preserves a parameterised SUMMARY folded with a TAB continuation', async () => {
      const events = await combinedWorkEvents()
      const outlook = events.find(e => e.includes('@outlook.example'))
      expect(outlook).toContain(
        'SUMMARY;LANGUAGE=en-US:Quarterly budget review with finance and the\r\n\t external auditors'
      )
    })

    it('preserves X-ALT-DESC and a VALARM carrying its own SUMMARY/DESCRIPTION/ATTENDEE', async () => {
      const events = await combinedWorkEvents()
      const outlook = events.find(e => e.includes('@outlook.example'))
      expect(outlook).toContain(
        'X-ALT-DESC;FMTTYPE=text/html:<html><body><p>Confidential agenda</p></body></html>'
      )
      expect(outlook).toContain(
        'BEGIN:VALARM\r\nACTION:EMAIL\r\nSUMMARY:Budget review reminder\r\nDESCRIPTION:Bring the confidential forecast\r\nATTENDEE:mailto:cfo@work.example.com\r\nTRIGGER:-PT1H\r\nEND:VALARM'
      )
    })

    it('keeps a nested VALARM inside its event', async () => {
      const [standup] = await combinedWorkEvents()
      expect(standup).toContain(
        'BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:Reminder\r\nTRIGGER:-PT10M\r\nEND:VALARM\r\nEND:VEVENT'
      )
    })

    it('keeps cancelled events (no status filtering by default)', async () => {
      const events = await combinedWorkEvents()
      expect(events.some(e => e.includes('STATUS:CANCELLED'))).toBe(true)
    })

    it('does not add titles, categories, colours, alarms or privacy rewrites', async () => {
      stubFetchByUrl({
        [WORK_URL]: fixture('work.ics'),
        [PERSONAL_URL]: fixture('personal.ics'),
      })
      const { icalContent } = await combineICalFeeds(BOTH_SOURCES)

      expect(icalContent).not.toMatch(/SUMMARY:\[(Work|Personal)\]/)
      expect(icalContent).not.toMatch(/^COLOR:/m)
      expect(icalContent).not.toMatch(/SUMMARY:Busy/)
      // Only the source's own CATEGORIES and VALARM survive.
      expect(icalContent.match(/^CATEGORIES:/gm)).toHaveLength(1)
      expect(icalContent.match(/BEGIN:VALARM/g)).toHaveLength(2)
      // Private details remain (privacy mode is opt-in, not default).
      expect(icalContent).toContain('LOCATION:12 Clinic St')
    })

    it('preserves multibyte UTF-8 text', async () => {
      stubFetchByUrl({ [PERSONAL_URL]: fixture('personal.ics') })
      const { icalContent } = await combineICalFeeds([
        source(PERSONAL_URL, 'Personal'),
      ])
      expect(icalContent).toContain('SUMMARY:Mum’s birthday 🎂')
    })
  })

  describe('deduplication edge cases', () => {
    it('picks the duplicate from the earlier source in collection order, not fetch order', async () => {
      // Make the first source respond last.
      vi.mocked(fetch).mockImplementation(async input => {
        const url = typeof input === 'string' ? input : input.toString()
        if (url === WORK_URL) {
          await new Promise(resolve => setTimeout(resolve, 20))
          return new Response(fixture('work.ics'), { status: 200 })
        }
        return new Response(fixture('personal.ics'), { status: 200 })
      })

      const { icalContent } = await combineICalFeeds(BOTH_SOURCES)

      expect(icalContent).toContain('SUMMARY:Team dinner (work copy)')
      expect(icalContent).not.toContain('SUMMARY:Team dinner (personal copy)')
    })

    it('reversing source order flips the winner', async () => {
      stubFetchByUrl({
        [WORK_URL]: fixture('work.ics'),
        [PERSONAL_URL]: fixture('personal.ics'),
      })

      const { icalContent } = await combineICalFeeds([
        source(PERSONAL_URL, 'Personal'),
        source(WORK_URL, 'Work', { id: 2 }),
      ])

      expect(icalContent).toContain('SUMMARY:Team dinner (personal copy)')
      expect(icalContent).not.toContain('SUMMARY:Team dinner (work copy)')
    })

    it('keeps every event without a UID, even exact copies', async () => {
      const noUid = [
        'BEGIN:VEVENT',
        'DTSTART:20261201T000000Z',
        'SUMMARY:Anonymous',
        'END:VEVENT',
      ]
      stubFetchByUrl({ [WORK_URL]: calendar([...noUid, ...noUid]) })

      const result = await combineICalFeeds([source(WORK_URL, 'Work')])

      expect(result.eventsCount).toBe(2)
      expect(result.warnings).toEqual([])
    })

    it('treats UIDs case-sensitively', async () => {
      stubFetchByUrl({
        [WORK_URL]: calendar([
          'BEGIN:VEVENT',
          'UID:Case@Example',
          'END:VEVENT',
          'BEGIN:VEVENT',
          'UID:case@example',
          'END:VEVENT',
        ]),
      })

      const result = await combineICalFeeds([source(WORK_URL, 'Work')])

      expect(result.eventsCount).toBe(2)
    })

    it('keeps the recurring master and its override (same UID, RECURRENCE-ID differs)', async () => {
      stubFetchByUrl({ [WORK_URL]: fixture('work.ics') })
      const { icalContent } = await combineICalFeeds([source(WORK_URL, 'Work')])
      const oneOnOnes = eventBlocks(icalContent).filter(e =>
        e.includes('UID:weekly-1on1@work.example.com')
      )
      expect(oneOnOnes).toHaveLength(2)
    })

    it('dedupes the same source listed twice', async () => {
      stubFetchByUrl({ [WORK_URL]: fixture('work.ics') })

      const result = await combineICalFeeds([
        source(WORK_URL, 'Work'),
        source(WORK_URL, 'Work again', { id: 2 }),
      ])

      expect(result.eventsCount).toBe(6)
      expect(result.icalContent.match(/BEGIN:VTIMEZONE/g)).toHaveLength(1)
      expect(result.warnings).toEqual(['Removed 6 duplicate events'])
    })
  })

  describe('source handling edge cases', () => {
    it('never fetches a disabled source, even one that would fail', async () => {
      stubFetchByUrl({ [WORK_URL]: fixture('work.ics') })

      const result = await combineICalFeeds([
        source(WORK_URL, 'Work'),
        source('https://dead.example.com/x.ics', 'Dead', {
          id: 2,
          enabled: false,
        }),
      ])

      expect(result.status).toBe('ok')
      expect(fetch).toHaveBeenCalledTimes(1)
    })

    it('treats an HTML error page with 200 as a failed source', async () => {
      stubFetchByUrl({
        [WORK_URL]: fixture('work.ics'),
        [PERSONAL_URL]: new Response('<html>Sign in</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
      })

      const result = await combineICalFeeds(BOTH_SOURCES)

      expect(result.status).toBe('partial')
      expect(result.eventsCount).toBe(6)
    })

    it('ignores an unterminated trailing VEVENT', async () => {
      stubFetchByUrl({
        [WORK_URL]: [
          'BEGIN:VCALENDAR',
          'BEGIN:VEVENT',
          'UID:complete@x',
          'END:VEVENT',
          'BEGIN:VEVENT',
          'UID:truncated@x',
        ].join('\r\n'),
      })

      const result = await combineICalFeeds([source(WORK_URL, 'Work')])

      expect(result.eventsCount).toBe(1)
      expect(result.icalContent).not.toContain('truncated@x')
    })
  })

  describe('opt-in source processing', () => {
    function stubBoth(): void {
      stubFetchByUrl({
        [WORK_URL]: fixture('work.ics'),
        [PERSONAL_URL]: fixture('personal.ics'),
      })
    }

    it('settings on one source leave the other source byte-identical', async () => {
      stubBoth()
      const golden = await combineICalFeeds(BOTH_SOURCES)
      stubBoth()
      const tagged = await combineICalFeeds([
        source(WORK_URL, 'Work', { tagTitle: true, busyOnly: true }),
        source(PERSONAL_URL, 'Personal', { id: 2 }),
      ])

      const personalOnly = (ics: string): string[] =>
        eventBlocks(ics).filter(e => e.includes('personal.example'))
      expect(personalOnly(tagged.icalContent)).toEqual(
        personalOnly(golden.icalContent)
      )
      expect(tagged.icalContent).toContain('SUMMARY:[Work] Busy')
      expect(tagged.icalContent).not.toContain('Planning')
    })

    it('explicitly false/empty settings produce the golden output', async () => {
      stubBoth()
      const result = await combineICalFeeds([
        source(WORK_URL, 'Work', {
          tagTitle: false,
          tagCategory: false,
          busyOnly: false,
          includeKeywords: [],
          excludeKeywords: [' '],
        }),
        source(PERSONAL_URL, 'Personal', { id: 2 }),
      ])
      expect(result.icalContent).toBe(fixture('combined.golden.ics'))
    })

    it('filters run before cross-source dedup: an excluded copy lets the other source win', async () => {
      stubBoth()
      const result = await combineICalFeeds([
        source(WORK_URL, 'Work', { excludeKeywords: ['team dinner'] }),
        source(PERSONAL_URL, 'Personal', { id: 2 }),
      ])

      expect(result.icalContent).toContain(
        'SUMMARY:Team dinner (personal copy)'
      )
      expect(result.icalContent).not.toContain('(work copy)')
      expect(result.warnings).not.toContain('Removed 1 duplicate events')
    })

    it('a busy-only source still wins dedup and hides the other copy details', async () => {
      stubBoth()
      const result = await combineICalFeeds([
        source(WORK_URL, 'Work', { busyOnly: true }),
        source(PERSONAL_URL, 'Personal', { id: 2 }),
      ])
      const dinner = eventBlocks(result.icalContent).filter(e =>
        e.includes('UID:shared-dinner@example.org')
      )
      expect(dinner).toHaveLength(1)
      expect(dinner[0]).toContain('SUMMARY:Busy')
    })

    it('include filter keeps the recurring series and its override together', async () => {
      stubFetchByUrl({ [WORK_URL]: fixture('work.ics') })
      const result = await combineICalFeeds([
        source(WORK_URL, 'Work', { includeKeywords: ['1:1 with manager'] }),
      ])
      expect(result.eventsCount).toBe(2)
    })

    it('still warns about an empty source based on what it served, not what was filtered', async () => {
      stubFetchByUrl({ [WORK_URL]: fixture('work.ics') })
      const result = await combineICalFeeds([
        source(WORK_URL, 'Work', { includeKeywords: ['no such thing'] }),
      ])
      expect(result.status).toBe('ok')
      expect(result.eventsCount).toBe(0)
      expect(result.warnings).toEqual([])
    })
  })

  describe('opt-in calendar name header', () => {
    it('adds NAME and X-WR-CALNAME after the fixed header when a name is given', async () => {
      stubFetchByUrl({
        [WORK_URL]: fixture('work.ics'),
        [PERSONAL_URL]: fixture('personal.ics'),
      })
      const result = await combineICalFeeds(BOTH_SOURCES, 15000, undefined, {
        calendarName: 'Sean - All',
      })
      const golden = fixture('combined.golden.ics')
      expect(result.icalContent).toBe(
        golden.replace(
          'METHOD:PUBLISH\r\n',
          'METHOD:PUBLISH\r\nNAME:Sean - All\r\nX-WR-CALNAME:Sean - All\r\n'
        )
      )
    })

    it('escapes the name as iCal TEXT', async () => {
      stubFetchByUrl({ [WORK_URL]: fixture('work.ics') })
      const { icalContent } = await combineICalFeeds(
        [source(WORK_URL, 'Work')],
        15000,
        undefined,
        { calendarName: 'Home, Work; Kids' }
      )
      expect(icalContent).toContain('X-WR-CALNAME:Home\\, Work\\; Kids\r\n')
    })

    it('an empty or absent name leaves the golden output unchanged', async () => {
      stubFetchByUrl({
        [WORK_URL]: fixture('work.ics'),
        [PERSONAL_URL]: fixture('personal.ics'),
      })
      const result = await combineICalFeeds(BOTH_SOURCES, 15000, undefined, {
        calendarName: '  ',
      })
      expect(result.icalContent).toBe(fixture('combined.golden.ics'))
    })
  })
})
