/**
 * "Behind the Page" DXP Inspector: reads the live page (client side, pure).
 *
 * Takes a window-shaped object and returns a BrowserProbe. Pure and defensive so it can be unit
 * tested with fakes: it reads third-party objects (the Web Experimentation snippet, the ODP
 * tracker) whose shape it cannot control, so every access is guarded and it never throws.
 *
 * Shapes were checked against the real thing:
 *   - Web Experimentation: window.optimizely.get('data' | 'state' | 'visitor') on a live site.
 *     NOTE: the active-experiment fields (campaign/experiment names, variation) follow the
 *     documented state API; they have been read defensively, with fallbacks to ids.
 *   - ODP: window.zaius.VUID after zaius-min.js starts, and the recorder in probe-script.ts.
 */
import type { BrowserProbe, OdpIdentifier, OdpProbe, ProbeEvent, ProbeState, WebExperimentInfo, WebProbe, WebRuleCheck, WebSkipped } from './types'

/** How long a product may stay "pending" before we call it a problem. */
export const PENDING_TIMEOUT_MS = 8000
/** The tracker script loaded but never produced a visitor id. */
const NO_VISITOR_AFTER_MS = 3000

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {})
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
const fn = (v: unknown): ((...a: unknown[]) => unknown) | null => (typeof v === 'function' ? (v as (...a: unknown[]) => unknown) : null)
const call = (o: unknown, name: string, ...args: unknown[]): unknown => {
  try {
    return fn(obj(o)[name])?.apply(o, args)
  } catch {
    return undefined
  }
}

interface Recorder {
  odp?: unknown
  fx?: unknown
  scripts?: unknown
}

/** The parts of `window` the reader needs. Tests pass fakes. */
export interface WindowLike {
  optimizely?: unknown
  zaius?: unknown
  __dxi?: unknown
  location?: { host?: string; href?: string }
  performance?: { now?: () => number; getEntriesByType?: (t: string) => { name: string }[] }
}

// ── helpers ─────────────────────────────────────────────────────────────────────────────────

/** "demo+ab12cd@example.com" → "d***@example.com". Anything else → first char + ***. */
export function maskIdentifier(value: unknown): string {
  const v = typeof value === 'string' ? value : value == null ? '' : String(value)
  if (!v) return '***'
  const at = v.indexOf('@')
  if (at > 0) return `${v[0]}***${v.slice(at)}`
  return `${v.slice(0, 1)}***`
}

function listFrom(raw: unknown): Obj[] {
  return Array.isArray(raw) ? raw.map(obj) : []
}

function eventsFrom(raw: unknown): ProbeEvent[] {
  return listFrom(raw)
    .filter((e) => e.m === undefined || e.m === 'event')
    .map((e) => ({
      name: str(e.name) ?? 'event',
      t: typeof e.t === 'number' ? e.t : 0,
      keys: Object.keys(obj(e.data ?? e.tags)).slice(0, 12),
    }))
}

/** Walks an Optimizely page's staticConditions and returns the hosts its URL rules point at. */
export function hostsFromConditions(cond: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(cond)) {
    for (const c of cond) hostsFromConditions(c, out)
  } else if (cond && typeof cond === 'object') {
    const c = cond as Obj
    const value = str(c.value)
    if (c.type === 'url' && value) {
      try {
        out.add(new URL(value).host)
      } catch {
        /* a path or pattern with no host: nothing to compare */
      }
    }
  }
  return out
}

