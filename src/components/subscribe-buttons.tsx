import { openSubscription } from '../lib/subscribe-links'
import { trackEvent } from '../lib/gtag'

interface SubscribeButtonsProps {
  feedUrl: string
}

const BUTTON_CLASS =
  'flex min-h-11 items-center justify-center border border-ink px-3 py-2 text-center text-sm font-semibold text-ink transition-colors hover:bg-ink hover:text-paper'

const STEPS = [
  { provider: 'google', label: 'Google' },
  { provider: 'outlook', label: 'Outlook' },
] as const

export function SubscribeButtons({
  feedUrl,
}: SubscribeButtonsProps): React.JSX.Element {
  const track = (provider: string): void =>
    trackEvent('calendar_add_clicked', { provider })

  return (
    <div>
      <p className="font-mono text-[11px] uppercase tracking-wider text-graphite">
        Add it to your calendar
      </p>
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => {
            track('apple')
            openSubscription(feedUrl)
          }}
          className={BUTTON_CLASS}
        >
          Add to Apple
        </button>
        {/* New tab: leaving would lose the one-time management token. */}
        {STEPS.map(({ provider, label }) => (
          <a
            key={provider}
            href={`/setup#${provider}`}
            target="_blank"
            rel="noopener"
            onClick={() => track(provider)}
            className={BUTTON_CLASS}
          >
            Add to {label}: steps
          </a>
        ))}
      </div>
      <p className="mt-2 text-sm text-graphite">
        Apple opens Calendar on an iPhone, iPad or Mac and asks you to
        subscribe. For Google or Outlook, copy your subscription URL, then
        follow the steps. If the Apple button does nothing,{' '}
        <a
          href="/setup#iphone"
          target="_blank"
          rel="noopener"
          className="text-ink underline underline-offset-2 hover:text-today"
        >
          add it by hand
        </a>
        .
      </p>
    </div>
  )
}
