/**
 * Pure helpers for the DXP Inspector: no React, no Next imports, so they can be unit-tested
 * with `yarn test` (tsx --test).
 */
import type {
  BlockInside, BlockMarker, BrowserProbe, OdpSegmentsState, Connections, FxRecord, GraphCall, InspectorSnapshot, OdpProbe, PageInfo, ProbeEvent, ProductKey, WebProbe, WebSkipped,
} from './types'

/** "query GetThemeManagers($locale: [Locales]) {…" → "GetThemeManagers". */
export function parseOperationName(query: string): string {
  const m = /^\s*(?:query|mutation|subscription)\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(query)
  return m ? m[1] : 'Query'
}

const MAX_VALUE_LEN = 200

/** Trim long strings and drop anything that looks like a credential before it is shown. */
export function redactVariables(vars: unknown): Record<string, unknown> | null {
  if (!vars || typeof vars !== 'object') return null
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(vars as Record<string, unknown>)) {
    if (/token|secret|password|authorization|apikey|api_key/i.test(k)) { out[k] = '[redacted]'; continue }
    out[k] = clip(v)
  }
  return out
}

function clip(v: unknown, depth = 0): unknown {
  if (typeof v === 'string') return v.length > MAX_VALUE_LEN ? v.slice(0, MAX_VALUE_LEN) + '…' : v
  if (Array.isArray(v)) return depth > 3 ? '[…]' : v.slice(0, 20).map((x) => clip(x, depth + 1))
  if (v && typeof v === 'object') {
    if (depth > 3) return '{…}'
    const o: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) o[k] = clip(x, depth + 1)
    return o
  }
  return v
}

/** Wall-clock time covered by a set of (possibly overlapping) calls. */
export function wallTimeMs(calls: Pick<GraphCall, 'startMs' | 'durationMs'>[]): number {
  if (!calls.length) return 0
  const spans = calls.map((c) => [c.startMs, c.startMs + c.durationMs] as const).sort((a, b) => a[0] - b[0])
  let total = 0
  let [cs, ce] = spans[0]
  for (const [s, e] of spans.slice(1)) {
    if (s <= ce) ce = Math.max(ce, e)
    else { total += ce - cs; cs = s; ce = e }
  }
  return Math.round(total + (ce - cs))
}

