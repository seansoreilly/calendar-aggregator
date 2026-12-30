import { afterEach, describe, expect, it, vi } from 'vitest'
import { combineICalFeeds, foldICalLine } from '@/lib/ical-combiner'

// Longer than one 75 octet line, so both UIDs share their first line.
const PREFIX = `https://example.com/events/${'term-one/'.repeat(8)}`

const calendar = (...lines: string[]): string =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', ...lines, 'END:VCALENDAR'].join('\r\n')

const event = (...lines: string[]): string =>
  ['BEGIN:VEVENT', ...lines, 'DTSTART:20260301T090000Z', 'END:VEVENT'].join(
    '\r\n'
  )

const alarm = [
  'BEGIN:VALARM',
  'UID:default-alarm',
  'ACTION:DISPLAY',
  'TRIGGER:-PT15M',
  'END:VALARM',
]

const timezone = (tzid: string): string =>
  [
    'BEGIN:VTIMEZONE',
    foldICalLine(`TZID:${tzid}`),
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:+1000',
    'TZOFFSETTO:+1000',
    'END:STANDARD',
    'END:VTIMEZONE',
  ].join('\r\n')

const combine = async (a: string, b: string): Promise<string> => {
  const feeds: Record<string, string> = {
    'https://example.com/a.ics': a,
    'https://example.com/b.ics': b,
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: RequestInfo | URL) => new Response(feeds[String(url)]))
  )
  const result = await combineICalFeeds(
    Object.keys(feeds).map((url, index) => ({
      id: index + 1,
      url,
      name: `Cal ${index + 1}`,
      color: '#000000',
      enabled: true,
      createdAt: '2026-01-01T00:00:00Z',
    }))
  )
  return result.icalContent
}

const count = (content: string, marker: string): number =>
  content.split(marker).length - 1

afterEach(() => vi.unstubAllGlobals())

describe('dedup keys', () => {
  it('keeps two long folded UIDs that share a first line', async () => {
    const one = event(foldICalLine(`UID:${PREFIX}0001`))
    const two = event(foldICalLine(`UID:${PREFIX}0002`))
    const out = await combine(calendar(one), calendar(two))
    expect(count(out, 'BEGIN:VEVENT')).toBe(2)
    // The blocks are served exactly as they arrived.
    expect(out).toContain(one)
    expect(out).toContain(two)
  })

  it('still removes the same UID folded at different places', async () => {
    const folded = event(foldICalLine(`UID:${PREFIX}0001`))
    const out = await combine(
      calendar(folded),
      calendar(event(`UID:${PREFIX}0001`))
    )
    expect(count(out, 'BEGIN:VEVENT')).toBe(1)
  })

  it('ignores a VALARM UID placed before the event UID', async () => {
    const out = await combine(
      calendar(event(...alarm, 'UID:one')),
      calendar(event(...alarm, 'UID:two'))
    )
    expect(count(out, 'BEGIN:VEVENT')).toBe(2)
  })

  it('keeps overrides whose folded RECURRENCE-ID differs late', async () => {
    const id = (day: string): string =>
      `RECURRENCE-ID;TZID=${'Example/'.repeat(9)}Zone:202603${day}T090000`
    const out = await combine(
      calendar(event('UID:series', foldICalLine(id('01')))),
      calendar(event('UID:series', foldICalLine(id('08'))))
    )
    expect(count(out, 'BEGIN:VEVENT')).toBe(2)
  })

  it('keeps two timezones whose folded TZIDs differ late', async () => {
    const out = await combine(
      calendar(timezone(`${PREFIX}east`)),
      calendar(timezone(`${PREFIX}west`))
    )
    expect(count(out, 'BEGIN:VTIMEZONE')).toBe(2)
  })
})