function readCookie(name: string, cookie: string): string | null {
  const m = cookie.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${name}=`))
  if (!m) return null
  try {
    return decodeURIComponent(m.slice(name.length + 1))
  } catch {
    return m.slice(name.length + 1)
  }
}

function scriptState(rec: Recorder, key: 'odp' | 'web'): { state: 'pending' | 'loaded' | 'error' | null; t: number } {
  const s = obj(obj(rec.scripts)[key])
  const state = s.state === 'loaded' || s.state === 'error' || s.state === 'pending' ? s.state : null
  return { state, t: typeof s.t === 'number' ? s.t : 0 }
}

// ── Web Experimentation ─────────────────────────────────────────────────────────────────────

const EMPTY_WEB: WebProbe = {
  state: 'pending', projectId: null, revision: null, experimentCount: 0, pageCount: 0, pagesMatching: 0,
  targetHosts: [], active: [], skipped: [], visitorId: null, sameVisitorId: null,
}

/** Audience ids referenced by an experiment's audienceIds (["and", "123", ["or", ...]]). */
function audienceIdsOf(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string' && v !== 'and' && v !== 'or' && v !== 'not') out.push(v)
  else if (Array.isArray(v)) for (const x of v) audienceIdsOf(x, out)
  else if (v && typeof v === 'object' && typeof (v as { audience_id?: unknown }).audience_id !== 'undefined') out.push(String((v as { audience_id: unknown }).audience_id))
  return out
}

/** Behavior conditions inside an audience's condition tree, parsed. */
function behaviorsOf(v: unknown, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (Array.isArray(v)) for (const x of v) behaviorsOf(x, out)
  else {
    const c = obj(v)
    if (c.type === 'behavior' && typeof c.value === 'string') {
      try { out.push(obj(JSON.parse(c.value))) } catch { /* not JSON: skip */ }
    }
  }
  return out
}

const plainName = (apiName: string, projectId: string | null) => (projectId && apiName.startsWith(`${projectId}_`) ? apiName.slice(projectId.length + 1) : apiName)

/** Why the visitor is out, from the snippet's state entry. */
function whyOut(e: Record<string, unknown>): WebSkipped['why'] {
  if (e.isInExperimentHoldback === true || e.isInCampaignHoldback === true) return 'holdback'
  const r = str(e.reason) ?? ''
  if (/audience/i.test(r)) return 'audience'
  if (/traffic|allocat|bucket/i.test(r)) return 'traffic'
  return 'other'
}

export function readWeb(w: WindowLike, cookie: string, now: number): WebProbe {
  const rec = obj(w.__dxi) as Recorder
  const o = obj(w.optimizely)
  const ready = fn(o.get) !== null

  if (!ready) {
    const s = scriptState(rec, 'web')
    const state: ProbeState = s.state === 'error' || now > PENDING_TIMEOUT_MS ? 'err' : 'pending'
    return { ...EMPTY_WEB, state }
  }

  const data = obj(call(o, 'get', 'data'))
  const state = obj(call(o, 'get', 'state'))
  const pages = Object.values(obj(call(state, 'getPageStates')))
  const hosts = new Set<string>()
  for (const p of pages) hostsFromConditions(obj(p).staticConditions, hosts)

  // Active experiments: campaigns carry the friendliest names, experiments fill any gaps.
  const active = new Map<string, WebExperimentInfo>()
  for (const c of Object.values(obj(call(state, 'getCampaignStates', { isActive: true }))).map(obj)) {
    if (c.isActive === false) continue
    const exp = obj(c.experiment)
    const id = str(exp.id) ?? str(c.id)
    if (!id) continue
    active.set(id, {
      id,
      name: str(c.campaignName) ?? str(exp.experimentName) ?? str(c.name) ?? `Experiment ${id}`,
      variation: str(obj(exp.variation).name) ?? str(obj(c.variation).name),
    })
  }
  for (const e of Object.values(obj(call(state, 'getExperimentStates'))).map(obj)) {
    if (e.isActive === false) continue
    const id = str(e.id)
    if (!id || active.has(id)) continue
    active.set(id, { id, name: str(e.experimentName) ?? str(e.name) ?? `Experiment ${id}`, variation: str(obj(e.variation).name) })
  }

  // Experiments the snippet evaluated here but left this visitor out of. Only entries with a
  // reason count: an inactive experiment with no reason was never evaluated on this page.
  const projectId = str(data.projectId)
  const pageNames = new Set(Object.values(obj(data.pages)).map((p) => str(obj(p).apiName)).filter(Boolean) as string[])
  for (const p of pages) { const n = str(obj(p).apiName); if (n) pageNames.add(n) }
  const eventNames = new Set(Object.values(obj(data.events)).map((e) => str(obj(e).apiName)).filter(Boolean) as string[])
  const audiences = obj(data.audiences)
  // The snippet keeps an audience verdict for every experiment, so only keep the ones whose
  // pages are active on this page.
  const activePages = new Set(Object.entries(obj(call(state, 'getPageStates'))).filter(([, p]) => obj(p).isActive === true).map(([k, p]) => str(obj(p).id) ?? k))
  const pagesOf = (expId: string): string[] => {
    const def = obj(obj(data.experiments)[expId])
    const ids: string[] = []
    for (const v of Array.isArray(def.variations) ? def.variations : []) {
      for (const a of Array.isArray(obj(v).actions) ? (obj(v).actions as unknown[]) : []) { const pid = str(obj(a).pageId); if (pid) ids.push(pid) }
    }
    for (const c of Object.values(obj(data.campaigns)).map(obj)) {
      const exps = Array.isArray(c.experiments) ? c.experiments.map((x) => str(obj(x).id) ?? str(x)) : []
      if (exps.includes(expId) && Array.isArray(c.pageIds)) for (const pid of c.pageIds) { const s2 = str(pid); if (s2) ids.push(s2) }
    }
    return ids
  }
  const onThisPage = (expId: string) => pagesOf(expId).some((pid) => activePages.has(pid))
  const out = new Map<string, Record<string, unknown>>()
  for (const e of Object.values(obj(call(state, 'getExperimentStates'))).map(obj)) {
    const id = str(e.id)
    if (id && e.isActive === false && str(e.reason) && !active.has(id) && onThisPage(id)) out.set(id, e)
  }
  for (const c of Object.values(obj(call(state, 'getCampaignStates'))).map(obj)) {
    const all = Array.isArray(c.allExperiments) ? c.allExperiments.map(obj) : []
    const id = all.length === 1 ? str(all[0].id) : null
    if (id && c.isActive === false && str(c.reason) && !active.has(id) && !out.has(id) && onThisPage(id)) out.set(id, c)
  }
  // What this browser has recorded, from the snippet's own behavior store (the same data it uses
  // to evaluate behavioral audiences). Null when that API is not there.
  const behavior = obj(call(o, 'get', 'behavior'))
  const recorded = (target: string, days: number | null): number | null => {
    const res = call(behavior, 'query', { version: '0.2', filter: [{ field: ['name'], value: target }] })
    if (!Array.isArray(res)) return null
    const since = days ? Date.now() - days * 86_400_000 : 0
    return res.filter((ev) => { const t = obj(ev).time; return typeof t !== 'number' || t >= since }).length
  }
  const skipped: WebSkipped[] = []
  for (const [id, e] of out) {
    const def = obj(obj(data.experiments)[id])
    const rules: string[] = []
    const untracked: string[] = []
    const checks: WebRuleCheck[] = []
    for (const aid of audienceIdsOf(def.audienceIds)) {
      for (const b of behaviorsOf(obj(audiences[aid]).conditions)) {
        const action = obj(b.action)
        const target = str(action.value)
        if (!target) continue
        const isPage = action.type === 'pageview'
        const name = plainName(target, projectId)
        const t = obj(b.time)
        const dayCount = t.type === 'last_days' && typeof t.days === 'number' ? t.days : null
        const days = dayCount ? ` in the last ${dayCount} days` : ''
        rules.push(`${isPage ? 'viewed' : 'triggered'} ${name}${days}`)
        const known = isPage ? pageNames.has(target) : eventNames.has(target) || pageNames.has(target)
        if (!known && !untracked.includes(name)) untracked.push(name)
        const c = obj(b.count)
        if (!checks.some((x) => x.name === name)) {
          checks.push({ name, kind: isPage ? 'page' : 'event', tracked: known, seen: recorded(target, dayCount), needs: c.comparator === 'gte' && typeof c.value === 'number' ? c.value : 1, days: dayCount })
        }
      }
    }
    skipped.push({
      id,
      name: str(e.experimentName) ?? str(e.campaignName) ?? str(def.name) ?? `Experiment ${id}`,
      why: whyOut(e),
      reason: str(e.reason),
      rules: rules.slice(0, 6),
      untracked: untracked.slice(0, 6),
      checks: checks.slice(0, 6),
      appUrl: projectId ? `https://app.optimizely.com/v2/projects/${projectId}/experiments/${id}/summary` : null,
    })
  }

  const visitor = obj(call(o, 'get', 'visitor'))
  const visitorId = str(visitor.visitorId)
  const own = readCookie('optimizely_user_id', cookie)

  return {
    state: 'on',
    projectId: str(data.projectId),
    revision: str(data.revision),
    experimentCount: Object.keys(obj(data.experiments)).length,
    pageCount: Object.keys(obj(data.pages)).length || pages.length,
    pagesMatching: pages.filter((p) => obj(p).isActive === true).length,
    targetHosts: [...hosts].slice(0, 6),
    active: [...active.values()],
    skipped,
    visitorId,
    sameVisitorId: visitorId && own ? visitorId === own : null,
  }
}