export function graphTotals(calls: GraphCall[]) {
  return {
    count: calls.length,
    wallMs: wallTimeMs(calls),
    bytes: calls.reduce((n, c) => n + c.bytes, 0),
    slowest: calls.reduce<GraphCall | null>((a, c) => (!a || c.durationMs > a.durationMs ? c : a), null),
    failed: calls.filter((c) => !c.ok).length,
  }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export function formatMs(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`
}

const NUMBER_WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five']

export const PRODUCT_NAMES: Record<ProductKey | 'cms' | 'graph', string> = {
  cms: 'CMS',
  graph: 'Graph',
  fx: 'Feature Experimentation',
  web: 'Web Experimentation',
  odp: 'Data Platform',
}

export const PRODUCT_ROLES: Record<ProductKey | 'cms' | 'graph', string> = {
  cms: 'Builds the page from blocks',
  graph: 'Delivers content in one request',
  fx: 'Decides experiments on the server',
  web: 'Runs visual tests in the browser',
  odp: 'Builds profiles and real-time segments',
}

/** What the server saw, plus anything the browser probes learned. FX errors come from the server snapshot. */
export function resolveConnections(base: Connections, snapshot: InspectorSnapshot | null, probe?: BrowserProbe | null): Connections {
  const next = { ...base }
  if (next.fx === 'on' && snapshot?.fx.some((f) => f.fallback)) next.fx = 'err'
  if (probe) {
    if (next.web === 'on' && probe.web.state === 'err') next.web = 'err'
    if (next.odp === 'on' && probe.odp.state === 'err') next.odp = 'err'
  }
  return next
}

export function connectedCount(c: Connections): number {
  return 2 + (c.fx === 'on' ? 1 : 0) + (c.web === 'on' ? 1 : 0) + (c.odp === 'on' ? 1 : 0)
}

export interface StoryFact { label: string; value: string; caption: string; product: 'cms' | 'fx' | 'odp' | 'graph'; muted?: boolean }
export interface StoryStep { product: 'proxy' | 'fx' | 'graph' | 'cms' | 'web' | 'odp'; title: string; text: string; time: string; muted?: boolean }
export interface StoryModel {
  lead: { before: string; mark: string; after: string }
  sub: string
  facts: StoryFact[]
  value: string
  steps: StoryStep[]
}

function titleCase(slug: string): string {
  return slug.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

export function valueCopy(c: Connections, hasVariation: boolean): string {
  const fx = c.fx === 'on', web = c.web === 'on', odp = c.odp === 'on'
  if (fx && odp) return 'Content, testing and customer data share one visitor ID. Every test result and every segment describes the same real person, with no data stitching.'
  if (fx) return hasVariation
    ? 'Content and experiments run on one platform. Tests are decided before the page loads, so visitors never see a flicker.'
    : 'Content and experiments run on one platform. This visitor is in the original, and the next one could see a test, with no code change.'
  if (odp) return 'Content and customer data share one visitor ID, so every page view builds a profile you can act on right away.'
  if (web) return 'Pages are assembled from reusable blocks, and marketers can still test copy and layout on top of them without a release.'
  return 'Pages are assembled from reusable blocks and delivered in a single request. Experimentation and Data Platform plug into this same site when you are ready, with no re-platforming.'
}

/** The one-line version of an FX decision. */
export function fxSentence(rec: FxRecord): string {
  const variant = rec.enabled && rec.variationKey && rec.variationKey.toLowerCase() !== 'off'
  return variant ? `${rec.flagKey} put this visitor in ${rec.variationKey}.` : `${rec.flagKey} chose the original page.`
}

const listNames = (items: { name: string; variation: string | null }[]): string => {
  const shown = items.slice(0, 2).map((a) => (a.variation ? `${a.name} (${a.variation})` : a.name))
  const more = items.length - shown.length
  return shown.join(', ') + (more > 0 ? ` and ${more} more` : '')
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function odpProblemText(odp: OdpProbe): string {
  switch (odp.problem) {
    case 'blocked': return 'The tracker script was blocked, usually by an ad blocker or a privacy setting. The page still works, but nothing is sent.'
    case 'no-visitor': return 'The tracker script loaded but never started. A privacy extension may be stripping it. The page still works.'
    case 'timeout': return 'The tracker has not started after 8 seconds. The page still works.'
    default: return ''
  }
}

/** Builds everything the Story tab shows from real data. Never invents numbers: unknowns become "n/a". */
export function deriveStory(snapshot: InspectorSnapshot | null, conns: Connections, probe: BrowserProbe | null = null, odpSegs: OdpSegmentsState | null = null): StoryModel {
  const c = resolveConnections(conns, snapshot, probe)
  const page = snapshot?.page ?? null
  const variation = page?.variation ?? null
  const fxRecs = snapshot?.fx ?? []
  const fxRec: FxRecord | undefined = fxRecs.find((f) => f.kind === 'content') ?? fxRecs[0]
  const segRec = fxRecs.find((f) => f.segmentsFetched)
  const totals = graphTotals(snapshot?.graph ?? [])
  const n = connectedCount(c)
  const web = probe?.web
  const odp = probe?.odp

  const lead = variation
    ? { before: "You're seeing a ", mark: 'test variation', after: ` of ${page?.displayName ?? 'this'} page.` }
    : { before: "You're seeing the ", mark: 'published', after: ` ${page?.displayName ?? ''} page.`.replace(/\s+page\.$/, ' page.') }

  // Asking Data Platform directly gives the full list. Feature Experimentation only checks the
  // segments its own audiences use, so it is a fallback and never claims "none".
  const live = odpSegs?.state === 'ok' ? odpSegs.member : null
  const segments = live ?? segRec?.segments ?? []
  const audience: StoryFact =
    c.odp === 'on'
      ? live
        ? { label: 'Audience', product: 'odp', value: live.length ? (live.length === 1 ? live[0] : `${live.length} segments`) : 'No segments yet',
            caption: live.length ? 'Real-time segments from Data Platform' : 'This visitor is not in a real-time segment yet' }
        : segRec
          ? { label: 'Audience', product: 'odp', value: segments.length ? (segments.length === 1 ? segments[0] : `${segments.length} segments`) : 'None matched',
              caption: segments.length ? 'Matched through Feature Experimentation' : 'Of the segments this project\'s audiences use' }
          : { label: 'Audience', product: 'odp', value: odpSegs?.state === 'loading' ? 'Checking…' : 'Tracking', caption: odpSegs?.state === 'loading' ? 'Asking Data Platform' : 'The profile builds in Data Platform' }
      : c.odp === 'err'
        ? { label: 'Audience', product: 'odp', value: 'Not tracked', caption: 'Tracking blocked by the browser', muted: true }
        : { label: 'Audience', product: 'odp', value: 'Not connected', caption: 'Data Platform not on this site', muted: true }

  const variationFact: StoryFact =
    c.fx === 'on' || variation
      ? { label: 'Variation', product: 'fx', value: variation ? titleCase(variation) : 'Original',
          caption: variation ? 'Picked by Feature Experimentation' : fxRecs.length ? 'No variation chosen for this visitor' : 'No test linked to this page' }
      : { label: 'Variation', product: 'fx', value: 'Original', caption: c.fx === 'err' ? "Experiment config didn't load" : 'No experiment connected', muted: true }

  const facts: StoryFact[] = [
    { label: 'Page', product: 'cms', value: page?.displayName ?? 'n/a', caption: [page?.typename, page?.version ? `version ${page.version}` : null].filter(Boolean).join(', ') || 'CMS page' },
    variationFact,
    audience,
    { label: 'Delivered in', product: 'graph', value: totals.count ? formatMs(totals.wallMs) : 'n/a', caption: `${totals.count} Graph ${totals.count === 1 ? 'query' : 'queries'}` },
  ]

  const skipped = (p: ProductKey): string =>
    c[p] === 'err' ? 'Unavailable right now. The page still works.' : `Skipped. ${PRODUCT_NAMES[p]} isn't connected.`

  const fxStep: StoryStep =
    c.fx === 'on' && fxRec
      ? { product: 'fx', title: 'Experiment decided', text: fxSentence(fxRec), time: formatMs(fxRec.startMs + fxRec.durationMs) }
      : c.fx === 'on'
        ? { product: 'fx', title: 'Experiment decided', text: "This page isn't linked to an experiment, so everyone sees the original.", time: '—', muted: true }
        : { product: 'fx', title: 'Experiment decided', text: skipped('fx'), time: '—', muted: true }

  const webStep: StoryStep =
    c.web === 'on'
      ? web && web.state === 'on'
        ? { product: 'web', title: 'Web experiment ran', time: 'in browser',
            text: web.active.length ? `Ran ${listNames(web.active)}.` : 'The snippet loaded. No experiment targets this page for you.' }
        : { product: 'web', title: 'Web experiment ran', text: 'Waiting for the snippet to load in the browser.', time: 'in browser' }
      : c.web === 'err'
        ? { product: 'web', title: 'Web experiment ran', text: "The snippet didn't load. The page kept its default copy.", time: '—', muted: true }
        : { product: 'web', title: 'Web experiment ran', text: skipped('web'), time: '—', muted: true }

  const odpStep: StoryStep =
    c.odp === 'on'
      ? odp && odp.state === 'on'
        ? { product: 'odp', title: 'Profile updated', time: 'in browser',
            text: odp.events.length ? `${plural(odp.events.length, 'event')} sent to Data Platform.` : 'The tracker is running. Waiting for the first event.' }
        : { product: 'odp', title: 'Profile updated', text: 'Waiting for the tracker to load in the browser.', time: 'in browser' }
      : c.odp === 'err'
        ? { product: 'odp', title: 'Profile updated', text: odp?.problem === 'blocked' ? 'Tracking was blocked by the browser. The page still works.' : "The tracker didn't start. The page still works.", time: '—', muted: true }
        : { product: 'odp', title: 'Profile updated', text: skipped('odp'), time: '—', muted: true }

  const steps: StoryStep[] = [
    { product: 'proxy', title: 'Visitor recognised', text: 'A visitor ID is created on the first request, so the same person gets the same experience next time.', time: '0 ms' },
    fxStep,
    { product: 'graph', title: 'Content fetched', text: `${totals.count} Graph ${totals.count === 1 ? 'query' : 'queries'} in ${formatMs(totals.wallMs)}.`, time: formatMs(totals.wallMs) },
    { product: 'cms', title: 'Page built', text: page?.displayName ? `${page.displayName} assembled from CMS blocks.` : 'Assembled from CMS blocks.', time: snapshot ? formatMs(snapshot.settledMs) : '—' },
    webStep,
    odpStep,
  ]

  return {
    lead,
    sub: `${NUMBER_WORDS[n] ?? n} Optimizely products touched this page before it reached you.`,
    facts,
    value: valueCopy(c, !!variation),
    steps,
  }
}

// ── Tests tab helpers ───────────────────────────────────────────────────────────────────────

/** What the visitor "got" from a flag, in a word. */
export function fxLabel(rec: FxRecord): string {
  if (!rec.variationKey) return 'Original'
  return rec.variationKey.toLowerCase() === 'off' ? 'Off' : rec.variationKey
}

/** True when the visitor is inside an A/B test (not just a delivery rule). */
export const isInTest = (rec: FxRecord): boolean => rec.ruleType === 'experiment' && !!rec.variationKey

export function testsCount(snapshot: InspectorSnapshot | null, probe: BrowserProbe | null): number {
  return (snapshot?.fx.filter(isInTest).length ?? 0) + (probe?.web.active.length ?? 0)
}

const pct1 = (n: number) => `${Math.round(n * 10) / 10}`

export interface WhyItem { label: string; text: string }
/** The three "why" cards under a decision: audience, rule, traffic. */
export function fxWhy(rec: FxRecord): WhyItem[] {
  const kind = rec.ruleType === 'experiment' ? 'A/B test' : rec.ruleType === 'rollout' ? 'Delivery rule' : 'Rule'
  const inTest = rec.allocation ? rec.allocation.ranges.filter((r) => r.key).reduce((n, r) => n + (r.end - r.start), 0) / 100 : null
  return [
    { label: 'Why you', text: rec.audiences ? `Audience matched: ${rec.audiences}` : rec.ruleType === 'rollout' ? 'No test applied, so the delivery rule decided' : 'Open to every visitor' },
    { label: 'Rule', text: rec.ruleKey ? `${kind} · ${rec.ruleKey}` : 'n/a' },
    { label: 'Traffic', text: inTest === null ? 'n/a' : `${pct1(inTest)}% of visitors` },
  ]
}

export interface AllocationSegment { key: string | null; label: string; pct: number; mine: boolean }
export interface AllocationView { segments: AllocationSegment[]; markerPct: number; bucket: number }
/** The bucket bar: who owns each stretch of 0–10,000 and where this visitor landed. Null when unknown. */
export function allocationView(rec: FxRecord): AllocationView | null {
  const a = rec.allocation
  if (!a || !a.ranges.length) return null
  return {
    segments: a.ranges.map((r) => ({
      key: r.key,
      label: r.key ?? 'Not in the test',
      pct: (r.end - r.start) / 100,
      mine: a.bucket >= r.start && a.bucket < r.end,
    })),
    markerPct: a.bucket / 100,
    bucket: a.bucket,
  }
}

const listAnd = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

/** True when this browser already meets one of the audience's behavior rules (so a reload should let it in). */
export function webQualifiesNow(x: WebSkipped): boolean {
  return x.why === 'audience' && x.checks.some((c) => c.tracked && c.seen !== null && c.seen >= c.needs)
}

/** True when a rule could still be met (it is tracked but not met as of this page load). */
export function webCouldQualify(x: WebSkipped): boolean {
  return x.why === 'audience' && x.checks.some((c) => c.tracked && c.seen !== null && c.seen < c.needs)
}

/** One line per behavior rule: what it needs and what this browser has. */
export function webCheckLine(c: WebSkipped['checks'][number]): string {
  const what = c.kind === 'page' ? `Viewed ${c.name}` : `Triggered ${c.name}`
  if (!c.tracked) return `${what}: not in the snippet, so it is never recorded`
  if (c.seen === null) return `${what}: can't tell from this browser`
  const window = c.days ? ` in the last ${c.days} days` : ''
  return c.seen >= c.needs ? `${what}: yes, ${plural(c.seen, 'time')}${window}` : `${what}: no visit recorded yet${c.needs > 1 ? ` (needs ${c.needs})` : ''}`
}

/** Plain-language reason a visitor was left out of a Web Experimentation experiment. */
export function webSkipWhy(x: WebSkipped): string {
  if (x.why === 'holdback') return 'You are in the holdback group, so you see the original on purpose.'
  if (x.why === 'traffic') return 'The traffic split did not include you.'
  if (x.why === 'audience') return x.rules.length ? `You are not in its audience. The audience needs a visitor who ${listOr(x.rules)}.` : 'You are not in its audience.'
  return x.reason ?? 'The snippet left you out of this experiment.'
}
const listOr = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`)

/** Why no Web Experimentation experiment is running here, in plain words. Null when one is. */
export function webNote(web: WebProbe, host: string): string | null {
  if (web.state !== 'on' || web.active.length > 0) return null
  if (web.pageCount > 0 && web.pagesMatching === 0) {
    if (web.targetHosts.length > 0 && host && !web.targetHosts.includes(host)) {
      return `This project's pages point at ${web.targetHosts.join(', ')}, not ${host}. No experiment can run here until a page rule matches this site.`
    }
    return 'No page in this project matches this URL, so no experiment is eligible here.'
  }
  if (web.pageCount === 0) return 'This project has no pages defined yet.'
  const blocked = web.skipped.find((x) => x.untracked.length > 0)
  if (blocked) {
    const fix = `usually because Trim Unused Pages is on. In Web Experimentation, open Implementation > Pages, and for ${blocked.untracked.length > 1 ? 'each one' : 'it'} choose ... > Settings > Override Page Trimming, then save.`
    const them = blocked.untracked.length > 1 ? 'those pages' : 'that page'
    const allBlocked = blocked.checks.length > 0 && blocked.checks.every((c) => !c.tracked)
    return allBlocked
      ? `Nobody can join this experiment's audience yet. It counts visits to ${listAnd(blocked.untracked)}, but the snippet does not include ${them}, ${fix}`
      : `Part of this audience can't work yet: visits to ${listAnd(blocked.untracked)} are never recorded because the snippet does not include ${them}, ${fix}`
  }
  if (web.skipped.length > 0) return null
  return 'A page matches, but this visitor is not in an experiment (audience, traffic split, or already excluded).'
}

