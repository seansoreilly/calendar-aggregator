import 'server-only'
import { CalendarSource, SourceStatus } from '../types/calendar'
import { countVevents, fetchCalendarBody } from './calendar-fetch'
import {
  SOURCE_FETCH_CONCURRENCY,
  mapSettledWithConcurrency,
} from './concurrency'
import { loadSourceSnapshot, saveSourceSnapshot } from './source-snapshot'

async function checkSource(source: CalendarSource): Promise<SourceStatus> {
  if (!source.enabled) return { state: 'disabled' }

  const result = await fetchCalendarBody(source.url)
  if (result.ok) {
    const readAt = new Date().toISOString()
    await saveSourceSnapshot(source.url, result.body)
    return {
      state: 'ok',
      lastGoodAt: readAt,
      eventCount: countVevents(result.body),
    }
  }

  const snapshot = await loadSourceSnapshot(source.url)
  return {
    state: 'failing',
    error: result.error,
    lastGoodAt: snapshot?.savedAt ?? null,
    eventCount: snapshot ? countVevents(snapshot.body) : null,
  }
}

/** Load every source now and report the outcome, in the order given. */
export async function checkSources(
  sources: CalendarSource[]
): Promise<SourceStatus[]> {
  const results = await mapSettledWithConcurrency(
    sources,
    SOURCE_FETCH_CONCURRENCY,
    checkSource
  )
  return results.map(result =>
    result.status === 'fulfilled'
      ? result.value
      : {
          state: 'failing',
          error: 'Unable to check',
          lastGoodAt: null,
          eventCount: null,
        }
  )
}
