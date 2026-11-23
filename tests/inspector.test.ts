import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createInstance, createStaticProjectConfigManager } from '@optimizely/optimizely-sdk'
import {
  allocationView,
  blocksFromNodes,
  deriveStory,
  describeNode,
  describeOperation,
  formatBytes,
  formatMs,
  formatUtc,
  fxWhy,
  graphTotals,
  pageInfoFrom,
  parseOperationName,
  redactVariables,
  resolveConnections,
  shortId,
  tallyEvents,
  testsCount,
  wallTimeMs,
  webCheckLine,
  webCouldQualify,
  webNote,
  webQualifiesNow,
  webSkipWhy,
} from '../lib/inspector/summary'
import { bucketValue, computeAllocation, murmur3, variationAtBucket } from '../lib/inspector/bucketing'
import { hostsFromConditions, maskIdentifier, PENDING_PROBE, PENDING_TIMEOUT_MS, readBrowserProbe, type WindowLike } from '../lib/inspector/probe-read'
import { PROBE_SCRIPT } from '../lib/inspector/probe-script'
import { Collector } from '../lib/inspector/collector'
import { instrumentGraphClient } from '../lib/inspector/instrument'
import { buildLiveTimeline, parseDocId, resolveFromGraph, summarizeCmpWebhook, summarizeFxWebhook, summarizeGraphWebhook, timeAgo } from '../lib/inspector/webhooks'
import { chunk, CHUNK, fetchOdpSegments, findOdpAccess, memberQuery, parseAudienceList, parseMembership, type FetchLike } from '../lib/inspector/odp-segments'
import { readWebhooks, recordWebhook } from '../lib/inspector/webhook-store'
import type { BrowserProbe, Connections, FxRecord, GraphCall, InspectorSnapshot } from '../lib/inspector/types'

const fxRec = (over: Partial<FxRecord> = {}): FxRecord => ({
  kind: 'content', flagKey: 'home_hero', enabled: true, variationKey: 'spring_rates', ruleKey: 'home_hero_ab', ruleType: 'experiment',
  audiences: null, reasons: [], startMs: 5, durationMs: 9, segments: [], segmentsFetched: false, fallback: false,
  datafileRevision: '7', attributes: {}, variables: null, allocation: null, ...over,
})
const call = (over: Partial<GraphCall> = {}): GraphCall => ({
  id: 1, name: 'Q', startMs: 0, durationMs: 10, bytes: 100, cacheRequested: true, ok: true, query: 'query Q { a }', variables: null, ...over,
})
const snap = (over: Partial<InspectorSnapshot> = {}): InspectorSnapshot => ({
  path: '/', host: 'x.test', locale: 'en', startedAt: 0, settledMs: 50, page: null, fx: [], graph: [], blocks: [], truncated: false, ...over,
})
const allOff: Connections = { fx: 'off', web: 'off', odp: 'off' }

test('parseOperationName: named, anonymous, mutation', () => {
  assert.equal(parseOperationName('query GetThemeManagers($l: [Locales]) { a }'), 'GetThemeManagers')
  assert.equal(parseOperationName('  query { a }'), 'Query')
  assert.equal(parseOperationName('mutation Save { a }'), 'Save')
})

test('redactVariables: credentials hidden, long strings clipped, non-objects null', () => {
  const out = redactVariables({ apiKey: 'abc', token: 't', path: '/x', big: 'y'.repeat(500) })!
  assert.equal(out.apiKey, '[redacted]')
  assert.equal(out.token, '[redacted]')
  assert.equal(out.path, '/x')
  assert.equal((out.big as string).length, 201)
  assert.equal(redactVariables(null), null)
  assert.equal(redactVariables('nope'), null)
})

test('wallTimeMs merges overlapping calls instead of summing them', () => {
  assert.equal(wallTimeMs([]), 0)
  assert.equal(wallTimeMs([{ startMs: 0, durationMs: 100 }, { startMs: 50, durationMs: 100 }]), 150)
  assert.equal(wallTimeMs([{ startMs: 0, durationMs: 10 }, { startMs: 100, durationMs: 10 }]), 20)
})

test('graphTotals counts, sizes and picks the slowest', () => {
  const t = graphTotals([call({ id: 1, durationMs: 5, bytes: 10 }), call({ id: 2, durationMs: 40, bytes: 20, ok: false })])
  assert.equal(t.count, 2)
  assert.equal(t.bytes, 30)
  assert.equal(t.failed, 1)
  assert.equal(t.slowest?.id, 2)
})

test('formatters', () => {
  assert.equal(formatBytes(512), '512 B')
  assert.equal(formatBytes(2048), '2.0 KB')
  assert.equal(formatMs(250), '250 ms')
  assert.equal(formatMs(1500), '1.5 s')
  assert.equal(shortId('abcdef1234567890abcd'), 'abcdef12…abcd')
  assert.equal(shortId('short'), 'short')
  assert.equal(shortId(null), 'n/a')
  assert.equal(formatUtc('2026-11-19T21:12:00Z'), '2026-11-19 21:12 UTC')
  assert.equal(formatUtc('nonsense'), 'n/a')
})

test('blocksFromNodes: names, types, child counts, bad input', () => {
  const out = blocksFromNodes([
    { key: 'a', displayName: 'Hero', component: { __typename: 'OT_HeroBlock' } },
    { key: 'b', type: 'BlankSection', nodes: [{}, {}] },
  ])
  assert.deepEqual(out.map((b) => [b.name, b.type, b.children]), [['Hero', 'OT_HeroBlock', 0], ['Blank Section', 'BlankSection', 2]])
  assert.deepEqual(blocksFromNodes(undefined), [])
})

test('pageInfoFrom keeps unknown as null', () => {
  const p = pageInfoFrom({ __typename: 'BlankExperience', FxFlagKey: 'home_hero', _metadata: { displayName: 'Home', key: 'k', version: 42 } }, 'spring')
  assert.equal(p.displayName, 'Home')
  assert.equal(p.version, '42')
  assert.equal(p.status, null)
  assert.equal(p.fxFlagKey, 'home_hero')
  assert.equal(p.variation, 'spring')
  assert.equal(pageInfoFrom(null, null).typename, null)
})

test('describeOperation: known copy, humanised fallback', () => {
  assert.equal(describeOperation('GetThemeManagers').title, 'Theme and navigation')
  assert.deepEqual(describeOperation('FetchBlogFeed'), { title: 'Fetch Blog Feed', asks: [] })
})

test('resolveConnections flags an FX fallback as an error', () => {
  const c = resolveConnections({ ...allOff, fx: 'on' }, snap({ fx: [fxRec({ fallback: true })] }))
  assert.equal(c.fx, 'err')
  assert.equal(resolveConnections({ ...allOff, fx: 'on' }, snap()).fx, 'on')
})

