import { createHmac } from 'node:crypto'
import { after } from 'next/server'

const GA_MEASUREMENT_ID = 'G-ESZWBFZV7F'
const ANALYTICS_TIMEOUT_MS = 2000
/** GA client ID for events that do not belong to one known calendar. */
const ANONYMOUS_CLIENT_ID = 'server'

interface EventParams {
  [key: string]: string | number
}

/**
 * Server-side events are only sent from Vercel production deployments, so
 * previews, `next dev` and local `next start` don't pollute GA reports.
 */
export function shouldSendServerEvents(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.VERCEL_ENV === 'production'
}

/**
 * The secret as GA expects it. The value stored in Vercel ends with a line
 * break, which URL-encoding turns into a wrong secret, and GA answers 204 to
 * a wrong secret too, so every event was lost without an error.
 */
export function normalizeApiSecret(raw: string | undefined): string {
  return (raw ?? '').replace(/(?:\s|\\r|\\n)+$/, '').trimStart()
}

/**
 * Stable pseudonym for a calendar, used as the GA client ID so that "users"
 * on feed events means distinct active calendars. Keyed, because a guid is
 * the feed's only access key and custom ids are guessable: neither the guid
 * nor a plain hash of it may reach GA.
 */
function calendarClientId(guid: string, key: string): string {
  const digest = createHmac('sha256', key).update(guid.toLowerCase()).digest()
  return `${digest.readUInt32BE(0)}.${digest.readUInt32BE(4)}`
}

/**
 * Send an event to GA4 via Measurement Protocol (server-side).
 * Uses `after` from next/server to defer the fetch until after the response
 * is sent, preventing Vercel Fluid Compute from freezing the function early.
 * Falls back to fire-and-forget if called outside a request scope.
 * Pass `calendarGuid` only for a calendar that exists; it is pseudonymised.
 * Requires VERCEL_ENV=production and the GA_API_SECRET env var; silently
 * skips otherwise.
 */
export function trackEvent(
  name: string,
  params: EventParams,
  calendarGuid?: string
): void {
  if (!shouldSendServerEvents()) return
  const apiSecret = normalizeApiSecret(process.env.GA_API_SECRET)
  if (!apiSecret) return

  const body = JSON.stringify({
    client_id: calendarGuid
      ? calendarClientId(calendarGuid, apiSecret)
      : ANONYMOUS_CLIENT_ID,
    non_personalized_ads: true,
    events: [{ name, params }],
  })

  const measurementId = encodeURIComponent(GA_MEASUREMENT_ID)
  const secret = encodeURIComponent(apiSecret)
  const url = `https://www.google-analytics.com/mp/collect?measurement_id=${measurementId}&api_secret=${secret}`

  // Returning the promise lets `after` keep the function alive until the
  // send settles; the timeout bounds that, and a dropped event is only a
  // warning because analytics is best-effort.
  const sendEvent = (): Promise<void> =>
    fetch(url, {
      method: 'POST',
      body,
      signal: AbortSignal.timeout(ANALYTICS_TIMEOUT_MS),
    }).then(
      () => undefined,
      (err: unknown) => {
        const message = err instanceof Error ? err.message : String(err)
        console.warn('[Analytics] event dropped:', message)
      }
    )

  try {
    after(sendEvent)
  } catch {
    void sendEvent()
  }
}
