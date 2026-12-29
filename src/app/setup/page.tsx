import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'Add a combined calendar to Google, Apple or Outlook',
  description:
    'Step-by-step: subscribe to your combined calendar link in Google Calendar, iPhone, iPad, Mac and Outlook, and how often each one updates.',
  alternates: { canonical: '/setup' },
}

interface Guide {
  id: string
  name: string
  steps: string[]
  notes: string[]
  source: { label: string; href: string }
}

/** Steps checked against each vendor's help page on 27 December 2026. */
const GUIDES: Guide[] = [
  {
    id: 'google',
    name: 'Google Calendar',
    steps: [
      'On a computer, open calendar.google.com.',
      'On the left, next to “Other calendars”, select the + icon, then “From URL”.',
      'Paste your subscription URL.',
      'Select “Add calendar”. It appears under “Other calendars”.',
    ],
    notes: [
      'You can’t add it in the Google Calendar phone app. Add it on a computer and it then shows in the app.',
      'Google decides when to check for changes, and it can take many hours. There is no refresh button.',
    ],
    source: {
      label: 'Google Calendar Help',
      href: 'https://support.google.com/calendar/answer/37100',
    },
  },
  {
    id: 'iphone',
    name: 'iPhone and iPad',
    steps: [
      'Open Calendar and tap “Calendars”.',
      'Tap “Add Calendar”, then “Add Subscription Calendar”.',
      'Paste your subscription URL, then tap “Find” (“Subscribe” on iOS 18 or earlier).',
      'Enter a name and choose a colour.',
      'For “Account”, choose iCloud to see it on all your Apple devices, then tap Done (“Add” on iOS 18 or earlier).',
    ],
    notes: [],
    source: {
      label: 'Apple Support',
      href: 'https://support.apple.com/en-au/102301',
    },
  },
  {
    id: 'mac',
    name: 'Mac',
    steps: [
      'In Calendar, choose File, then “New Calendar Subscription”.',
      'Paste your subscription URL and click “Subscribe”.',
      'Enter a name and choose a colour.',
      'For “Location”, choose iCloud to see it on all your Apple devices, then click OK.',
    ],
    notes: [
      'To change how often it updates, Control-click the calendar’s name, choose “Get Info” and set “Auto-refresh”. To update now, choose View, then “Refresh Calendars”.',
    ],
    source: {
      label: 'Apple Support',
      href: 'https://support.apple.com/en-au/102301',
    },
  },
  {
    id: 'outlook',
    name: 'Outlook on the web and Outlook.com',
    steps: [
      'Sign in and open Calendar.',
      'Select “Add calendar”, then “Subscribe from web”.',
      'Paste your subscription URL.',
      'Enter a name if asked, then select “Import”.',
    ],
    notes: [
      'Microsoft says updates arrive about every 3 to 6 hours, and sometimes take more than 24.',
      'Choose “Subscribe from web”, not “Upload from file”. An uploaded file never updates.',
    ],
    source: {
      label: 'Microsoft Support',
      href: 'https://support.microsoft.com/en-us/office/import-or-subscribe-to-a-calendar-in-outlook-com-or-outlook-on-the-web-cff1429c-5af6-41ec-a5b4-74f2c278e98c',
    },
  },
]

/** Only behaviour the app has: see calendar-fetch, ical-combiner and the feed route. */
const TROUBLESHOOTING: { title: string; items: string[] }[] = [
  {
    title: 'Events are missing',
    items: [
      'Open the subscription URL in a browser to get the combined calendar file. If your events are in it, your calendar app hasn’t updated yet.',
      'Open your collection’s manage page with your management token. It checks each enabled source and shows its last successful read and how many events that supplied. A source that is switched off adds nothing.',
      'If your subscription URL has “past”, “future”, “start” or “end” after a question mark, events outside that window are left out.',
      'Events with the same ID in more than one source appear once.',
      'A source that takes longer than 5 seconds is skipped unless a copy of it is held. For a slow but working source, add ?timeout=15000 to the subscription URL (30000 is the most; use & if the URL already has a ?).',
    ],
  },
  {
    title: 'Updates are slow',
    items: [
      'A combined feed response can be reused for up to 5 minutes.',
      'After that, your calendar app decides when to fetch it again. See the notes for your app above: it can take many hours.',
    ],
  },
  {
    title: 'It has stopped updating',
    items: [
      'Check the manage page for sources that are not loading. A sharing link that was reset or removed has to be replaced there with the new one.',
      'If a source stops loading, subscribers usually keep seeing its last good copy for up to 7 days. After that its events drop out until it loads again.',
      'If the manage page says the collection was not found, it has been deleted or the ID is wrong. Create a new one and subscribe to its URL.',
    ],
  },
]

const LINK_CLASS = 'text-ink underline underline-offset-2 hover:text-today'
const HEADING_CLASS =
  'border-b border-ink pb-2 font-display text-sm font-bold uppercase tracking-[0.14em] text-ink'

export default function SetupPage(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-3xl space-y-12 px-5 py-14 sm:px-8">
      <div>
        <p className="font-mono text-xs uppercase tracking-[0.18em] text-graphite">
          Setup
        </p>
        <h1 className="mt-3 font-display text-4xl font-extrabold tracking-tightest text-ink sm:text-5xl">
          Add your combined calendar
        </h1>
        <p className="mt-4 max-w-xl text-graphite">
          You need the subscription URL you were given when you created your
          collection. Don&apos;t have one?{' '}
          <Link href="/" className={LINK_CLASS}>
            Combine your calendars first
          </Link>
          .
        </p>
        <ul className="mt-6 flex flex-wrap gap-x-6 text-sm">
          {GUIDES.map(guide => (
            <li key={guide.id}>
              <a
                href={`#${guide.id}`}
                className={`inline-flex min-h-11 items-center ${LINK_CLASS}`}
              >
                {guide.name}
              </a>
            </li>
          ))}
          <li>
            <a
              href="#troubleshooting"
              className={`inline-flex min-h-11 items-center ${LINK_CLASS}`}
            >
              Troubleshooting
            </a>
          </li>
        </ul>
      </div>

      {GUIDES.map(guide => (
        <section key={guide.id} id={guide.id} className="scroll-mt-24">
          <h2 className={HEADING_CLASS}>{guide.name}</h2>
          <ol className="mt-4 space-y-3 text-sm leading-relaxed text-graphite">
            {guide.steps.map((step, index) => (
              <li key={step} className="flex gap-3">
                <span
                  className="mt-0.5 font-mono text-xs font-semibold text-today"
                  aria-hidden="true"
                >
                  {String(index + 1).padStart(2, '0')}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          {guide.notes.map(note => (
            <p
              key={note}
              className="mt-4 border-l-2 border-rule py-1 pl-4 text-sm leading-relaxed text-graphite"
            >
              {note}
            </p>
          ))}
          <p className="mt-4 text-xs text-graphite">
            Source:{' '}
            <a
              href={guide.source.href}
              target="_blank"
              rel="noopener noreferrer"
              className={LINK_CLASS}
            >
              {guide.source.label}
            </a>
          </p>
        </section>
      ))}

      <section id="troubleshooting" className="scroll-mt-24">
        <h2 className={HEADING_CLASS}>Troubleshooting</h2>
        {TROUBLESHOOTING.map(topic => (
          <div key={topic.title} className="mt-6">
            <h3 className="font-display text-sm font-bold text-ink">
              {topic.title}
            </h3>
            <ul className="mt-3 list-disc space-y-3 pl-5 text-sm leading-relaxed text-graphite">
              {topic.items.map(item => (
                <li key={item} className="break-words">
                  {item}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  )
}
