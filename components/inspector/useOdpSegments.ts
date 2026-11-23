'use client'

/**
 * "Behind the Page" DXP Inspector: the visitor's real-time segments, asked of Data Platform directly
 * (lib/inspector/odp-segments.ts). Runs when the drawer is open and the tracker has a visitor ID, so
 * it costs nothing for people who never open the inspector. Re-asks each time the drawer opens, and
 * on demand with refresh().
 */
import { useCallback, useEffect, useState } from 'react'
import { fetchOdpSegments, findOdpAccess, type KeyValueCache } from '@/lib/inspector/odp-segments'
import type { OdpSegmentsState } from '@/lib/inspector/types'

export type OdpSegments = OdpSegmentsState & { busy: boolean; refresh: () => void }

function sessionCache(): KeyValueCache | undefined {
  try {
    return { get: (k) => window.sessionStorage.getItem(k), set: (k, v) => window.sessionStorage.setItem(k, v) }
  } catch {
    return undefined // storage blocked: the audience list is simply fetched each time
  }
}

export function useOdpSegments(enabled: boolean, vuid: string | null): OdpSegments {
  const [state, setState] = useState<OdpSegmentsState>({ state: 'idle' })
  const [busy, setBusy] = useState(false)
  const [nonce, setNonce] = useState(0)
  const refresh = useCallback(() => setNonce((n) => n + 1), [])

  useEffect(() => {
    if (!enabled || !vuid) return
    let cancelled = false
    const access = findOdpAccess(performance.getEntriesByType('resource').map((e) => e.name))
    void Promise.resolve().then(async () => {
      if (cancelled) return
      if (!access) {
        setState({ state: 'err', reason: 'no-key', at: Date.now() })
        return
      }
      setBusy(true)
      // Keep showing the last answer while it refreshes; only a first look shows "checking".
      setState((s) => (s.state === 'ok' ? s : { state: 'loading' }))
      const next = await fetchOdpSegments({ access, vuid, fetchFn: (url, init) => fetch(url, init), cache: sessionCache() })
      if (cancelled) return
      setState(next)
      setBusy(false)
    })
    return () => {
      cancelled = true
      setBusy(false)
    }
  }, [enabled, vuid, nonce])

  return { ...state, busy, refresh }
}