/** Groups repeated events by name, keeping the data fields each one sends. */
export function tallyEvents(events: ProbeEvent[]): { name: string; count: number; keys: string[]; last: number }[] {
  const by = new Map<string, { name: string; count: number; keys: string[]; last: number }>()
  for (const e of events) {
    const cur = by.get(e.name) ?? { name: e.name, count: 0, keys: [], last: 0 }
    cur.count += 1
    cur.last = Math.max(cur.last, e.t)
    for (const k of e.keys) if (!cur.keys.includes(k)) cur.keys.push(k)
    by.set(e.name, cur)
  }
  return [...by.values()]
}

// ── Page + composition helpers (used by the server collector) ───────────────────────────────

function humanize(s: string): string {
  return s
    .replace(/^OT_/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
}

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {})
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

/**
 * One composition node → its display facts. Shared by the CMS tab list and the x-ray markers that
 * CompositionRenderer puts on the page, so a row and its outline always agree on the key.
 */
export function describeNode(raw: unknown, index: number): BlockMarker {
  const n = obj(raw)
  const type = str(obj(n.component).__typename) ?? str(n.type) ?? str(n.nodeType) ?? str(n.__typename) ?? 'Node'
  const named = str(n.displayName)?.trim() || null
  return {
    key: String(n.key ?? index),
    type,
    name: named ?? humanize(type),
    index,
    children: Array.isArray(n.nodes) ? n.nodes.length : 0,
  }
}

