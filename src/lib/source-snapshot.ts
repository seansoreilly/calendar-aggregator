/**
 * Last good copy of each source calendar, so a source that is briefly down
 * does not make its events vanish from every subscriber's feed.
 *
 * Copies live in Vercel's Runtime Cache, never the database: they expire after
 * SNAPSHOT_TTL_SECONDS and may be evicted earlier, so this is best effort. The
 * content is encrypted with a key derived from the source URL, and the entry
 * is filed under a different hash of it, so the cache alone reveals neither.
 *
 * Nothing here throws: a cache problem must never break a feed.
 */

import 'server-only'
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto'
import { promisify } from 'node:util'
import { gunzip, gzip } from 'node:zlib'
import { getCache } from '@vercel/functions'
import { after } from 'next/server'
import { DEFAULT_MAX_SOURCE_BYTES } from './calendar-fetch'

const gzipAsync = promisify(gzip)
const gunzipAsync = promisify(gunzip)

export const SNAPSHOT_TTL_SECONDS = 7 * 24 * 60 * 60

/** Runtime Cache rejects items over 2 MB; leave room for the JSON envelope. */
export const MAX_SNAPSHOT_CHARS = 1_900_000

const CACHE_TIMEOUT_MS = 1_000
const KEY_PREFIX = 'source-snapshot:v1:'
const CIPHER = 'aes-256-gcm'

interface StoredSnapshot {
  savedAt: string
  iv: string
  tag: string
  data: string
}

export interface SourceSnapshot {
  body: string
  /** ISO time the source last loaded successfully. */
  savedAt: string
}

function cacheKey(url: string): string {
  return KEY_PREFIX + createHash('sha256').update(`id\n${url}`).digest('hex')
}

function encryptionKey(url: string): Buffer {
  return createHash('sha256').update(`key\n${url}`).digest()
}

function isStoredSnapshot(value: unknown): value is StoredSnapshot {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<Record<keyof StoredSnapshot, unknown>>
  return (
    typeof candidate.savedAt === 'string' &&
    typeof candidate.iv === 'string' &&
    typeof candidate.tag === 'string' &&
    typeof candidate.data === 'string'
  )
}

/** Reject after CACHE_TIMEOUT_MS so a slow cache cannot hold up a feed. */
async function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('cache timed out')),
          CACHE_TIMEOUT_MS
        )
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

function warn(action: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error)
  console.warn(`[source-snapshot] ${action} failed:`, message)
}

/** Store a source's body as its last good copy. Oversized bodies are skipped. */
export async function saveSourceSnapshot(
  url: string,
  body: string
): Promise<void> {
  try {
    const iv = randomBytes(12)
    const cipher = createCipheriv(CIPHER, encryptionKey(url), iv)
    const compressed = await gzipAsync(body)
    const data = Buffer.concat([
      cipher.update(compressed),
      cipher.final(),
    ]).toString('base64')
    if (data.length > MAX_SNAPSHOT_CHARS) return

    const stored: StoredSnapshot = {
      savedAt: new Date().toISOString(),
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data,
    }
    await withTimeout(
      getCache().set(cacheKey(url), stored, { ttl: SNAPSHOT_TTL_SECONDS })
    )
  } catch (error) {
    warn('save', error)
  }
}

/** Save after the response is sent, so subscribers never wait for it. */
export function saveSourceSnapshotLater(url: string, body: string): void {
  try {
    after(() => saveSourceSnapshot(url, body))
  } catch {
    // Outside a request scope (scripts, unit tests).
    void saveSourceSnapshot(url, body)
  }
}

/** The last good copy of a source, or null when there is none to use. */
export async function loadSourceSnapshot(
  url: string
): Promise<SourceSnapshot | null> {
  try {
    const stored: unknown = await withTimeout(getCache().get(cacheKey(url)))
    if (!isStoredSnapshot(stored)) return null

    // Checked here as well: TTL changes do not apply to entries already saved.
    const ageMs = Date.now() - Date.parse(stored.savedAt)
    if (!(ageMs <= SNAPSHOT_TTL_SECONDS * 1000)) return null

    const decipher = createDecipheriv(
      CIPHER,
      encryptionKey(url),
      Buffer.from(stored.iv, 'base64')
    )
    decipher.setAuthTag(Buffer.from(stored.tag, 'base64'))
    const compressed = Buffer.concat([
      decipher.update(Buffer.from(stored.data, 'base64')),
      decipher.final(),
    ])
    const body = await gunzipAsync(compressed, {
      maxOutputLength: DEFAULT_MAX_SOURCE_BYTES,
    })
    return { body: body.toString('utf8'), savedAt: stored.savedAt }
  } catch (error) {
    warn('load', error)
    return null
  }
}
