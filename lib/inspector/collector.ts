/**
 * "Behind the Page" DXP Inspector: request-scoped collector (server only).
 *
 * One Collector exists per request, because React's cache() memoises per render pass. Everything
 * that happens while a page is built (every Graph call, which CMS page was served) is noted here
 * and turned into a plain snapshot for the drawer at the end of the render.
 *
 * Recording is always on and deliberately cheap: it only keeps references and timestamps.
 * Nothing is serialised, cloned or redacted unless the gate (inspectorEnabled) is open and
 * snapshot() runs, so normal traffic pays effectively nothing.
 */
import * as React from 'react'
import { blocksFromNodes, pageInfoFrom, parseOperationName, redactVariables } from './summary'
import type { BlockMarker, FxRecord, GraphCall, InspectorSnapshot, PageInfo } from './types'

const MAX_CALLS = 60
/** Longest we hold the drawer back waiting for the page to finish building. */
const MAX_SETTLE_MS = 5000
/** No new activity for this long (and nothing in flight) counts as settled. */
const QUIET_MS = 120
/** Pages that never report themselves (no CMS page) are shown after this long. */
const NO_PAGE_GRACE_MS = 1500

interface RawCall {
  id: number
  query: string
  variables: unknown
  cacheRequested: boolean
  startMs: number
  endMs: number | null
  ok: boolean
  error?: string
  response?: unknown
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

class Collector {
  readonly startedAt = Date.now()
  private readonly t0 = now()
  private calls: RawCall[] = []
  private seq = 0
  private dropped = 0
  private inflight = 0
  private lastActivity = now()
  private page: PageInfo | null = null
  private blocks: BlockMarker[] = []
  private pageRecorded = false
  private fx: FxRecord[] = []

  /** Called by the instrumented Graph client. Returns a function to call when the request ends. */
  beginGraph(query: string, variables: unknown, cacheRequested: boolean): (r: { ok: boolean; response?: unknown; error?: string }) => void {
    this.inflight++
    this.lastActivity = now()
    const rec: RawCall = { id: ++this.seq, query, variables, cacheRequested, startMs: now() - this.t0, endMs: null, ok: true }
    if (this.calls.length < MAX_CALLS) this.calls.push(rec)
    else this.dropped++
    return ({ ok, response, error }) => {
      rec.endMs = now() - this.t0
      rec.ok = ok
      rec.error = error
      rec.response = response
      this.inflight = Math.max(0, this.inflight - 1)
      this.lastActivity = now()
    }
  }

  recordPage(exp: unknown, variation: string | null): void {
    this.page = pageInfoFrom(exp, variation)
    this.blocks = blocksFromNodes((exp as { composition?: { nodes?: unknown } } | null)?.composition?.nodes)
    this.pageRecorded = true
    this.lastActivity = now()
  }

  recordFx(rec: FxRecord): void {
    this.fx.push(rec)
    this.lastActivity = now()
  }

  /** Starts a stopwatch on this request's clock. Call the returned function when the work is done. */
  stopwatch(): () => { startMs: number; durationMs: number } {
    const start = now() - this.t0
    this.lastActivity = now()
    return () => ({ startMs: Math.round(start), durationMs: Math.max(1, Math.round(now() - this.t0 - start)) })
  }

  /** Resolves once the page has (as far as we can tell) finished building. Always resolves. */
  async settle(): Promise<void> {
    const began = now()
    for (;;) {
      const t = now()
      const quiet = t - this.lastActivity >= QUIET_MS
      const pageReady = this.pageRecorded || t - this.t0 > NO_PAGE_GRACE_MS
      if (this.inflight === 0 && quiet && pageReady) return
      if (t - began > MAX_SETTLE_MS) return
      await new Promise((r) => setTimeout(r, 30))
    }
  }

  snapshot(ctx: { path: string; host: string; locale: string }): InspectorSnapshot {
    const graph: GraphCall[] = this.calls.map((c) => {
      const end = c.endMs ?? now() - this.t0
      return {
        id: c.id,
        name: parseOperationName(c.query),
        startMs: Math.round(c.startMs),
        durationMs: Math.max(1, Math.round(end - c.startMs)),
        bytes: approxBytes(c.response),
        cacheRequested: c.cacheRequested,
        ok: c.ok,
        error: c.error,
        query: c.query.length > 64000 ? c.query.slice(0, 64000) + '\n…' : c.query.trim(),
        variables: redactVariables(c.variables),
      }
    })
    return {
      ...ctx,
      startedAt: this.startedAt,
      settledMs: Math.round(now() - this.t0),
      page: this.page,
      fx: this.fx,
      graph,
      blocks: this.blocks,
      truncated: this.dropped > 0,
    }
  }
}

function approxBytes(response: unknown): number {
  if (response == null) return 0
  try {
    return JSON.stringify(response).length
  } catch {
    return 0
  }
}

// `cache` only exists in React's server build. Fall back to a throwaway collector anywhere else
// (scripts, tests): nothing is shared, nothing breaks.
const memo: <T>(fn: () => T) => () => T =
  (React as unknown as { cache?: <T>(fn: () => T) => () => T }).cache ?? ((fn) => fn)

export const getCollector = memo(() => new Collector())

/** Exported for unit tests; app code uses getCollector(). */
export { Collector }

/** Note which CMS page this request served. Cheap and safe to call unconditionally. */
export function recordPage(exp: unknown, opts: { variation?: string | null } = {}): void {
  try {
    getCollector().recordPage(exp, opts.variation ?? null)
  } catch {
    /* the inspector must never break a page */
  }
}
