import { describe, expect, it } from 'vitest'
import {
  GOOGLE_PAGE_MESSAGE,
  ICLOUD_PAGE_MESSAGE,
  MISSING_SCHEME_MESSAGE,
  OUTLOOK_PAGE_MESSAGE,
  describeWrongLink,
  findRepeatedFeeds,
} from '../lib/source-link'

describe('describeWrongLink', () => {
  it.each([
    ['https://calendar.google.com/calendar/u/0/r', GOOGLE_PAGE_MESSAGE],
    ['https://calendar.google.com/calendar/u/1/r/week', GOOGLE_PAGE_MESSAGE],
    ['https://calendar.google.com/calendar/u/0?cid=fake', GOOGLE_PAGE_MESSAGE],
    [
      'https://calendar.google.com/calendar/embed?src=fake%40example.com',
      GOOGLE_PAGE_MESSAGE,
    ],
    ['https://www.google.com/calendar/render?cid=x', GOOGLE_PAGE_MESSAGE],
    ['https://outlook.live.com/calendar/0/view/month', OUTLOOK_PAGE_MESSAGE],
    [
      'https://outlook.office365.com/owa/calendar/fake/fake/calendar.html',
      OUTLOOK_PAGE_MESSAGE,
    ],
    ['https://www.icloud.com/calendar/', ICLOUD_PAGE_MESSAGE],
    ['calendar.google.com/calendar/ical/x/basic.ics', MISSING_SCHEME_MESSAGE],
    ['example.com', MISSING_SCHEME_MESSAGE],
  ])('explains %s', (url, message) => {
    expect(describeWrongLink(url)).toBe(message)
  })

  it.each([
    'https://calendar.google.com/calendar/ical/fake%40example.com/private-fake/basic.ics',
    'https://calendar.google.com/calendar/ical/en.australian%23holiday/public/basic.ics',
    'webcal://p01-caldav.icloud.com/published/2/fake',
    'https://outlook.live.com/owa/calendar/fake/fake/cid-fake/calendar.ics',
    'https://outlook.office365.com/owa/calendar/fake/fake/reachcalendar.ics',
    'https://example.com/calendar',
    'webcal://example.com/fake.ics',
    'https://calendar.google.com/…/basic.ics',
    'exam',
    '',
  ])('leaves %s alone', url => {
    expect(describeWrongLink(url)).toBeNull()
  })
})

describe('findRepeatedFeeds', () => {
  it('points at the first copy, treating webcal and https as one feed', () => {
    expect(
      findRepeatedFeeds([
        'https://example.com/fake.ics',
        'https://example.com/other.ics',
        ' webcal://EXAMPLE.com/fake.ics ',
        '',
        '',
      ])
    ).toEqual([undefined, undefined, 1, undefined, undefined])
  })

  it('ignores masked addresses', () => {
    const masked = 'https://example.com/…/basic.ics'
    expect(findRepeatedFeeds([masked, masked])).toEqual([undefined, undefined])
  })
})
