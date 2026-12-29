// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { CalendarSourceRow } from '../../components/calendar-source-row'
import { SourceStatus } from '../../types/calendar'

const textFor = (status: SourceStatus): string =>
  render(
    <CalendarSourceRow
      row={{ id: 'r', url: '', name: 'A', color: '#000000', enabled: true }}
      index={0}
      onChange={() => {}}
      onRemove={() => {}}
      canRemove={false}
      status={status}
    />
  ).container.textContent ?? ''

afterEach(cleanup)

describe('source status on the manage page', () => {
  const lastGoodAt = '2027-01-05T00:00:00.000Z'

  it.each<[SourceStatus, RegExp]>([
    [
      { state: 'ok', lastGoodAt, eventCount: 12 },
      /read: .*2027.*, 12 events\./,
    ],
    [
      { state: 'failing', error: 'x', lastGoodAt, eventCount: 1 },
      /read: .*2027.*, 1 event\./,
    ],
    [
      { state: 'failing', error: 'x', lastGoodAt: null, eventCount: null },
      /read: no copy held\./,
    ],
  ])('shows the last successful read for %o', (status, expected) => {
    expect(textFor(status)).toMatch(expected)
  })
})
