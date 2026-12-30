/**
 * Where each service keeps the calendar address. Steps checked against the
 * linked help pages on 31 December 2026.
 */
const GUIDES: {
  name: string
  steps: string
  sources?: { label: string; href: string }[]
}[] = [
  {
    name: 'Google Calendar',
    steps:
      'On a computer: Settings, then your calendar under “Settings for my calendars”, then “Integrate calendar”. Copy “Secret address in iCal format”. Work or school accounts may hide it.',
    sources: [
      {
        label: 'Google Calendar Help',
        href: 'https://support.google.com/calendar/answer/37648',
      },
    ],
  },
  {
    name: 'Apple iCloud',
    steps:
      'At icloud.com/calendar, point to the calendar, select the “i” button, turn on “Public Calendar” and copy the link. On iPhone: Calendar, Calendars, the “i” button, “Public Calendar”, then “Share Link”.',
    sources: [
      {
        label: 'Apple Support: iCloud.com',
        href: 'https://support.apple.com/en-au/guide/icloud/mm6b1a9479/icloud',
      },
      {
        label: 'Apple Support: iPhone',
        href: 'https://support.apple.com/en-au/guide/iphone/iph7613c4fb/ios',
      },
    ],
  },
  {
    name: 'Outlook on the web',
    steps:
      'In Calendar: Settings, “Shared calendars”, then under “Publish a calendar” choose the calendar and level of detail, and select “Publish”. Copy the ICS link, not the HTML one.',
    sources: [
      {
        label: 'Microsoft Support',
        href: 'https://support.microsoft.com/en-us/office/share-your-calendar-in-outlook-on-the-web-7ecef8ae-139c-40d9-bae2-a23977ee58d5',
      },
    ],
  },
  {
    name: 'School and club sites',
    steps:
      'Look on the calendar or fixtures page for “Subscribe”, “iCal” or “.ics”. Press and hold (or right-click) it and copy the link. If there is none, ask the school or club.',
  },
]

export function FindLinkHelp(): React.JSX.Element {
  return (
    <details className="mt-1 text-sm text-graphite">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-ink underline underline-offset-2 hover:text-today">
        Where do I find my link?
      </summary>
      <div className="space-y-4 border-l-2 border-rule pl-4 leading-relaxed">
        {GUIDES.map(guide => (
          <div key={guide.name}>
            <h4 className="font-display font-bold text-ink">{guide.name}</h4>
            <p className="mt-1">{guide.steps}</p>
            {guide.sources?.map(source => (
              <a
                key={source.href}
                href={source.href}
                target="_blank"
                rel="noopener noreferrer"
                className="mr-4 inline-flex min-h-11 items-center text-xs underline underline-offset-2 hover:text-today"
              >
                {source.label}
              </a>
            ))}
          </div>
        ))}
        <p className="border-l-2 border-today pl-3">
          Keep a secret or public calendar link private: anyone who has it can
          read your calendar.
        </p>
      </div>
    </details>
  )
}