/** Display settings come back from Graph as [{ key, value }]. Anything else is ignored. */
function settingsOf(n: Obj): { key: string; value: string }[] {
  if (!Array.isArray(n.displaySettings)) return []
  return n.displaySettings.slice(0, 16).flatMap((s) => {
    const o = obj(s)
    const key = str(o.key)
    const value = o.value == null ? null : String(o.value).slice(0, 80)
    return key && value !== null ? [{ key, value }] : []
  })
}

/** A block is a content item placed on the page. Anything that holds other nodes (a section, row, column) is structure. */
const isBlockNode = (n: Obj) => {
  if (Array.isArray(n.nodes) || n.__typename === 'CompositionStructureNode' || /^(section|row|column)$/i.test(String(n.nodeType ?? ''))) return false
  return n.__typename === 'CompositionComponentNode' || n.nodeType === 'component' || !!n.component
}

/** Everything nested inside a node, flattened in page order and capped, so a section can list what it holds. */
function insideOf(n: Obj, depth = 1, out: BlockInside[] = []): BlockInside[] {
  if (!Array.isArray(n.nodes) || depth > 4) return out
  for (const raw of n.nodes) {
    if (out.length >= 24) break
    const c = obj(raw)
    const block = isBlockNode(c)
    const type = str(obj(c.component).__typename) ?? str(c.type) ?? str(c.nodeType) ?? 'Node'
    // Purely structural rows and columns carry no type of their own: show them only if they were styled.
    const plain = !block && !str(c.type) && !str(c.displayName) && !str(c.displayTemplateKey)
    if (!plain) {
      out.push({
        name: str(c.displayName)?.trim() || humanize(type),
        type,
        kind: block ? 'block' : 'section',
        template: str(c.displayTemplateKey),
        settings: settingsOf(c),
        depth,
      })
    }
    insideOf(c, plain ? depth : depth + 1, out)
  }
  return out
}

