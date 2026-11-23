'use client'

/**
 * "Behind the Page" DXP Inspector: live view of what the browser is doing.
 *
 * One shared poller reads the page (lib/inspector/probe-read.ts) while the inspector is mounted:
 * every 0.6 s for the first 18 s (when scripts are still loading), then every 2 s. React is only
 * told when something actually changed, so an idle page costs one tiny comparison per tick.
 */
import { useSyncExternalStore } from 'react'
import { PENDING_PROBE, readBrowserProbe, type WindowLike } from '@/lib/inspector/probe-read'
import type { BrowserProbe } from '@/lib/inspector/types'

const listeners = new Set<() => void>()
let current: BrowserProbe = PENDING_PROBE
let signature = JSON.stringify(PENDING_PROBE)
let timer: ReturnType<typeof setTimeout> | null = null
let ticks = 0

function tick() {
  const next = readBrowserProbe(window as unknown as WindowLike, document.cookie)
  const sig = JSON.stringify(next)
  if (sig === signature) return
  signature = sig
  current = next
  listeners.forEach((l) => l())
}

function loop() {
  tick()
  ticks += 1
  timer = setTimeout(loop, ticks < 30 ? 600 : 2000)
}

function subscribe(cb: () => void) {
  listeners.add(cb)
  if (listeners.size === 1) {
    ticks = 0
    loop()
  }
  return () => {
    listeners.delete(cb)
    if (listeners.size === 0 && timer) {
      clearTimeout(timer)
      timer = null
    }
  }
}

export function useBrowserProbe(): BrowserProbe {
  return useSyncExternalStore(subscribe, () => current, () => PENDING_PROBE)
}