test('deriveStory: CMS-only site has no invented numbers and says what is not connected', () => {
  const s = deriveStory(snap({ page: pageInfoFrom({ __typename: 'BlankExperience', _metadata: { displayName: 'Home', version: 3 } }, null) }), allOff)
  assert.equal(s.lead.mark, 'published')
  assert.equal(s.facts.find((f) => f.label === 'Delivered in')?.value, 'n/a')
  assert.equal(s.facts.find((f) => f.label === 'Audience')?.muted, true)
  assert.match(s.sub, /^Two Optimizely products/)
  assert.ok(s.steps.filter((x) => x.muted).length === 3)
})

test('deriveStory: a served variation is named', () => {
  const s = deriveStory(snap({ page: pageInfoFrom({ _metadata: { displayName: 'Home' } }, 'spring_rates') }), { ...allOff, fx: 'on' })
  assert.equal(s.lead.mark, 'test variation')
  assert.equal(s.facts.find((f) => f.label === 'Variation')?.value, 'Spring Rates')
})

test('Collector: records calls with timing, settles, truncates', async () => {
  const c = new Collector()
  const end = c.beginGraph('query GetThing($id: String) { a }', { id: '1', token: 'secret' }, true)
  await new Promise((r) => setTimeout(r, 15))
  end({ ok: true, response: { data: { a: 1 } } })
  c.recordPage({ __typename: 'BlankExperience', _metadata: { displayName: 'Home' }, composition: { nodes: [{ key: 'n', displayName: 'Hero' }] } }, null)
  await c.settle()
  const s = c.snapshot({ path: '/', host: 'h', locale: 'en' })
  assert.equal(s.graph.length, 1)
  assert.equal(s.graph[0].name, 'GetThing')
  assert.ok(s.graph[0].durationMs >= 10)
  assert.equal(s.graph[0].variables?.token, '[redacted]')
  assert.ok(s.graph[0].bytes > 0)
  assert.equal(s.blocks[0].name, 'Hero')
  assert.equal(s.truncated, false)

  const many = new Collector()
  for (let i = 0; i < 70; i++) many.beginGraph('query A { a }', null, true)({ ok: true })
  const t = many.snapshot({ path: '/', host: '', locale: 'en' })
  assert.equal(t.graph.length, 60)
  assert.equal(t.truncated, true)
})

test('Collector.settle waits for an in-flight call, then returns', async () => {
  const c = new Collector()
  c.recordPage({}, null)
  const end = c.beginGraph('query A { a }', null, true)
  let done = false
  const waiting = c.settle().then(() => { done = true })
  await new Promise((r) => setTimeout(r, 80))
  assert.equal(done, false)
  end({ ok: true })
  await waiting
  assert.equal(done, true)
})

test('instrumentGraphClient is transparent: same result, same error, patched once', async () => {
  const calls: unknown[][] = []
  const client = {
    async request(...args: unknown[]) {
      calls.push(args)
      if (args[0] === 'boom') throw new Error('graph down')
      return { data: 'ok' }
    },
  }
  const patched = instrumentGraphClient(client)
  assert.equal(patched, client)
  const first = client.request
  instrumentGraphClient(client)
  assert.equal(client.request, first, 'second call must not wrap again')
  assert.deepEqual(await client.request('query A { a }', { x: 1 }, undefined, false), { data: 'ok' })
  assert.deepEqual(calls[0], ['query A { a }', { x: 1 }, undefined, false])
  await assert.rejects(() => client.request('boom'), /graph down/)
})

// ═══════════════════════════════════════════════════════════════════════════════════════════
// PR 2: Feature Experimentation, Web Experimentation, Data Platform
// ═══════════════════════════════════════════════════════════════════════════════════════════

// ── Bucketing: checked against the real SDK ─────────────────────────────────────────────────

const DATAFILE = {
  version: '4', accountId: '1', projectId: '2', revision: '7', anonymizeIP: true, botFiltering: false,
  sdkKey: 'x', environmentKey: 'production', events: [], attributes: [], audiences: [], typedAudiences: [], groups: [],
  experiments: [{
    id: '1001', key: 'home_hero_ab', status: 'Running', layerId: '9001', audienceIds: [], forcedVariations: {},
    variations: [
      { id: '2001', key: 'control', featureEnabled: false, variables: [] },
      { id: '2002', key: 'spring_rates', featureEnabled: true, variables: [] },
    ],
    // 80% of traffic is in the test (split 40/40); the other 20% falls through to the delivery rule.
    trafficAllocation: [{ entityId: '2001', endOfRange: 4000 }, { entityId: '2002', endOfRange: 8000 }],
  }],
  rollouts: [{ id: '3001', experiments: [{
    id: '4001', key: 'default-rollout-4001', status: 'Running', layerId: '3001', audienceIds: [], forcedVariations: {},
    variations: [{ id: '5001', key: 'off', featureEnabled: false, variables: [] }],
    trafficAllocation: [{ entityId: '5001', endOfRange: 10000 }],
  }] }],
  featureFlags: [{ id: '6001', key: 'home_hero', rolloutId: '3001', experimentIds: ['1001'], variables: [] }],
}

test('bucketing: our maths agrees with the real SDK for every visitor, across all three outcomes', async () => {
  const client = createInstance({ projectConfigManager: createStaticProjectConfigManager({ datafile: JSON.stringify(DATAFILE) }) })!
  await client.onReady()
  const outcomes = new Set<string>()
  for (let i = 0; i < 400; i++) {
    const uid = i % 2 ? crypto.randomUUID() : `visitor-${i}-${Math.random().toString(36).slice(2, 8)}`
    const d = client.createUserContext(uid)!.decide('home_hero')
    const found = computeAllocation(DATAFILE, 'home_hero', d.ruleKey, uid)
    assert.ok(found?.allocation, `no allocation for ${uid}`)
    assert.equal(variationAtBucket(found.allocation), d.variationKey, `${uid} bucket ${found.allocation.bucket}`)
    outcomes.add(`${found.ruleType}:${d.variationKey}`)
  }
  await client.close()
  assert.deepEqual([...outcomes].sort(), ['experiment:control', 'experiment:spring_rates', 'rollout:off'])
})

test('bucketing: ranges cover 0–10000 and the unallocated part is labelled null', () => {
  const r = computeAllocation(DATAFILE, 'home_hero', 'home_hero_ab', 'someone')!
  assert.equal(r.ruleType, 'experiment')
  assert.deepEqual(r.allocation!.ranges, [
    { key: 'control', start: 0, end: 4000 },
    { key: 'spring_rates', start: 4000, end: 8000 },
    { key: null, start: 8000, end: 10000 },
  ])
  assert.ok(r.allocation!.bucket >= 0 && r.allocation!.bucket < 10000)
})