/** The richer facts the x-ray card and the CMS tab show for one top-level node. */
export function describeNodeDetail(raw: unknown, index: number): BlockMarker {
  const n = obj(raw)
  const base = describeNode(raw, index)
  const meta = obj(obj(n.component)._metadata)
  const block = isBlockNode(n)
  return {
    ...base,
    kind: block ? 'block' : 'section',
    template: str(n.displayTemplateKey),
    layout: str(n.layoutType),
    settings: settingsOf(n),
    content: block
      ? {
          key: str(meta.key),
          version: meta.version != null ? String(meta.version) : null,
          modified: str(meta.lastModified),
          status: str(meta.status),
        }
      : null,
    inside: insideOf(n),
  }
}

/** Top-level nodes of a Visual Builder composition → a short, display-ready list. */
export function blocksFromNodes(nodes: unknown): BlockMarker[] {
  if (!Array.isArray(nodes)) return []
  return nodes.slice(0, 60).map((raw: unknown, index) => describeNodeDetail(raw, index))
}

/** Reads what the CMS told us about the page it served. Every field is optional: unknown stays null. */
export function pageInfoFrom(exp: unknown, variation: string | null): PageInfo {
  const e = obj(exp)
  const m = obj(e._metadata)
  const url = obj(m.url)
  return {
    typename: str(e.__typename),
    displayName: str(m.displayName),
    key: str(m.key),
    version: m.version != null ? String(m.version) : null,
    status: str(m.status),
    locale: str(m.locale),
    url: str(url.default) ?? str(url.hierarchical),
    published: str(m.published),
    fxFlagKey: str(e.FxFlagKey),
    variation,
  }
}

