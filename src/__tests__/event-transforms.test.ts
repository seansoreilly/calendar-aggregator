import { describe, expect, it } from 'vitest'
import {
  applySourceProcessing,
  escapeICalText,
  foldLine,
  hasSourceProcessing,
} from '@/lib/event-transforms'
import type { SourceProcessing } from '@/types/calendar'

const CRLF = '\r\n'

function ev(lines: string[]): string {
  return ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join(CRLF)
}

const STANDUP = ev([
  'UID:standup@x',
  'DTSTAMP:20261120T010203Z',
  'DTSTART;TZID=Australia/Melbourne:20261203T093000',
  'DTEND;TZID=Australia/Melbourne:20261203T103000',
  'RRULE:FREQ=WEEKLY;BYDAY=TH',
  'EXDATE;TZID=Australia/Melbourne:20261210T093000',
  'SEQUENCE:2',
  'STATUS:CONFIRMED',
  'TRANSP:OPAQUE',
  'ORGANIZER;CN=Alex:mailto:alex@x',
  'ATTENDEE;CN=Sam:mailto:sam@x',
  'SUMMARY;LANGUAGE=en-US:Planning\\, review &',
  '\t sync',
  'DESCRIPTION:Secret agenda line one that is folded',
  '  onto a second physical line',
  'LOCATION:Room 4',
  'URL:https://meet.example.com/abc',
  'X-ALT-DESC;FMTTYPE=text/html:<p>secret</p>',
  'CATEGORIES:Existing',
  'BEGIN:VALARM',
  'ACTION:EMAIL',
  'SUMMARY:Alarm secret',
  'DESCRIPTION:Alarm body secret',
  'ATTENDEE:mailto:cfo@x',
  'TRIGGER:-PT1H',
  'END:VALARM',
])

function run(
  events: string[],
  processing: SourceProcessing,
  name = 'Work'
): string[] {
  return applySourceProcessing(events, { name, ...processing })
}

describe('hasSourceProcessing', () => {
  it('is false for a source without settings or with only empty/false settings', () => {
    expect(hasSourceProcessing({})).toBe(false)
    expect(
      hasSourceProcessing({
        tagTitle: false,
        tagCategory: false,
        busyOnly: false,
        includeKeywords: [],
        excludeKeywords: [],
      })
    ).toBe(false)
  })

  it('is true when any setting is active', () => {
    expect(hasSourceProcessing({ tagTitle: true })).toBe(true)
    expect(hasSourceProcessing({ excludeKeywords: ['x'] })).toBe(true)
  })
})