test('bucketing: unknown flag/rule → null; mutually exclusive group → no marker (never a wrong one)', () => {
  assert.equal(computeAllocation(DATAFILE, 'nope', 'home_hero_ab', 'u'), null)
  assert.equal(computeAllocation(DATAFILE, 'home_hero', 'nope', 'u'), null)
  assert.equal(computeAllocation(DATAFILE, 'home_hero', null, 'u'), null)
  assert.equal(computeAllocation('not json', 'home_hero', 'home_hero_ab', 'u'), null)
  const grouped = structuredClone(DATAFILE) as typeof DATAFILE & { experiments: { groupId?: string }[] }
  grouped.experiments[0].groupId = 'g1'
  assert.equal(computeAllocation(grouped, 'home_hero', 'home_hero_ab', 'u')!.allocation, null)
  assert.equal(bucketValue('abc'), Math.floor((murmur3('abc') / 2 ** 32) * 10000))
})

// ── Browser reader, against fakes shaped like the real objects ──────────────────────────────

const REAL_PAGE_CONDITIONS = ['and', ['or', { match: 'simple', type: 'url', value: 'https://optitech-nextjs-tim.vercel.app/pricing' }]]
const fakeWeb = (o: { campaigns?: object; experiments?: object; matching?: boolean; visitorId?: string } = {}) => {
  const pages = { p1: { id: 'p1', apiName: 'pricing', staticConditions: REAL_PAGE_CONDITIONS, isActive: !!o.matching } }
  return {
    get: (k: string) =>
      k === 'data' ? { projectId: '4540931446145024', revision: '19', experiments: { a: {}, b: {} }, pages }
      : k === 'state' ? { getPageStates: () => pages, getCampaignStates: () => o.campaigns ?? {}, getExperimentStates: () => o.experiments ?? {} }
      : k === 'visitor' ? { visitorId: o.visitorId ?? 'oeu123r0.5' }
      : undefined,
  }
}
const win = (over: Partial<WindowLike> & { at?: number } = {}): WindowLike => ({
  performance: { now: () => over.at ?? 2000, getEntriesByType: () => [] },
  ...over,
})

test('probe: Web Experimentation loaded but nothing matches the host (the real OptiTech situation)', () => {
  const p = readBrowserProbe(win({ optimizely: fakeWeb() }))
  assert.equal(p.web.state, 'on')
  assert.equal(p.web.projectId, '4540931446145024')
  assert.equal(p.web.experimentCount, 2)
  assert.equal(p.web.pageCount, 1)
  assert.equal(p.web.pagesMatching, 0)
  assert.deepEqual(p.web.targetHosts, ['optitech-nextjs-tim.vercel.app'])
  assert.deepEqual(p.web.active, [])
  assert.match(webNote(p.web, 'optitech-tg.optimizely-demos.com')!, /point at optitech-nextjs-tim\.vercel\.app, not optitech-tg\.optimizely-demos\.com/)
})

test('probe: an active Web Experimentation experiment is named with its variation (documented state shape)', () => {
  const p = readBrowserProbe(win({
    optimizely: fakeWeb({
      matching: true,
      campaigns: { c1: { id: 'c1', campaignName: 'Pricing page test', isActive: true, experiment: { id: 'e1', experimentName: 'Pricing v2', variation: { id: 'v1', name: 'Bigger CTA' } } } },
      experiments: { e1: { id: 'e1', experimentName: 'Pricing v2', isActive: true, variation: { name: 'Bigger CTA' } }, e2: { id: 'e2', isActive: false } },
    }),
  }))
  assert.deepEqual(p.web.active, [{ id: 'e1', name: 'Pricing page test', variation: 'Bigger CTA' }])
  assert.equal(webNote(p.web, 'x'), null)
  assert.equal(testsCount(snap({ fx: [fxRec(), fxRec({ ruleType: 'rollout' })] }), p), 2, 'one FX test + one web experiment; a delivery rule is not a test')
})

// Shape copied from the live OptiTech snippet (revision 35): names masked, audience is behavioral,
// and the pages it counts were removed by Trim Unused Pages.
const liveSkipWeb = (pagesInSnippet: string[], homeActive = true, recorded: { name: string; time: number }[] = []) => {
  const pages = Object.fromEntries(['4540931446145024_optitech_home', ...pagesInSnippet].map((n, i) => [`p${i}`, { id: `p${i}`, apiName: n, staticConditions: [], isActive: i === 0 }]))
  const beh = (page: string) => ({ match: null, name: 'event', type: 'behavior', value: JSON.stringify({ version: '0.1', source: 'events', action: { type: 'pageview', value: page }, time: { type: 'last_days', days: 30 }, count: { comparator: 'gte', value: 1 } }) })
  const reason = 'Audience conditions failed for experiment: "4980504661852160".'
  return {
    get: (k: string) =>
      k === 'data' ? {
        projectId: '4540931446145024', revision: '35', pages, events: { e1: { apiName: 'book_a_demo_click' } },
        audiences: { '4770693160632320': { id: '4770693160632320', name: null, conditions: ['and', ['or', beh('4540931446145024_cms_product_page'), beh('topic_hub_cms_search')]] } },
        experiments: { '4980504661852160': { id: '4980504661852160', name: null, audienceIds: ['and', '4770693160632320'], variations: [{ id: 'v1', actions: [{ pageId: homeActive ? 'p0' : 'p-other' }] }] } },
      }
      : k === 'state' ? {
        getPageStates: () => pages,
        getExperimentStates: () => ({ '4980504661852160': { id: '4980504661852160', experimentName: null, isActive: false, variation: null, reason, isInExperimentHoldback: false } }),
        getCampaignStates: () => ({ '5261979638562816': { id: '5261979638562816', campaignName: null, isActive: false, reason, allExperiments: [{ id: '4980504661852160', name: null }], isInCampaignHoldback: false } }),
      }
      : k === 'visitor' ? { visitorId: 'oeu1' }
      // Same call shape the real snippet answers: query({ version: '0.2', filter: [{ field: ['name'], value }] })
      : k === 'behavior' ? { query: (q: { filter: { value: string }[] }) => recorded.filter((r) => r.name === q.filter[0]?.value).map((r) => ({ ...r, type: 'pageview' })) }
      : undefined,
  }
}

test('probe: experiment that left this visitor out is listed with the reason, once (live OptiTech shape)', () => {
  const p = readBrowserProbe(win({ optimizely: liveSkipWeb([]) }))
  assert.deepEqual(p.web.active, [])
  assert.equal(p.web.skipped.length, 1, 'experiment and campaign state describe the same test')
  const x = p.web.skipped[0]
  assert.equal(x.name, 'Experiment 4980504661852160')
  assert.equal(x.why, 'audience')
  assert.deepEqual(x.rules, ['viewed cms_product_page in the last 30 days', 'viewed topic_hub_cms_search in the last 30 days'])
  assert.deepEqual(x.untracked, ['cms_product_page', 'topic_hub_cms_search'])
  assert.equal(x.appUrl, 'https://app.optimizely.com/v2/projects/4540931446145024/experiments/4980504661852160/summary')
  assert.match(webSkipWhy(x), /not in its audience.*viewed cms_product_page in the last 30 days or viewed topic_hub_cms_search/)
  assert.match(webNote(p.web, 'optitech-tg.optimizely-demos.com')!, /Nobody can join.*cms_product_page and topic_hub_cms_search.*Override Page Trimming/)
  assert.equal(testsCount(snap(), p), 0, 'a skipped experiment is not a test you are in')
})