const OPERATION_COPY: Record<string, { title: string; asks: string[] }> = {
  GetThemeManagers: {
    title: 'Theme and navigation',
    asks: ['Colours, fonts and navigation for this domain', 'Which Optimizely products are connected to this site'],
  },
  ResolveCmsLinks: {
    title: 'Link lookups',
    asks: ['Turned internal CMS links into real page URLs'],
  },
}

/** A friendly title and plain-English bullets for a Graph operation. Unknown ones are humanised, never invented. */
export function describeOperation(name: string): { title: string; asks: string[] } {
  return OPERATION_COPY[name] ?? { title: name === 'Query' ? 'Graph query' : humanize(name), asks: [] }
}

/** "abcdef12-3456-…-9f0e" → "abcdef12…9f0e". Short strings are returned as they are. */
export function shortId(id: string | null | undefined, head = 8, tail = 4): string {
  if (!id) return 'n/a'
  return id.length <= head + tail + 1 ? id : `${id.slice(0, head)}…${id.slice(-tail)}`
}

/** Deterministic (timezone-free) so server and client render the same text. */
export function formatUtc(iso: string | null | undefined): string {
  if (!iso) return 'n/a'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? 'n/a' : `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

// ── Decision paths (Tests tab) and profile pipeline / segment field (ODP tab) ─────────────────────

/**
 * done = passed, stop = this is where the visitor was held back, wait = not reached (or not yet).
 * The drawer draws these as a row of connected nodes, so a glance shows how far a visitor got.
 */
export type StepState = 'done' | 'stop' | 'wait'
export interface FlowStep { key: string; label: string; value: string; state: StepState }

const ellipsize = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}\u2026` : s)

