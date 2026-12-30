'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { storedCollectionIds } from '../lib/collection-form'

/** Each name is one read, and reads are rate limited. */
const MAX_NAME_LOOKUPS = 10

interface DeviceCollection {
  id: string
  name?: string
}

export function DeviceCollections(): React.JSX.Element | null {
  const [collections, setCollections] = useState<DeviceCollection[]>([])

  useEffect(() => {
    let cancelled = false
    const ids = storedCollectionIds()
    // Read after mount: the server has no localStorage to render from.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCollections(ids.map(id => ({ id })))

    ids.slice(0, MAX_NAME_LOOKUPS).forEach(async id => {
      try {
        // No token sent: the name is public and the token stays here.
        const response = await fetch(
          `/api/collections/${encodeURIComponent(id)}`
        )
        if (response.status === 404) {
          // Hide it but keep the token: it cannot be recovered, and a server
          // without its database also answers 404.
          if (!cancelled) {
            setCollections(list => list.filter(item => item.id !== id))
          }
          return
        }
        if (!response.ok) return
        const { name }: { name?: string } = await response.json()
        if (name && !cancelled) {
          setCollections(list =>
            list.map(item => (item.id === id ? { id, name } : item))
          )
        }
      } catch {
        // Offline: the id still links to the manage page.
      }
    })

    return () => {
      cancelled = true
    }
  }, [])

  if (collections.length === 0) return null

  return (
    <div className="mb-6 border border-rule bg-sheet px-4 py-3">
      <h2 className="font-display text-sm font-bold uppercase tracking-[0.14em] text-ink">
        Your calendars on this device
      </h2>
      <ul className="mt-1 divide-y divide-rule">
        {collections.map(({ id, name }) => (
          <li key={id}>
            <Link
              href={`/manage/${encodeURIComponent(id)}`}
              className="flex min-h-11 items-center break-all text-sm font-semibold text-ink underline underline-offset-2 hover:text-today"
            >
              {name ?? id}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