test('probe: once the audience pages are in the snippet, no trimming warning, just the audience reason', () => {
  const p = readBrowserProbe(win({ optimizely: liveSkipWeb(['4540931446145024_cms_product_page', 'topic_hub_cms_search']) }))
  assert.deepEqual(p.web.skipped[0].untracked, [])
  assert.equal(webNote(p.web, 'optitech-tg.optimizely-demos.com'), null)
})

test('probe: each audience rule is checked against this browser (live revision 42 shape: one page fixed, one still trimmed)', () => {
  const now = Date.now()
  const p = readBrowserProbe(win({ optimizely: liveSkipWeb(['4540931446145024_cms_product_page'], true, [
    { name: '4540931446145024_cms_product_page', time: now - 60_000 },
    { name: '4540931446145024_cms_product_page', time: now - 40 * 86_400_000 }, // outside the 30-day window
  ]) }))
  const x = p.web.skipped[0]
  assert.deepEqual(x.checks.map((c) => [c.name, c.tracked, c.seen]), [['cms_product_page', true, 1], ['topic_hub_cms_search', false, 0]])
  assert.equal(webCheckLine(x.checks[0]), 'Viewed cms_product_page: yes, 1 time in the last 30 days')
  assert.equal(webCheckLine(x.checks[1]), 'Viewed topic_hub_cms_search: not in the snippet, so it is never recorded')
  assert.equal(webQualifiesNow(x), true, 'the visit was recorded after this page decided: a reload lets them in')
  assert.equal(webCouldQualify(x), false, 'the only tracked rule is already met')
  const note = webNote(p.web, 'optitech-tg.optimizely-demos.com')!
  assert.match(note, /^Part of this audience can't work yet: visits to topic_hub_cms_search are never recorded/)
  assert.match(note, /for it choose \.\.\. > Settings > Override Page Trimming, then save\./)
})

test('probe: rule not met yet, and no visit API at all', () => {
  const none = readBrowserProbe(win({ optimizely: liveSkipWeb(['4540931446145024_cms_product_page', 'topic_hub_cms_search']) })).web.skipped[0]
  assert.equal(none.checks[0].seen, 0)
  assert.equal(webCheckLine(none.checks[0]), 'Viewed cms_product_page: no visit recorded yet')
  assert.equal(webQualifiesNow(none), false)
  assert.equal(webCouldQualify(none), true, 'a visit in another tab only shows after a reload, so offer one')
  const legacy = readBrowserProbe(win({ optimizely: liveSkipWeb([]) })).web.skipped[0]
  assert.ok(legacy.checks.every((c) => !c.tracked))
})

test('probe: an experiment for another page is not listed, even though the snippet kept its verdict', () => {
  const p = readBrowserProbe(win({ optimizely: liveSkipWeb([], false) }))
  assert.deepEqual(p.web.skipped, [])
})

test('probe: holdback and traffic reasons are told apart', () => {
  const linked = (o: object) => { const w = fakeWeb(o); const get = w.get; return { get: (k: string) => (k === 'data' ? { ...(get('data') as object), experiments: { e1: { id: 'e1', variations: [{ actions: [{ pageId: 'p1' }] }] } } } : get(k)) } }
  const mk = (e: object) => readBrowserProbe(win({ optimizely: linked({ matching: true, experiments: { e1: { id: 'e1', isActive: false, ...e } } }) })).web.skipped[0]
  assert.equal(mk({ reason: 'Visitor is in holdback', isInExperimentHoldback: true }).why, 'holdback')
  assert.equal(mk({ reason: 'Visitor was not bucketed: traffic allocation' }).why, 'traffic')
})

test('probe: snippet with no names falls back to ids; inactive experiments are ignored', () => {
  const p = readBrowserProbe(win({ optimizely: fakeWeb({ experiments: { e9: { id: 'e9', isActive: true, variation: { id: 'v' } } } }) }))
  assert.deepEqual(p.web.active, [{ id: 'e9', name: 'Experiment e9', variation: null }])
  assert.deepEqual(p.web.skipped, [], 'inactive with no reason was never evaluated here')
})

test('probe: Web Experimentation states — pending, blocked, timed out', () => {
  assert.equal(readBrowserProbe(win({ at: 1000 })).web.state, 'pending')
  const blocked = readBrowserProbe(win({ at: 1000, __dxi: { scripts: { web: { state: 'error', t: 5 } } } }))
  assert.equal(blocked.web.state, 'err')
  assert.equal(readBrowserProbe(win({ at: PENDING_TIMEOUT_MS + 1 })).web.state, 'err')
})

test('probe: Web Experimentation visitor id vs the site cookie', () => {
  assert.equal(readBrowserProbe(win({ optimizely: fakeWeb({ visitorId: 'abc' }) }), 'optimizely_user_id=abc').web.sameVisitorId, true)
  assert.equal(readBrowserProbe(win({ optimizely: fakeWeb({ visitorId: 'oeu1' }) }), 'optimizely_user_id=abc').web.sameVisitorId, false)
  assert.equal(readBrowserProbe(win({ optimizely: fakeWeb() }), '').web.sameVisitorId, null)
})

test('probe: ODP states — on, blocked, loaded-but-silent, timed out, pending', () => {
  const calls = [
    { m: 'event', t: 10, name: 'pageview' },
    { m: 'customer', t: 12, ids: { email: 'demo+ab12cd@example.com' }, attrs: { loyalty_tier: 'circle' } },
    { m: 'event', t: 20, name: 'product', data: { action: 'detail', product_id: 'sku-1' } },
  ]
  const on = readBrowserProbe(win({
    zaius: { VUID: 'b8e190a5-2bdf-478d-9e9c-500e847eaefb' },
    __dxi: { odp: calls, scripts: { odp: { state: 'loaded', t: 80 } } },
    performance: { now: () => 2000, getEntriesByType: () => [{ name: 'https://api.zaius.com/v2/zaius.gif?x=1' }, { name: 'https://example.com/a.js' }] },
  })).odp
  assert.equal(on.state, 'on')
  assert.equal(on.vuid, 'b8e190a5-2bdf-478d-9e9c-500e847eaefb')
  assert.deepEqual(on.events.map((e) => [e.name, e.keys]), [['pageview', []], ['product', ['action', 'product_id']]])
  assert.deepEqual(on.identifiers, [{ key: 'email', value: 'd***@example.com' }])
  assert.equal(on.requests, 1)
  assert.ok(!JSON.stringify(on).includes('ab12cd'), 'identifier values are masked, never raw')

  const blocked = readBrowserProbe(win({ __dxi: { odp: calls, scripts: { odp: { state: 'error', t: 11 } } } })).odp
  assert.deepEqual([blocked.state, blocked.problem, blocked.events.length], ['err', 'blocked', 2])

  const silent = (at: number) => readBrowserProbe(win({ at, __dxi: { scripts: { odp: { state: 'loaded', t: 100 } } } })).odp
  assert.equal(silent(2000).state, 'pending')
  assert.deepEqual([silent(4000).state, silent(4000).problem], ['err', 'no-visitor'])

  assert.equal(readBrowserProbe(win({ at: 1000 })).odp.state, 'pending')
  assert.deepEqual([readBrowserProbe(win({ at: 9000 })).odp.state, readBrowserProbe(win({ at: 9000 })).odp.problem], ['err', 'timeout'])
})

test('probe: reading garbage never throws and falls back to the pending shape', () => {
  const evil = { optimizely: { get: () => { throw new Error('boom') } }, zaius: 5, __dxi: 'x', performance: { now: () => { throw new Error('no clock') } } }
  assert.doesNotThrow(() => readBrowserProbe(evil as unknown as WindowLike))
  const weird = readBrowserProbe({ optimizely: { get: 1 }, zaius: null, __dxi: { odp: 'nope', fx: [null, 3, { name: 'x' }] } } as unknown as WindowLike)
  assert.equal(weird.odp.events.length, 0)
  assert.deepEqual(readBrowserProbe(win()).fxEvents, [])
  assert.equal(PENDING_PROBE.web.state, 'pending')
})

test('probe: helpers', () => {
  assert.equal(maskIdentifier('demo+ab12cd@example.com'), 'd***@example.com')
  assert.equal(maskIdentifier('customer-1234'), 'c***')
  assert.equal(maskIdentifier(null), '***')
  assert.deepEqual([...hostsFromConditions(REAL_PAGE_CONDITIONS)], ['optitech-nextjs-tim.vercel.app'])
  assert.deepEqual([...hostsFromConditions(['and', ['or', { type: 'url', value: '/just/a/path' }]])], [])
})

// ── The in-page recorder (probe-script.ts) ──────────────────────────────────────────────────

function runProbe(zaius?: unknown) {
  const win: Record<string, unknown> = { zaius }
  const doc = { getElementsByTagName: () => [], documentElement: {} }
  new Function('window', 'document', 'performance', 'MutationObserver', PROBE_SCRIPT)(win, doc, { now: () => 42 }, undefined)
  return win as { zaius: Record<string, (...a: unknown[]) => unknown> & unknown[]; __dxi: { odp: Record<string, unknown>[]; fx: unknown[]; add: (l: unknown[], r: unknown) => void; clip: (v: unknown) => unknown; v: number } }
}

test('recorder: records calls, passes arguments and results through untouched', () => {
  const seen: unknown[][] = []
  const zaius = Object.assign([] as unknown[], { event: function (...a: unknown[]) { seen.push(a); return 'result' }, customer: () => undefined })
  const w = runProbe(zaius)
  const arg = { action: 'detail' }
  assert.equal(w.zaius.event('product', arg), 'result')
  assert.equal(seen[0][1], arg, 'same object reference reaches the real function')
  assert.deepEqual(w.__dxi.odp.map((e) => [e.m, e.name, e.t]), [['event', 'product', 42]])
  w.zaius.customer({ email: 'a@b.co' }, { tier: 'x' })
  assert.deepEqual((w.__dxi.odp[1] as { ids: unknown }).ids, { email: 'a@b.co' })
})

test('recorder: still records after the ODP tracker replaces the methods (the real tracker does this)', () => {
  const stub = Object.assign([] as unknown[], { event: () => 'stub', customer: () => 'stub' })
  const w = runProbe(stub)
  const real: unknown[][] = []
  w.zaius.event = (...a: unknown[]) => { real.push(a); return 'real' }   // what zaius-min.js does on load
  assert.equal(w.zaius.event('navigation', { x: 1 }), 'real')
  assert.equal(real.length, 1)
  assert.equal(w.__dxi.odp.at(-1)?.name, 'navigation')
})

test('recorder: a failing recorder never breaks the call, and a missing zaius is fine', () => {
  const w = runProbe(Object.assign([] as unknown[], { event: () => 'ok' }))
  w.__dxi.add = () => { throw new Error('nope') }
  assert.equal(w.zaius.event('x'), 'ok')
  assert.doesNotThrow(() => runProbe(undefined))
})

test('recorder: clips long values, depth and fields; the FX hook feeds the same recorder', () => {
  const w = runProbe(Object.assign([] as unknown[], { event: () => 0 }))
  const clipped = w.__dxi.clip({ long: 'y'.repeat(500), a: { b: { c: { d: 1 } } }, list: Array.from({ length: 50 }, (_, i) => i) }) as Record<string, unknown>
  assert.equal((clipped.long as string).length, 121)
  assert.equal((clipped.a as Record<string, unknown>).b, '{…}', 'nesting is cut off after two levels')
  assert.equal((clipped.list as unknown[]).length, 10)
  w.__dxi.add(w.__dxi.fx, { t: 5, name: 'add_to_cart', tags: w.__dxi.clip({ sku: 's1' }) })
  const p = readBrowserProbe({ __dxi: w.__dxi, performance: { now: () => 1 } })
  assert.deepEqual(p.fxEvents, [{ name: 'add_to_cart', t: 5, keys: ['sku'] }], 'field names are shown, never their values')
  assert.ok(!JSON.stringify(p).includes('s1'))
})

// ── Tests-tab explanations ──────────────────────────────────────────────────────────────────

test('fxWhy / allocationView describe a real decision', () => {
  const found = computeAllocation(DATAFILE, 'home_hero', 'home_hero_ab', 'visitor-1')!
  const rec = fxRec({ allocation: found.allocation, audiences: '"Paid social"' })
  const why = fxWhy(rec)
  assert.deepEqual(why.map((w) => w.label), ['Why you', 'Rule', 'Traffic'])
  assert.equal(why[0].text, 'Audience matched: "Paid social"')
  assert.equal(why[1].text, 'A/B test · home_hero_ab')
  assert.equal(why[2].text, '80% of visitors')
  const view = allocationView(rec)!
  assert.deepEqual(view.segments.map((s) => [s.label, s.pct]), [['control', 40], ['spring_rates', 40], ['Not in the test', 20]])
  assert.equal(view.segments.filter((s) => s.mine).length, 1, 'exactly one stretch is the visitor’s own')
  assert.equal(allocationView(fxRec()), null, 'no allocation → no bar and no invented marker')
  assert.equal(fxWhy(fxRec({ ruleType: 'rollout', ruleKey: 'default-rollout-4001' }))[0].text, 'No test applied, so the delivery rule decided')
  assert.equal(fxWhy(fxRec())[2].text, 'n/a')
})

test('tallyEvents groups by name and keeps every field name once', () => {
  const t = tallyEvents([{ name: 'a', t: 1, keys: ['x'] }, { name: 'b', t: 2, keys: [] }, { name: 'a', t: 9, keys: ['x', 'y'] }])
  assert.deepEqual(t, [{ name: 'a', count: 2, keys: ['x', 'y'], last: 9 }, { name: 'b', count: 1, keys: [], last: 2 }])
})

// ── Story with the probes ───────────────────────────────────────────────────────────────────

const okProbe = (over: Partial<BrowserProbe['web']> = {}, odp: Partial<BrowserProbe['odp']> = {}): BrowserProbe => ({
  web: { ...PENDING_PROBE.web, state: 'on', ...over },
  odp: { ...PENDING_PROBE.odp, state: 'on', vuid: 'v', ...odp },
  fxEvents: [],
})
const page = pageInfoFrom({ __typename: 'BlankExperience', _metadata: { displayName: 'Home', version: 3 } }, null)

test('story: FX connected but the page is not linked to a flag says so (not "isn’t connected")', () => {
  const s = deriveStory(snap({ page }), { ...allOff, fx: 'on' })
  const step = s.steps.find((x) => x.title === 'Experiment decided')!
  assert.match(step.text, /isn't linked to an experiment/)
  assert.doesNotMatch(step.text, /connected/)
  assert.equal(s.facts.find((f) => f.label === 'Variation')?.caption, 'No test linked to this page')
})

test('story: ODP without FX does not claim "No segments yet" (they cannot be read)', () => {
  const s = deriveStory(snap({ page }), { ...allOff, odp: 'on' }, okProbe())
  const aud = s.facts.find((f) => f.label === 'Audience')!
  assert.deepEqual([aud.value, aud.caption], ['Tracking', 'The profile builds in Data Platform'])
  const withSegs = deriveStory(snap({ page, fx: [fxRec({ segmentsFetched: true, segments: ['rate_shoppers'] })] }), { ...allOff, fx: 'on', odp: 'on' }, okProbe())
  assert.equal(withSegs.facts.find((f) => f.label === 'Audience')?.value, 'rate_shoppers')
})

test('story: steps reflect what the browser really saw', () => {
  const s = deriveStory(
    snap({ page, fx: [fxRec()] }),
    { fx: 'on', web: 'on', odp: 'on' },
    okProbe(
      { active: [{ id: 'e1', name: 'Pricing test', variation: 'Bigger CTA' }] },
      { events: [{ name: 'pageview', t: 1, keys: [] }, { name: 'product', t: 2, keys: ['product_id'] }] },
    ),
  )
  const text = (t: string) => s.steps.find((x) => x.title === t)!.text
  assert.equal(text('Experiment decided'), 'home_hero put this visitor in spring_rates.')
  assert.equal(text('Web experiment ran'), 'Ran Pricing test (Bigger CTA).')
  assert.equal(text('Profile updated'), '2 events sent to Data Platform.')
  assert.equal(deriveStory(snap({ page }), { ...allOff, web: 'on' }, PENDING_PROBE).steps.find((x) => x.title === 'Web experiment ran')!.text, 'Waiting for the snippet to load in the browser.')
})

test('story: blocked trackers become "Unavailable", not errors, and the count of products drops', () => {
  const blocked: BrowserProbe = { ...okProbe(), web: { ...PENDING_PROBE.web, state: 'err' }, odp: { ...PENDING_PROBE.odp, state: 'err', problem: 'blocked' } }
  const conns: Connections = { fx: 'off', web: 'on', odp: 'on' }
  assert.deepEqual(resolveConnections(conns, null, blocked), { fx: 'off', web: 'err', odp: 'err' })
  const s = deriveStory(snap({ page }), conns, blocked)
  assert.equal(s.steps.find((x) => x.title === 'Profile updated')!.text, 'Tracking was blocked by the browser. The page still works.')
  assert.equal(s.steps.find((x) => x.title === 'Web experiment ran')!.muted, true)
  assert.match(s.sub, /^Two Optimizely products/)
})

// ── PR 3: webhooks, Live timeline, ring buffer ─────────────────────────────────────────────

test('parseDocId reads Graph doc ids and rejects junk', () => {
  assert.deepEqual(parseDocId('F282D0C1-6896-9C9A-1234-56789ABCDEF0_en_Published'), { key: 'f282d0c168969c9a123456789abcdef0', locale: 'en', status: 'Published' })
  assert.deepEqual(parseDocId('f282d0c168969c9a123456789abcdef0_sv'), { key: 'f282d0c168969c9a123456789abcdef0', locale: 'sv', status: null })
  assert.equal(parseDocId('not-a-guid_en_Published'), null)
  assert.equal(parseDocId(42), null)
  assert.equal(parseDocId(''), null)
})

test('summarizeGraphWebhook: named, unnamed, bulk; never stores anything it was not asked to', () => {
  const body = { type: { subject: 'doc', action: 'updated' }, data: { docId: 'f282d0c1-6896-9c9a-1234-56789abcdef0_en_Published', token: 'SECRET', html: '<p>x</p>' }, auth: 'Bearer SECRET' }
  const named = summarizeGraphWebhook(body, { displayName: 'Home', type: 'BlankExperience', version: '4769', path: '/' })
  assert.equal(named.source, 'graph')
  assert.equal(named.title, 'Published: Home')
  assert.equal(named.detail, 'BlankExperience · version 4769 · en')
  assert.equal(named.contentKey, 'f282d0c168969c9a123456789abcdef0')
  assert.equal(named.version, '4769')
  assert.equal(named.path, '/')
  assert.ok(!JSON.stringify(named).includes('SECRET'))
  assert.ok(!JSON.stringify(named).includes('<p>'))

  const unnamed = summarizeGraphWebhook(body)
  assert.equal(unnamed.title, 'Published: content f282d0c1…')
  assert.equal(unnamed.detail, 'en')

  assert.equal(summarizeGraphWebhook({ type: { subject: 'doc', action: 'expired' }, data: {} }).title, 'Expired: a content item')
  assert.equal(summarizeGraphWebhook({ type: { subject: 'bulk', action: 'completed' } }).title, 'Graph finished a bulk sync')
  assert.equal(summarizeGraphWebhook(null).title, 'Published: a content item')
})

test('resolveFromGraph picks the requested locale and keeps only the path of the URL', () => {
  const items = [
    { __typename: 'BlankExperience', _metadata: { displayName: 'Hem', version: 3, locale: 'sv', url: { default: 'https://site.example/sv/' } } },
    { __typename: 'BlankExperience', _metadata: { displayName: 'Home', version: 4769, locale: 'en', url: { default: 'https://site.example/?token=x' } } },
  ]
  assert.deepEqual(resolveFromGraph(items, 'en'), { displayName: 'Home', type: 'BlankExperience', version: '4769', path: '/' })
  assert.equal(resolveFromGraph(items, 'fr')?.displayName, 'Hem')
  assert.equal(resolveFromGraph([], 'en'), null)
  assert.equal(resolveFromGraph(undefined, 'en'), null)
})

test('summarizeFxWebhook / summarizeCmpWebhook use only safe fields', () => {
  const fx = summarizeFxWebhook({ project_id: 1, data: { revision: '88', environment: 'production', cdn_url: 'https://cdn/x.json' } })
  assert.equal(fx.title, 'Experiment settings changed')
  assert.equal(fx.detail, 'revision 88 · production environment. The next page uses the new rules')
  assert.ok(!JSON.stringify(fx).includes('cdn'))
  assert.equal(summarizeFxWebhook(null).detail, 'The next page uses the new rules')
  assert.equal(summarizeFxWebhook(null, true).title, 'Experiment settings reloaded')

  assert.deepEqual(
    [summarizeCmpWebhook('asset_published', 'created').title, summarizeCmpWebhook('asset_published', 'created').detail],
    ['Content published from CMP', 'Draft page created in the CMS'],
  )
  assert.equal(summarizeCmpWebhook('task_completed', undefined).title, 'CMP sent "task completed"')
  assert.equal(summarizeCmpWebhook(undefined, 'weird').detail, null)
})

test('buildLiveTimeline merges webhooks with browser events, newest first, and spots this page', () => {
  const origin = 1_000_000
  const probe: BrowserProbe = {
    ...PENDING_PROBE,
    odp: { ...PENDING_PROBE.odp, events: [{ name: 'pageview', t: 100, keys: [] }] },
    fxEvents: [{ name: 'add_to_cart', t: 3000, keys: ['value'] }],
  }
  const hook = (id: string, at: number, contentKey: string | null) => ({
    id, at, source: 'graph' as const, title: `t${id}`, detail: null, contentKey, locale: 'en', version: null, path: null,
  })
  const items = buildLiveTimeline(
    [hook('a', origin + 5000, 'f282d0c168969c9a123456789abcdef0'), hook('b', origin + 50, 'ffffffffffffffffffffffffffffffff')],
    probe,
    origin,
    'F282D0C1-6896-9C9A-1234-56789ABCDEF0',
  )
  assert.deepEqual(items.map((i) => i.id.split('-')[0]), ['a', 'fx', 'odp', 'b'])
  assert.equal(items[0].thisPage, true)
  assert.equal(items[3].thisPage, false)
  assert.equal(items[1].title, 'Conversion "add_to_cart" sent to Feature Experimentation')
  assert.equal(items[2].detail, 'no fields')
  assert.equal(buildLiveTimeline([], probe, origin, null, 1).length, 1)
})

test('timeAgo reads naturally', () => {
  const now = 10_000_000
  assert.equal(timeAgo(now - 2000, now), 'just now')
  assert.equal(timeAgo(now - 12_000, now), '12 s ago')
  assert.equal(timeAgo(now - 4 * 60_000, now), '4 min ago')
  assert.equal(timeAgo(now - 3 * 3_600_000, now), '3 h ago')
  assert.equal(timeAgo(now - 3 * 86_400_000, now), '3 d ago')
  assert.equal(timeAgo(now + 5000, now), 'just now')
})

test('webhook store (memory fallback): newest first, capped, "since" filters, never throws', async () => {
  const saved = ['KV_REST_API_URL', 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'].map((k) => [k, process.env[k]] as const)
  saved.forEach(([k]) => delete process.env[k])
  try {
    ;(globalThis as { __dxiWebhooks?: unknown }).__dxiWebhooks = []
    for (let i = 0; i < 45; i++) await recordWebhook(summarizeCmpWebhook(`e${i}`, null))
    const all = await readWebhooks()
    assert.equal(all.store, 'memory')
    assert.equal(all.events.length, 40)
    assert.equal(all.events[0].title, 'CMP sent "e44"')
    assert.ok(all.events.every((e, i, a) => i === 0 || a[i - 1].at >= e.at))
    const newest = all.events[0].at
    assert.equal((await readWebhooks(newest)).events.length, 0)
    assert.ok((await readWebhooks(newest - 1)).events.length >= 1)
  } finally {
    saved.forEach(([k, v]) => (v === undefined ? delete process.env[k] : (process.env[k] = v)))
  }
})

test('describeNode keys match blocksFromNodes, so x-ray markers line up with CMS rows', () => {
  const nodes = [{ key: 'n1', displayName: 'Home Hero', component: { __typename: 'OT_HeroBlock' } }, { type: '_Section', nodes: [{}, {}] }]
  const core = (b: { key: string; type: string; name: string; index: number; children: number }) => ({ key: b.key, type: b.type, name: b.name, index: b.index, children: b.children })
  assert.deepEqual(blocksFromNodes(nodes).map(core), nodes.map((n, i) => core(describeNode(n, i))))
  assert.equal(describeNode(nodes[1], 1).key, '1')
  assert.equal(describeNode(nodes[1], 1).children, 2)
})

// ── Real-time segments straight from Data Platform ────────────────────────────────────────────
// Shapes captured from the live ODP GraphQL API (US, public tracker ID).

const TRACKER = 'W4WzcEs-ABgXorzY7h1LCQ' // 22 chars, same shape as a real tracker ID
const RES = [
  'https://optitech-tg.optimizely-demos.com/_next/static/chunks/app.js',
  `https://d1igp3oop3iho5.cloudfront.net/v2/${TRACKER}/zaius-min.js`,
  'https://api.zaius.com/v2/zaius.gif?resolution=1280x720&source=direct',
]
const VUID = '491b9f080a234d59919b0eb730c1c88c'
const listJson = (names: string[]) => ({ data: { audiences: { edges: names.map((name) => ({ node: { name } })) } } })
const memberJson = (names: string[]) => ({ data: { customer: { audiences: { edges: names.map((name) => ({ node: { name } })) } } } })
const ok = (json: unknown) => ({ ok: true, status: 200, json: async () => json })

/** A fake ODP: knows N audiences and which ones the visitor is in. Counts calls. */
function fakeOdp(all: string[], inSegments: string[], calls = { list: 0, member: 0, sizes: [] as number[] }) {
  const fetchFn: FetchLike = async (url, init) => {
    assert.equal(url, 'https://api.zaius.com/v3/graphql')
    assert.equal(init.headers['x-api-key'], TRACKER)
    const q = (JSON.parse(init.body) as { query: string }).query
    if (q.includes('customer(')) {
      calls.member += 1
      const asked = JSON.parse(q.slice(q.indexOf('subset: ') + 8, q.indexOf(') {', q.indexOf('subset: ')))) as string[]
      calls.sizes.push(asked.length)
      return ok(memberJson(asked.filter((n) => inSegments.includes(n))))
    }
    calls.list += 1
    return ok(listJson(all))
  }
  return { fetchFn, calls }
}
const memCache = () => { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v) } }

test('odp access: tracker ID and host come from what the page itself loaded', () => {
  assert.deepEqual(findOdpAccess(RES), { key: TRACKER, host: 'https://api.zaius.com' })
  assert.equal(findOdpAccess(['https://x.test/app.js']), null, 'no tracker on the page: nothing to ask')
  const eu = ['https://cdn.example/v2/W4WzcEs-ABgXorzY7h1LCQ/zaius-min.js', 'https://api.eu1.odp.optimizely.com/v2/zaius.gif?x=1']
  assert.equal(findOdpAccess(eu)!.host, 'https://api.eu1.odp.optimizely.com', 'regional host from the tracker request')
  const spoof = [...RES.slice(0, 2), 'https://evil.example/v2/zaius.gif']
  assert.equal(findOdpAccess(spoof)!.host, 'https://api.zaius.com', 'a look-alike host is never used')
})

test('odp queries and parsers (live response shapes)', () => {
  assert.equal(memberQuery(VUID, ['a', 'b"c']), `{ customer(vuid: "${VUID}") { audiences(subset: ["a","b\\"c"]) { edges { node { name } } } } }`)
  assert.deepEqual(parseAudienceList(listJson(['a_frequent_visitor', 'aba_member'])), ['a_frequent_visitor', 'aba_member'])
  assert.deepEqual(parseMembership(memberJson(['visitors_from_us'])), ['visitors_from_us'])
  assert.deepEqual(parseMembership({ data: { customer: { audiences: { edges: [] } } } }), [])
  assert.deepEqual(parseMembership({ data: { customer: null } }), [], 'no profile yet means no segments yet')
  assert.equal(parseMembership({ errors: [{ message: 'nope' }] }), null)
  assert.equal(parseAudienceList('<html>'), null)
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]])
})