/** Marks the stop step and everything after it as not reached. `stopKey` null = nobody was held back. */
function settle(steps: Omit<FlowStep, 'state'>[], stopKey: string | null, notReached: Partial<Record<string, string>> = {}): FlowStep[] {
  let hit = false
  return steps.map((s) => {
    if (s.key === stopKey) { hit = true; return { ...s, state: 'stop' as const } }
    if (hit) return { ...s, value: notReached[s.key] ?? s.value, state: 'wait' as const }
    return { ...s, state: 'done' as const }
  })
}

/** Flag, audience, traffic and variation for one Feature Experimentation decision. */
export function fxPath(rec: FxRecord): FlowStep[] {
  const a = rec.allocation
  const mine = a ? a.ranges.find((r) => a.bucket >= r.start && a.bucket < r.end) : undefined
  const inTest = a ? a.ranges.filter((r) => r.key).reduce((n, r) => n + (r.end - r.start), 0) / 100 : null
  const leftOut = rec.ruleType === 'experiment' && !rec.variationKey
  const stopKey = !leftOut ? null : mine && mine.key === null ? 'traffic' : rec.audiences ? 'audience' : 'traffic'
  const traffic = rec.ruleType === 'rollout' ? 'Delivery rule' : inTest === null ? 'A/B test' : `${pct1(inTest)}% in test`
  return settle(
    [
      { key: 'flag', label: 'Flag', value: 'Linked' },
      { key: 'audience', label: 'Audience', value: rec.audiences ? ellipsize(rec.audiences, 30) : 'Everyone' },
      { key: 'traffic', label: 'Traffic', value: stopKey === 'traffic' ? 'Not in test' : traffic },
      { key: 'variation', label: 'Variation', value: fxLabel(rec) },
    ],
    stopKey,
    { audience: 'Not reached', traffic: 'Not reached', variation: 'Original' },
  ).map((s) => (s.key === 'audience' && s.state === 'stop' ? { ...s, value: 'Not a match' } : s))
}

/** Page, audience, traffic and variation for a Web Experimentation experiment the visitor is in. */
export function webActivePath(a: { variation: string | null }): FlowStep[] {
  return settle(
    [
      { key: 'page', label: 'Page', value: 'Matches' },
      { key: 'audience', label: 'Audience', value: 'Matched' },
      { key: 'traffic', label: 'Traffic', value: 'In the split' },
      { key: 'variation', label: 'Variation', value: a.variation ?? 'Active' },
    ],
    null,
  )
}