// ── Data Platform ───────────────────────────────────────────────────────────────────────────

const EMPTY_ODP: OdpProbe = { state: 'pending', vuid: null, identifiers: [], events: [], requests: 0, problem: null }

export function readOdp(w: WindowLike, now: number): OdpProbe {
  const rec = obj(w.__dxi) as Recorder
  const z = obj(w.zaius)
  const vuid = str(z.VUID)
  const script = scriptState(rec, 'odp')

  const calls = listFrom(rec.odp)
  const events = eventsFrom(calls)
  const identifiers: OdpIdentifier[] = []
  for (const c of calls) {
    if (c.m !== 'customer') continue
    for (const [key, value] of Object.entries(obj(c.ids))) {
      const masked = maskIdentifier(value)
      if (!identifiers.some((i) => i.key === key && i.value === masked)) identifiers.push({ key, value: masked })
    }
  }

  let requests = 0
  try {
    requests = (w.performance?.getEntriesByType?.('resource') ?? []).filter((e) => /api\.zaius\.com/.test(e.name)).length
  } catch {
    /* resource timing unavailable */
  }

  let state: ProbeState = 'pending'
  let problem: OdpProbe['problem'] = null
  if (script.state === 'error') { state = 'err'; problem = 'blocked' }
  else if (vuid) state = 'on'
  else if (script.state === 'loaded' && now - script.t > NO_VISITOR_AFTER_MS) { state = 'err'; problem = 'no-visitor' }
  else if (now > PENDING_TIMEOUT_MS) { state = 'err'; problem = 'timeout' }

  return { ...EMPTY_ODP, state, vuid, identifiers: identifiers.slice(0, 6), events: events.slice(-30), requests, problem }
}

// ── Everything ──────────────────────────────────────────────────────────────────────────────

/** Never throws: any failure yields the "pending" shape. */
export function readBrowserProbe(w: WindowLike, cookie = ''): BrowserProbe {
  let now = 0
  try {
    now = w.performance?.now?.() ?? 0
  } catch {
    /* keep 0 */
  }
  const rec = obj(w.__dxi) as Recorder
  try {
    return { web: readWeb(w, cookie, now), odp: readOdp(w, now), fxEvents: eventsFrom(rec.fx).slice(-30) }
  } catch {
    return { web: EMPTY_WEB, odp: EMPTY_ODP, fxEvents: [] }
  }
}

export const PENDING_PROBE: BrowserProbe = { web: EMPTY_WEB, odp: EMPTY_ODP, fxEvents: [] }
