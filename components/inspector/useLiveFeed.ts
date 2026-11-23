'use client'

/**
 * "Behind the Page" DXP Inspector: the Live feed poller (client, PR 3).
 *
 * One shared poller asks /api/inspector/live for webhooks newer than the last one it has, every
 * 4 s while the tab is visible (paused while hidden). Times are moved onto the browser's clock so
 * they line up with the browser events in the same timeline. A 404 means the inspector is off for
 * this session, so it stops.
 */
import { useSyncExternalStore } from 'react'
import type { LiveFeed, WebhookEvent } from '@/lib/inspector/types'

export interface LiveState {
  loaded: boolean
  /** Newest first, on the browser's clock. */
  events: WebhookEvent[]
  store: LiveFeed['store'] | null
  /** The last poll failed (network or server). Cleared by the next good poll. */
  failing: boolean
}

const EMPTY: LiveState = { loaded: false, events: [], store: null, failing: false }
const INTERVAL_MS = 4000
const MAX = 40

const listeners = new Set<() => void>()
let state: LiveState = EMPTY
let timer: ReturnType<typeof setTimeout> | null = null
let stopped = false
let inFlight = false
/** Server time minus browser time, from the last good poll. */
let skew = 0

const set = (next: LiveState) => {
  state = next
  listeners.forEach((l) => l())
}

async function poll() {
  if (inFlight || stopped || document.hidden) return
  inFlight = true
  try {
    const newest = state.events[0]
    // Ask in server time: undo the clock shift we applied when storing.
    const since = newest ? newest.at + skew : 0
    const res = await fetch(`/api/inspector/live?since=${since}`, { cache: 'no-store', credentials: 'same-origin' })
    if (res.status === 404) {
      stopped = true
      set({ ...state, loaded: true })
      return
    }
    if (!res.ok) throw new Error(String(res.status))
    const feed = (await res.json()) as LiveFeed
    skew = feed.now - Date.now()
    const fresh = feed.events.map((e) => ({ ...e, at: e.at - skew }))
    const seen = new Set(state.events.map((e) => e.id))
    const added = fresh.filter((e) => !seen.has(e.id))
    if (added.length || !state.loaded || state.failing || state.store !== feed.store) {
      set({ loaded: true, failing: false, store: feed.store, events: [...added, ...state.events].sort((a, b) => b.at - a.at).slice(0, MAX) })
    }
  } catch {
    if (!state.failing) set({ ...state, loaded: true, failing: true })
  } finally {
    inFlight = false
  }
}

function loop() {
  void poll()
  timer = setTimeout(loop, INTERVAL_MS)
}

const onVisible = () => {
  if (!document.hidden) void poll()
}

function subscribe(cb: () => void) {
  listeners.add(cb)
  if (listeners.size === 1) {
    loop()
    document.addEventListener('visibilitychange', onVisible)
  }
  return () => {
    listeners.delete(cb)
    if (listeners.size === 0) {
      if (timer) clearTimeout(timer)
      timer = null
      document.removeEventListener('visibilitychange', onVisible)
    }
  }
}

export function useLiveFeed(): LiveState {
  return useSyncExternalStore(subscribe, () => state, () => EMPTY)
}