test('odp segments: asks about every audience, not just some, and reports the full membership', async () => {
  const all = Array.from({ length: 1266 }, (_, i) => `seg_${String(i).padStart(4, '0')}`)
  const mine = ['seg_0007', 'seg_0620', 'seg_1265', 'seg_0001']
  const { fetchFn, calls } = fakeOdp(all, mine)
  const r = await fetchOdpSegments({ access: findOdpAccess(RES)!, vuid: '491b9f08-0a23-4d59-919b-0eb730c1c88c', fetchFn, now: () => 1000 })
  assert.deepEqual(r, { state: 'ok', member: ['seg_0001', 'seg_0007', 'seg_0620', 'seg_1265'], total: 1266, at: 1000 })
  assert.equal(calls.list, 1)
  assert.equal(calls.sizes.reduce((a, b) => a + b, 0), 1266, 'every audience was asked about')
  assert.ok(calls.sizes.every((n) => n <= CHUNK), 'requests stay a bounded size')
  assert.equal(calls.member, Math.ceil(1266 / CHUNK))
})

test('odp segments: the audience list is cached, membership is always fresh', async () => {
  const { fetchFn, calls } = fakeOdp(['a', 'b', 'c'], ['b'])
  const cache = memCache()
  let t = 0
  const run = () => fetchOdpSegments({ access: findOdpAccess(RES)!, vuid: VUID, fetchFn, cache, now: () => t })
  assert.deepEqual((await run() as { member: string[] }).member, ['b'])
  t = 60_000
  await run()
  assert.equal(calls.list, 1, 'second look within 10 minutes reuses the list')
  assert.equal(calls.member, 2, 'but asks ODP about this visitor again')
  t = 11 * 60_000
  await run()
  assert.equal(calls.list, 2, 'list refreshed after 10 minutes')
})

