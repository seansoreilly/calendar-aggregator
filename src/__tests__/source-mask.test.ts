import { describe, it, expect } from 'vitest'
import {
  MASK_MARKER,
  isMaskedSourceUrl,
  maskSourceUrl,
  resolveMaskedSourceUrls,
} from '../lib/source-mask'
import { CalendarSource } from '../types/calendar'

const GOOGLE =
  'https://calendar.google.com/calendar/ical/abc%40group.calendar.google.com/private-6f32be0641e77817305f113ab07bbea3/basic.ics'
const OUTLOOK =
  'https://outlook.office365.com/owa/calendar/aee5@cgd.vic.gov.au/9574d4019ea848a9988841017da89bd0/calendar.ics'
const SIGNED =
  'https://southeastleisure.perfectgym.com.au/Api/v2/Files/GetCalendarFile?MemberId=33123&Signature=1F1DD786'
const SECRET_LAST_SEGMENT =
  'https://example.com/feeds/9f45d9dec8409a9efec0e3517edf36aa'

function source(id: number, url: string): CalendarSource {
  return {
    id,
    url,
    name: `Source ${id}`,
    color: '#3b82f6',
    enabled: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    syncStatus: 'idle',
  }
}

describe('maskSourceUrl', () => {
  it('keeps scheme, host and a calendar file name, hides the secret path', () => {
    expect(maskSourceUrl(GOOGLE)).toBe(
      `https://calendar.google.com/${MASK_MARKER}/basic.ics`
    )
    expect(maskSourceUrl(OUTLOOK)).toBe(
      `https://outlook.office365.com/${MASK_MARKER}/calendar.ics`
    )
  })

  it('drops the query string (signed links)', () => {
    const masked = maskSourceUrl(SIGNED)
    expect(masked).toBe(
      `https://southeastleisure.perfectgym.com.au/${MASK_MARKER}`
    )
    expect(masked).not.toContain('Signature')
  })

  it('drops a last segment that is not a calendar file name', () => {
    expect(maskSourceUrl(SECRET_LAST_SEGMENT)).toBe(
      `https://example.com/${MASK_MARKER}`
    )
  })

  it('drops userinfo', () => {
    expect(maskSourceUrl('https://user:pass@example.com/a/cal.ics')).toBe(
      `https://example.com/${MASK_MARKER}/cal.ics`
    )
  })

  it('never contains the secret parts of real source URLs', () => {
    for (const url of [GOOGLE, OUTLOOK, SIGNED, SECRET_LAST_SEGMENT]) {
      const masked = maskSourceUrl(url)
      expect(masked).not.toMatch(/[0-9a-f]{16}/i)
      expect(isMaskedSourceUrl(masked)).toBe(true)
    }
  })

  it('masks unparseable input to the bare marker', () => {
    expect(maskSourceUrl('not a url')).toBe(MASK_MARKER)
  })
})

describe('resolveMaskedSourceUrls', () => {
  const stored = [source(1, GOOGLE), source(2, OUTLOOK), source(3, SIGNED)]

  it('restores unchanged masked URLs to the stored originals', () => {
    const submitted = stored.map(s => ({
      url: maskSourceUrl(s.url),
      name: s.name,
    }))
    expect(resolveMaskedSourceUrls(submitted, stored).map(c => c.url)).toEqual([
      GOOGLE,
      OUTLOOK,
      SIGNED,
    ])
  })

  it('follows reordering', () => {
    const submitted = [stored[2], stored[0]].map(s => ({
      url: maskSourceUrl(s?.url ?? ''),
      name: 'x',
    }))
    expect(resolveMaskedSourceUrls(submitted, stored).map(c => c.url)).toEqual([
      SIGNED,
      GOOGLE,
    ])
  })

  it('maps identical masks to distinct stored sources in order', () => {
    const a =
      'https://calendar.google.com/calendar/ical/a/private-1111111111111111/basic.ics'
    const b =
      'https://calendar.google.com/calendar/ical/b/private-2222222222222222/basic.ics'
    const twins = [source(1, a), source(2, b)]
    const submitted = twins.map(s => ({ url: maskSourceUrl(s.url), name: 'x' }))
    expect(resolveMaskedSourceUrls(submitted, twins).map(c => c.url)).toEqual([
      a,
      b,
    ])
    // Swapped positions still resolve to both originals, one each.
    const reversed = [...submitted].reverse()
    expect(
      new Set(resolveMaskedSourceUrls(reversed, twins).map(c => c.url))
    ).toEqual(new Set([a, b]))
  })

  it('passes full URLs through untouched', () => {
    const fresh = 'https://example.com/new.ics'
    const submitted = [
      { url: maskSourceUrl(GOOGLE), name: 'x' },
      { url: fresh, name: 'y' },
    ]
    expect(resolveMaskedSourceUrls(submitted, stored).map(c => c.url)).toEqual([
      GOOGLE,
      fresh,
    ])
  })

  it('rejects a masked URL that matches no stored source', () => {
    expect(() =>
      resolveMaskedSourceUrls(
        [{ url: `https://evil.example/${MASK_MARKER}/basic.ics`, name: 'x' }],
        stored
      )
    ).toThrow(/does not match a saved calendar/)
  })

  it('rejects reusing one stored source for two masked entries', () => {
    const masked = maskSourceUrl(GOOGLE)
    expect(() =>
      resolveMaskedSourceUrls(
        [
          { url: masked, name: 'x' },
          { url: masked, name: 'y' },
        ],
        stored
      )
    ).toThrow(/Calendar 2/)
  })
})