describe('applySourceProcessing', () => {
  it('returns the identical array when no setting is active', () => {
    const events = [STANDUP]
    expect(run(events, {})).toBe(events)
    expect(run(events, { tagTitle: false, includeKeywords: [] })).toBe(events)
  })

  describe('tagTitle', () => {
    it('prefixes the unfolded SUMMARY value and keeps its parameters', () => {
      const [out] = run([STANDUP], { tagTitle: true })
      expect(out).toContain(
        'SUMMARY;LANGUAGE=en-US:[Work] Planning\\, review & sync'
      )
      expect(out).not.toContain('\t sync')
    })

    it('only touches the event SUMMARY, not the VALARM SUMMARY', () => {
      const [out] = run([STANDUP], { tagTitle: true })
      expect(out).toContain('SUMMARY:Alarm secret')
    })

    it('leaves every other line byte-identical (folding included)', () => {
      const [out] = run([STANDUP], { tagTitle: true })
      expect(out).toContain(
        'DESCRIPTION:Secret agenda line one that is folded\r\n  onto a second physical line'
      )
      const strip = (s: string): string =>
        s
          .split(CRLF)
          .filter(l => !/^(SUMMARY;|\t sync)/.test(l))
          .join(CRLF)
      expect(strip(out ?? '')).toBe(strip(STANDUP))
    })

    it('adds a SUMMARY when the event has none', () => {
      const [out] = run([ev(['UID:a@x', 'DTSTART:20261201T000000Z'])], {
        tagTitle: true,
      })
      expect(out).toBe(
        ev(['UID:a@x', 'DTSTART:20261201T000000Z', 'SUMMARY:[Work]'])
      )
    })

    it('escapes and sanitises the source name', () => {
      const [out] = run(
        [ev(['UID:a@x', 'SUMMARY:Hi'])],
        { tagTitle: true },
        'A, B; C\\D\r\nX-INJECTED:1'
      )
      expect(out).toContain('SUMMARY:[A\\, B\\; C\\\\D\\nX-INJECTED:1] Hi')
      expect(out?.split(CRLF)).not.toContain('X-INJECTED:1')
    })

    it('folds a long tagged SUMMARY at 75 octets without splitting UTF-8', () => {
      const long = 'é'.repeat(60)
      const [out] = run([ev(['UID:a@x', `SUMMARY:${long}`])], {
        tagTitle: true,
      })
      const lines = (out ?? '').split(CRLF)
      for (const line of lines) {
        expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75)
      }
      const unfolded = (out ?? '').replace(/\r\n[ \t]/g, '')
      expect(unfolded).toContain(`SUMMARY:[Work] ${long}`)
    })
  })

  describe('tagCategory', () => {
    it('adds a CATEGORIES line before END:VEVENT and keeps existing ones', () => {
      const [out] = run([STANDUP], { tagCategory: true })
      expect(out).toContain('CATEGORIES:Existing')
      expect(out?.endsWith('END:VALARM\r\nCATEGORIES:Work\r\nEND:VEVENT')).toBe(
        true
      )
    })

    it('escapes commas in the name so it stays a single category', () => {
      const [out] = run([ev(['UID:a@x'])], { tagCategory: true }, 'Home, Kids')
      expect(out).toContain('CATEGORIES:Home\\, Kids')
    })
  })

  describe('busyOnly', () => {
    it('keeps only scheduling properties and replaces the title with Busy', () => {
      const [out] = run([STANDUP], { busyOnly: true })
      expect(out).toBe(
        ev([
          'UID:standup@x',
          'DTSTAMP:20261120T010203Z',
          'DTSTART;TZID=Australia/Melbourne:20261203T093000',
          'DTEND;TZID=Australia/Melbourne:20261203T103000',
          'RRULE:FREQ=WEEKLY;BYDAY=TH',
          'EXDATE;TZID=Australia/Melbourne:20261210T093000',
          'SEQUENCE:2',
          'STATUS:CONFIRMED',
          'TRANSP:OPAQUE',
          'SUMMARY:Busy',
        ])
      )
    })

    it('leaks nothing from continuation lines, VALARMs or X- properties', () => {
      const [out] = run([STANDUP], { busyOnly: true })
      for (const secret of [
        'secret',
        'Secret',
        'Planning',
        'Room 4',
        'alex@x',
        'cfo@x',
        'meet.example.com',
        'VALARM',
        'second physical line',
      ]) {
        expect(out).not.toContain(secret)
      }
    })

    it('keeps RECURRENCE-ID and DURATION so overrides and lengths survive', () => {
      const [out] = run(
        [
          ev([
            'UID:r@x',
            'RECURRENCE-ID:20261210T000000Z',
            'DTSTART:20261211T000000Z',
            'DURATION:PT1H',
            'RDATE:20261224T000000Z',
            'SUMMARY:moved',
          ]),
        ],
        { busyOnly: true }
      )
      expect(out).toContain('RECURRENCE-ID:20261210T000000Z')
      expect(out).toContain('DURATION:PT1H')
      expect(out).toContain('RDATE:20261224T000000Z')
      expect(out).not.toContain('moved')
    })

    it('combines with tagTitle as "[Name] Busy" and with tagCategory', () => {
      const [out] = run([STANDUP], {
        busyOnly: true,
        tagTitle: true,
        tagCategory: true,
      })
      expect(out).toContain('SUMMARY:[Work] Busy')
      expect(out).toContain('CATEGORIES:Work')
      expect(out).not.toContain('CATEGORIES:Existing')
    })

    it('matches property names exactly (DTSTART does not admit DTSTARTX)', () => {
      const [out] = run(
        [
          ev([
            'UID:a@x',
            'DTSTART:20261201T000000Z',
            'DTSTARTX:leak',
            'UIDX:leak',
          ]),
        ],
        { busyOnly: true }
      )
      expect(out).not.toContain('leak')
    })

    it.each([
      [
        'an unclosed VALARM',
        [
          'UID:a@x',
          'SUMMARY:secret',
          'BEGIN:VALARM',
          'DESCRIPTION:alarm secret',
        ],
      ],
      ['a stray END at depth 1', ['UID:a@x', 'END:VALARM', 'SUMMARY:secret']],
      [
        'a nested component left open with tagging',
        ['UID:a@x', 'BEGIN:X-THING', 'X-PROP:secret'],
      ],
    ])('always closes the event when it contains %s', (_, body) => {
      const [out] = run([ev(body)], {
        busyOnly: true,
        tagCategory: true,
      })
      expect(out?.startsWith('BEGIN:VEVENT\r\nUID:a@x')).toBe(true)
      expect(
        out?.endsWith('SUMMARY:Busy\r\nCATEGORIES:Work\r\nEND:VEVENT')
      ).toBe(true)
      expect(out?.match(/END:VEVENT/g)).toHaveLength(1)
      expect(out).not.toContain('secret')
    })

    it('always closes the event for non-busy rewrites too', () => {
      const [out] = run(
        [ev(['UID:a@x', 'SUMMARY:Hi', 'BEGIN:VALARM', 'TRIGGER:-PT5M'])],
        { tagTitle: true }
      )
      expect(out?.endsWith('END:VEVENT')).toBe(true)
      expect(out).toContain('SUMMARY:[Work] Hi')
      expect(out?.match(/END:VEVENT/g)).toHaveLength(1)
    })

    it('handles lowercase property names', () => {
      const [out] = run(
        [ev(['uid:a@x', 'dtstart:20261201T000000Z', 'summary:secret'])],
        { busyOnly: true }
      )
      expect(out).toContain('uid:a@x')
      expect(out).toContain('dtstart:20261201T000000Z')
      expect(out).not.toContain('secret')
    })
  })

  describe('keyword filters', () => {
    const lunch = ev(['UID:lunch@x', 'SUMMARY:Lunch with Kim'])
    const council = ev([
      'UID:council@x',
      'SUMMARY:Ordinary meeting',
      'LOCATION:Council Chambers',
    ])
    const agendaOnly = ev([
      'UID:agenda@x',
      'SUMMARY:Briefing',
      'DESCRIPTION:Item 3: COUNCIL',
      '  budget',
    ])

    it('excludeKeywords drops events matching title, location or description (case-insensitive)', () => {
      expect(
        run([lunch, council, agendaOnly], { excludeKeywords: ['council'] })
      ).toEqual([lunch])
    })

    it('includeKeywords keeps only matching events', () => {
      expect(
        run([lunch, council, agendaOnly], { includeKeywords: ['LUNCH'] })
      ).toEqual([lunch])
    })

    it('matches across folded lines', () => {
      expect(
        run([lunch, agendaOnly], { includeKeywords: ['council budget'] })
      ).toEqual([agendaOnly])
    })

    it('exclude wins over include', () => {
      expect(
        run([lunch, council], {
          includeKeywords: ['lunch', 'meeting'],
          excludeKeywords: ['kim'],
        })
      ).toEqual([council])
    })

    it('does not match text inside VALARMs or other properties', () => {
      const withAlarm = ev([
        'UID:a@x',
        'SUMMARY:Gym',
        'ATTENDEE:mailto:lunch@x',
        'BEGIN:VALARM',
        'DESCRIPTION:lunch',
        'END:VALARM',
      ])
      expect(run([withAlarm], { includeKeywords: ['lunch'] })).toEqual([])
    })

    it('treats keywords as literal text, not patterns', () => {
      const dotty = ev(['UID:a@x', 'SUMMARY:v1.2 release'])
      const other = ev(['UID:b@x', 'SUMMARY:v1x2 release'])
      expect(run([dotty, other], { includeKeywords: ['1.2'] })).toEqual([dotty])
      expect(run([dotty], { includeKeywords: ['(.*)+'] })).toEqual([])
    })

    it('overrides follow their master decision (same UID)', () => {
      const master = ev(['UID:s@x', 'SUMMARY:Lunch', 'RRULE:FREQ=WEEKLY'])
      const moved = ev([
        'UID:s@x',
        'RECURRENCE-ID:20261210T000000Z',
        'SUMMARY:Moved (no keyword)',
      ])
      expect(run([master, moved], { includeKeywords: ['lunch'] })).toEqual([
        master,
        moved,
      ])
      expect(run([master, moved], { excludeKeywords: ['lunch'] })).toEqual([])
    })

    it('judges an orphan override on its own text', () => {
      const orphan = ev([
        'UID:o@x',
        'RECURRENCE-ID:20261210T000000Z',
        'SUMMARY:Lunch moved',
      ])
      expect(run([orphan], { includeKeywords: ['lunch'] })).toEqual([orphan])
      expect(run([orphan], { excludeKeywords: ['lunch'] })).toEqual([])
    })

    it('filters before busyOnly rewrites, so private text can still be matched', () => {
      const out = run([lunch, council], {
        excludeKeywords: ['lunch'],
        busyOnly: true,
      })
      expect(out).toHaveLength(1)
      expect(out[0]).toContain('UID:council@x')
      expect(out[0]).toContain('SUMMARY:Busy')
    })

    it('ignores blank keywords', () => {
      expect(run([lunch], { includeKeywords: ['  '] })).toEqual([lunch])
    })
  })

  it('keeps events with LF-only, indented or malformed lines intact when untouched by filters', () => {
    const odd = ['BEGIN:VEVENT', 'UID:a@x', 'SUMMARY:Lunch', 'END:VEVENT'].join(
      '\n'
    )
    expect(run([odd], { includeKeywords: ['lunch'] })).toEqual([odd])
  })
})

describe('escapeICalText', () => {
  it('escapes backslash, semicolon, comma and newlines; strips other controls', () => {
    expect(escapeICalText('a\\b;c,d\ne\r\nf\tg\x00h')).toBe(
      'a\\\\b\\;c\\,d\\ne\\nfgh'
    )
  })
})

describe('foldLine', () => {
  it('leaves short lines alone', () => {
    expect(foldLine('SUMMARY:short')).toBe('SUMMARY:short')
  })

  it('folds at 75 octets with a single-space continuation', () => {
    const line = `SUMMARY:${'a'.repeat(200)}`
    const folded = foldLine(line)
    const parts = folded.split(CRLF)
    expect(parts[0]).toHaveLength(75)
    for (const part of parts.slice(1)) {
      expect(part.startsWith(' ')).toBe(true)
      expect(part.length).toBeLessThanOrEqual(75)
    }
    expect(folded.replace(/\r\n /g, '')).toBe(line)
  })
})