test('odp segments: failures say why instead of showing an empty list', async () => {
  const access = findOdpAccess(RES)!
  const run = (fetchFn: FetchLike, vuid = VUID) => fetchOdpSegments({ access, vuid, fetchFn, now: () => 5 })
  assert.deepEqual(await run(async () => ({ ok: false, status: 401, json: async () => ({}) })), { state: 'err', reason: 'auth', at: 5 })
  assert.deepEqual(await run(async () => { throw new TypeError('Failed to fetch') }), { state: 'err', reason: 'network', at: 5 })
  assert.deepEqual(await run(async () => ({ ok: false, status: 503, json: async () => ({}) })), { state: 'err', reason: 'network', at: 5 })
  assert.deepEqual(await run(async () => ok({ errors: [{ message: 'x' }] })), { state: 'err', reason: 'shape', at: 5 })
  assert.deepEqual(await run(async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad json') } })), { state: 'err', reason: 'shape', at: 5 })
  assert.equal((await run(fakeOdp(['a'], []).fetchFn, 'not-a-vuid; drop')).state, 'err', 'a malformed visitor ID is never put in a query')
  // one failing chunk fails the whole lookup: a partial list would look like a complete one
  const all = Array.from({ length: CHUNK + 5 }, (_, i) => `s${i}`)
  let n = 0
  const flaky: FetchLike = async (_u, init) => {
    const q = (JSON.parse(init.body) as { query: string }).query
    if (!q.includes('customer(')) return ok(listJson(all))
    n += 1
    return n === 2 ? { ok: false, status: 500, json: async () => ({}) } : ok(memberJson(['s1']))
  }
  assert.equal((await run(flaky)).state, 'err')
  // no audiences at all is a clear, valid answer
  assert.deepEqual(await run(async () => ok(listJson([]))), { state: 'ok', member: [], total: 0, at: 5 })
})

test('story audience fact: the full list from Data Platform wins; Feature Experimentation is only a fallback and never claims "none"', () => {
  const onOdp: Connections = { fx: 'on', web: 'off', odp: 'on' }
  const fxSaw = (segments: string[]) => snap({ fx: [fxRec({ segmentsFetched: true, segments })] })
  const fact = (sn: ReturnType<typeof snap>, segs: Parameters<typeof deriveStory>[3]) => deriveStory(sn, onOdp, null, segs).facts.find((f) => f.label === 'Audience')!
  const ok = (member: string[]) => ({ state: 'ok' as const, member, total: 1266, at: 1 })

  // FX only checks the segments its audiences use (here: none matched), but ODP says the visitor is in 3.
  assert.equal(fact(fxSaw([]), ok(['a', 'b', 'c'])).value, '3 segments')
  assert.equal(fact(fxSaw([]), ok(['a'])).value, 'a')
  assert.equal(fact(fxSaw([]), ok([])).value, 'No segments yet', 'only the full list may say there are none')
  // ODP not answered: fall back to what FX saw, worded as a subset
  const fallback = fact(fxSaw([]), { state: 'err', reason: 'network', at: 1 })
  assert.equal(fallback.value, 'None matched')
  assert.match(fallback.caption, /segments this project's audiences use/)
  assert.equal(fact(fxSaw(['x']), null).caption, 'Matched through Feature Experimentation')
  // no FX at all (the real OptiTech site): still gets the answer from ODP
  assert.equal(fact(snap(), ok(['visitors_from_us', 'anonymous_users'])).value, '2 segments')
  assert.equal(fact(snap(), { state: 'loading' }).value, 'Checking…')
  assert.equal(fact(snap(), null).value, 'Tracking')
})