/** The same four steps for an experiment that runs here but left the visitor out: the stop is the reason. */
export function webSkippedPath(x: Pick<WebSkipped, 'why'>): FlowStep[] {
  const stopKey = x.why === 'audience' ? 'audience' : x.why === 'holdback' ? 'variation' : 'traffic'
  const stopValue: Record<string, string> = { audience: 'Not a match', traffic: x.why === 'traffic' ? 'Not in the split' : 'Left out', variation: 'Holdback' }
  return settle(
    [
      { key: 'page', label: 'Page', value: 'Matches' },
      { key: 'audience', label: 'Audience', value: 'Matched' },
      { key: 'traffic', label: 'Traffic', value: 'In the split' },
      { key: 'variation', label: 'Variation', value: 'Original' },
    ],
    stopKey,
    { audience: 'Not reached', traffic: 'Not reached', variation: 'Original' },
  ).map((s) => (s.state === 'stop' ? { ...s, value: stopValue[s.key] } : s))
}

export type RuleState = 'met' | 'open' | 'broken' | 'unknown'
export interface RuleView {
  state: RuleState
  /** "Viewed" or "Triggered". */
  verb: string
  name: string
  window: string | null
  seen: number
  needs: number
  /** One short status for the badge. */
  badge: string
}

/** One audience rule as the drawer draws it: what it asks, how far this browser is, and a badge. */
export function webRuleView(c: WebSkipped['checks'][number]): RuleView {
  const state: RuleState = !c.tracked ? 'broken' : c.seen === null ? 'unknown' : c.seen >= c.needs ? 'met' : 'open'
  const badge = { met: 'Met', open: 'Not yet', broken: 'Can\u2019t be recorded', unknown: 'Unknown' }[state]
  return {
    state,
    verb: c.kind === 'page' ? 'Viewed' : 'Triggered',
    name: c.name,
    window: c.days ? `in the last ${c.days} days` : null,
    seen: c.seen ?? 0,
    needs: c.needs,
    badge,
  }
}

/** Four steps of how a visit becomes a profile in Data Platform, from what the browser can observe. */
export function odpPath(odp: OdpProbe, segs: OdpSegmentsState): FlowStep[] {
  const identified = odp.identifiers.length > 0
  const sent = odp.events.length
  const inN = segs.state === 'ok' ? segs.member.length : 0
  return [
    { key: 'tracker', label: 'Tracker', value: odp.state === 'on' ? 'Running' : 'Starting', state: odp.state === 'on' ? 'done' : 'wait' },
    { key: 'identity', label: 'Identity', value: odp.vuid ? (identified ? 'Known' : 'Anonymous') : 'Waiting', state: odp.vuid ? 'done' : 'wait' },
    { key: 'events', label: 'Events', value: sent ? `${sent} sent` : 'None yet', state: sent ? 'done' : 'wait' },
    {
      key: 'segments',
      label: 'Segments',
      value: segs.state === 'ok' ? (inN ? `In ${inN}` : 'None yet') : segs.state === 'err' ? 'Unavailable' : 'Checking',
      state: inN ? 'done' : 'wait',
    },
  ]
}

export interface SegmentField {
  cols: number
  rows: number
  /** Dots drawn. Each dot stands for `perDot` segments when the account has a lot of them. */
  dots: number
  perDot: number
  /** Where each member segment is lit, by name. Stable between renders and unique per segment. */
  lit: { name: string; index: number }[]
}

const MAX_DOTS = 2400
const fnv = (s: string) => {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h >>> 0
}

/**
 * Lays an account's real-time segments out as a field of dots and lights the ones this visitor is
 * in. Position carries no meaning (the API gives names, not an order): it only makes "a few lit
 * among many" visible, and the same segment always lights the same dot.
 */
export function segmentField(total: number, member: string[]): SegmentField {
  const perDot = Math.max(1, Math.ceil(total / MAX_DOTS))
  const dots = Math.max(1, Math.ceil(total / perDot))
  const cols = Math.min(64, Math.max(8, Math.round(Math.sqrt(dots * 3))))
  const rows = Math.ceil(dots / cols)
  const used = new Set<number>()
  const lit = member.map((name) => {
    let i = fnv(name) % dots
    // A busy field can collide; step on to the next free dot so every segment stays visible.
    for (let n = 0; used.has(i) && n < dots; n++) i = (i + 1) % dots
    used.add(i)
    return { name, index: i }
  })
  return { cols, rows, dots, perDot, lit }
}
