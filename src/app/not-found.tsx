import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'Page not found | Calendar Aggregator',
}

export default function NotFound(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-3xl px-5 py-14 sm:px-8">
      <div className="border-2 border-ink bg-sheet p-8">
        <p className="font-mono text-xs uppercase tracking-[0.18em] text-graphite">
          404
        </p>
        <h1 className="mt-3 font-display text-3xl font-extrabold tracking-tightest text-ink">
          Page not found
        </h1>
        <p className="mt-3 max-w-md text-sm text-graphite">
          Check the address. To edit a calendar you made, open its manage page.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex min-h-11 items-center bg-ink px-5 py-2.5 text-sm font-semibold text-paper transition-opacity hover:opacity-85"
        >
          Go to the home page
        </Link>
      </div>
    </div>
  )
}
