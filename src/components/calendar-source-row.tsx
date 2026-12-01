import { useId } from 'react'
import { Trash2 } from 'lucide-react'
import {
  CalendarRow,
  FIELD_CLASS,
  activeProcessingLabels,
} from '../lib/collection-form'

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
  /** Show the collapsed per-source processing options (manage page). */
  showProcessing?: boolean
}

const CHECKBOX_LABEL_CLASS = 'flex items-start gap-2 text-sm text-ink'
const HINT_CLASS = 'block text-xs text-graphite'

export function CalendarSourceRow({
  row,
  index,
  onChange,
  onRemove,
  canRemove,
  error,
  showEnabled = false,
  showProcessing = false,
}: CalendarSourceRowProps) {
  // Field ids come from useId rather than row.id: row ids are time-based and
  // differ between server and client render, which would break hydration.
  const fieldId = useId()
  const nameFieldId = `${fieldId}-name`
  const urlFieldId = `${fieldId}-url`
  const enabledFieldId = `${fieldId}-enabled`
  const includeFieldId = `${fieldId}-include`
  const excludeFieldId = `${fieldId}-exclude`
  const busyFieldId = `${fieldId}-busy`
  const tagTitleFieldId = `${fieldId}-tag-title`
  const tagCategoryFieldId = `${fieldId}-tag-category`
  const activeLabels = activeProcessingLabels(row)

  return (
    <div className="flex items-start gap-3 py-4">
      <span
        className="mt-3.5 w-5 shrink-0 font-mono text-[11px] text-graphite"
        aria-hidden="true"
      >
        {String(index + 1).padStart(2, '0')}
      </span>

      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex gap-2">
          <div className="relative shrink-0 focus-within:outline-solid focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-ink">
            <div
              className="pointer-events-none h-full w-10 border border-rule"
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
          <div className="min-w-0 flex-1">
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
              className="flex shrink-0 items-center gap-2 self-stretch border border-rule px-3 font-mono text-[11px] uppercase tracking-wider text-graphite"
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

        <div>
          <label htmlFor={urlFieldId} className="sr-only">
            Calendar URL
          </label>
          <input
            id={urlFieldId}
            type="url"
            required
            value={row.url}
            onChange={e => onChange(index, 'url', e.target.value)}
            placeholder="https://calendar.google.com/.../basic.ics"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${urlFieldId}-error` : undefined}
            className={`${FIELD_CLASS} font-mono text-xs ${error ? 'border-today' : ''}`}
          />
          {error && (
            <p id={`${urlFieldId}-error`} className="mt-1.5 text-xs text-today">
              {error}
            </p>
          )}
        </div>

        {showProcessing && (
          <details className="border border-rule bg-paper">
            <summary className="cursor-pointer px-3 py-2 font-mono text-[11px] uppercase tracking-wider text-graphite">
              Processing
              <span className="ml-2 normal-case tracking-normal text-ink">
                {activeLabels.length > 0
                  ? activeLabels.join(' · ')
                  : 'off (events passed through unchanged)'}
              </span>
            </summary>
            <div className="space-y-3 border-t border-rule px-3 py-3">
              <label className={CHECKBOX_LABEL_CLASS}>
                <input
                  type="checkbox"
                  id={busyFieldId}
                  checked={row.busyOnly}
                  onChange={e => onChange(index, 'busyOnly', e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-ink"
                />
                <span>
                  Busy only
                  <span className={HINT_CLASS}>
                    Show times as &ldquo;Busy&rdquo; and hide titles, locations,
                    descriptions, attendees and reminders in this feed. Anyone
                    with the feed link can still look up this calendar&rsquo;s
                    own URL, so this is not a way to keep it private from them.
                  </span>
                </span>
              </label>
              <label className={CHECKBOX_LABEL_CLASS}>
                <input
                  type="checkbox"
                  id={tagTitleFieldId}
                  checked={row.tagTitle}
                  onChange={e => onChange(index, 'tagTitle', e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-ink"
                />
                <span>
                  Tag titles
                  <span className={HINT_CLASS}>
                    Prefix each event title with [{row.name || 'calendar name'}
                    ].
                  </span>
                </span>
              </label>
              <label className={CHECKBOX_LABEL_CLASS}>
                <input
                  type="checkbox"
                  id={tagCategoryFieldId}
                  checked={row.tagCategory}
                  onChange={e =>
                    onChange(index, 'tagCategory', e.target.checked)
                  }
                  className="mt-0.5 h-4 w-4 accent-ink"
                />
                <span>
                  Add category
                  <span className={HINT_CLASS}>
                    Add the calendar name as an event category.
                  </span>
                </span>
              </label>
              <div>
                <label
                  htmlFor={includeFieldId}
                  className="font-mono text-[11px] uppercase tracking-wider text-graphite"
                >
                  Only include events containing
                </label>
                <input
                  id={includeFieldId}
                  type="text"
                  value={row.includeKeywords}
                  onChange={e =>
                    onChange(index, 'includeKeywords', e.target.value)
                  }
                  placeholder="e.g. council, ward"
                  className={`${FIELD_CLASS} mt-1`}
                />
              </div>
              <div>
                <label
                  htmlFor={excludeFieldId}
                  className="font-mono text-[11px] uppercase tracking-wider text-graphite"
                >
                  Exclude events containing
                </label>
                <input
                  id={excludeFieldId}
                  type="text"
                  value={row.excludeKeywords}
                  onChange={e =>
                    onChange(index, 'excludeKeywords', e.target.value)
                  }
                  placeholder="e.g. lunch, focus time"
                  className={`${FIELD_CLASS} mt-1`}
                />
                <p className={`${HINT_CLASS} mt-1`}>
                  Comma-separated. Matches titles, locations and descriptions,
                  ignoring case.
                </p>
              </div>
              <p className={HINT_CLASS}>
                Subscribed calendar apps pick up changes on their next refresh;
                the feed may be cached for up to 5 minutes.
              </p>
            </div>
          </details>
        )}
      </div>

      <button
        type="button"
        onClick={() => onRemove(index)}
        disabled={!canRemove}
        className="mt-1 shrink-0 p-2 text-graphite transition-colors hover:text-today disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:text-graphite"
        aria-label={`Remove calendar ${index + 1}`}
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  )
}
