import { useEffect, useId, useRef } from 'react'
import { Trash2 } from 'lucide-react'
import { twMerge } from 'tailwind-merge'
import { CalendarRow, FIELD_CLASS } from '../lib/collection-form'
import { SourceStatus } from '../types/calendar'
import { FindLinkHelp } from './find-link-help'
import { MISSING_SCHEME_MESSAGE, describeWrongLink } from '../lib/source-link'

interface CalendarSourceRowProps {
  row: CalendarRow
  index: number
  onChange: (
    index: number,
    field: keyof CalendarRow,
    value: string | boolean
  ) => void
  onRemove: (index: number) => void
  canRemove: boolean
  error?: string | undefined
  showEnabled?: boolean
  status?: SourceStatus | undefined
  /** 1-based position of an earlier row with the same feed. */
  repeatOf?: number | undefined
}

const LAST_GOOD_FORMAT: Intl.DateTimeFormatOptions = {
  dateStyle: 'medium',
  timeStyle: 'short',
}

export function formatReadTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, LAST_GOOD_FORMAT)
}

function failureConsequence(lastGoodAt: string | null): string {
  if (!lastGoodAt) {
    return 'Its events are missing from the combined feed until it loads again.'
  }
  return `Subscribers still see its events as they were on ${formatReadTime(lastGoodAt)}, for up to 7 days.`
}

function lastReadSummary(
  lastGoodAt: string | null,
  eventCount: number | null
): string {
  if (!lastGoodAt || eventCount === null) {
    return 'Last successful read: no copy held.'
  }
  const events = eventCount === 1 ? 'event' : 'events'
  return `Last successful read: ${formatReadTime(lastGoodAt)}, ${eventCount} ${events}.`
}

export function CalendarSourceRow({
  row,
  index,
  onChange,
  onRemove,
  canRemove,
  error,
  showEnabled = false,
  status,
  repeatOf,
}: CalendarSourceRowProps): React.JSX.Element {
  // Field ids come from useId rather than row.id: row ids are time-based and
  // differ between server and client render, which would break hydration.
  const fieldId = useId()
  const nameFieldId = `${fieldId}-name`
  const urlFieldId = `${fieldId}-url`
  const enabledFieldId = `${fieldId}-enabled`

  const wrongLink = describeWrongLink(row.url)
  const urlRef = useRef<HTMLInputElement>(null)
  // The browser rejects a scheme-less address before submit; give it our words.
  useEffect(() => {
    urlRef.current?.setCustomValidity(
      wrongLink === MISSING_SCHEME_MESSAGE ? wrongLink : ''
    )
  }, [wrongLink])

  return (
    <div className="flex items-start gap-2 py-4 sm:gap-3">
      <span
        className="mt-3.5 w-5 shrink-0 font-mono text-[11px] text-graphite"
        aria-hidden="true"
      >
        {String(index + 1).padStart(2, '0')}
      </span>

      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <label htmlFor={urlFieldId} className="sr-only">
            Calendar URL
          </label>
          <input
            id={urlFieldId}
            ref={urlRef}
            type="url"
            required
            value={row.url}
            onChange={e => onChange(index, 'url', e.target.value)}
            placeholder="https://calendar.google.com/.../basic.ics"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${urlFieldId}-error` : undefined}
            className={twMerge(
              FIELD_CLASS,
              'font-mono md:text-xs',
              error && 'border-today'
            )}
          />
          {error && (
            <p id={`${urlFieldId}-error`} className="mt-1.5 text-xs text-today">
              {error}
            </p>
          )}
          {wrongLink && wrongLink !== error && (
            <p role="status" className="mt-1.5 text-xs text-today">
              {wrongLink}
            </p>
          )}
          {repeatOf && (
            <p role="status" className="mt-1.5 text-xs text-today">
              Same link as calendar {repeatOf}. Its events will only appear
              once.
            </p>
          )}
          {index === 0 && <FindLinkHelp />}
          {status?.state === 'failing' && (
            <p className="mt-1.5 text-xs text-today">
              <strong>Not loading.</strong> {status.error}.{' '}
              {failureConsequence(status.lastGoodAt)}
            </p>
          )}
          {status && status.state !== 'disabled' && (
            <p className="mt-1.5 text-xs text-graphite">
              {lastReadSummary(status.lastGoodAt, status.eventCount)}
            </p>
          )}
        </div>

        {/* Wraps on phones so the name keeps a usable width. */}
        <div className="flex flex-wrap gap-2 sm:flex-nowrap">
          <div className="relative shrink-0 focus-within:outline-solid focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-ink">
            <div
              className="pointer-events-none h-full min-h-11 w-11 border border-rule"
              style={{ backgroundColor: row.color }}
            />
            <input
              type="color"
              value={row.color}
              onChange={e => onChange(index, 'color', e.target.value)}
              aria-label={`Colour for ${row.name || 'calendar'}`}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </div>
          <div className="min-w-0 flex-1 basis-[calc(100%-3.25rem)] sm:basis-0">
            <label htmlFor={nameFieldId} className="sr-only">
              Calendar name
            </label>
            <input
              id={nameFieldId}
              type="text"
              required
              value={row.name}
              onChange={e => onChange(index, 'name', e.target.value)}
              placeholder="Calendar name"
              className={FIELD_CLASS}
            />
          </div>
          {showEnabled && (
            <label
              htmlFor={enabledFieldId}
              className="flex min-h-11 shrink-0 items-center gap-2 self-stretch border border-rule px-3 font-mono text-[11px] uppercase tracking-wider text-graphite"
            >
              <input
                id={enabledFieldId}
                type="checkbox"
                checked={row.enabled}
                onChange={e => onChange(index, 'enabled', e.target.checked)}
                className="h-4 w-4 accent-ink"
              />
              Enabled
            </label>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={() => onRemove(index)}
        disabled={!canRemove}
        className="mt-0 inline-flex h-11 w-11 shrink-0 items-center justify-center text-graphite transition-colors hover:text-today disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:text-graphite"
        aria-label={`Remove calendar ${index + 1}`}
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  )
}
