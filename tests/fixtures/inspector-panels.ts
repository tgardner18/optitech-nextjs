/**
 * Sample data for the DXP Inspector's Tests and ODP tabs, one object per state a visitor can be in.
 * Used by tests/inspector-panels.test.tsx. All values are made up.
 */
import type { BrowserProbe, Connections, FxRecord, InspectorSnapshot, OdpProbe, OdpSegmentsState, WebProbe, WebSkipped } from '../../lib/inspector/types'

export const snapshot = (fx: FxRecord[] = []): InspectorSnapshot => ({
  path: '/', host: 'optitech-tg.optimizely-demos.com', locale: 'en', startedAt: 0, settledMs: 300, page: null, fx, graph: [], blocks: [], truncated: false,
})

export const fxRecord = (over: Partial<FxRecord> = {}): FxRecord => ({
  kind: 'content', flagKey: 'home_hero_test', enabled: true, variationKey: 'spring_rates', ruleKey: 'home_hero_ab', ruleType: 'experiment',
  audiences: 'Paid social visitors', reasons: ['Audience matched: Paid social visitors', 'Bucket 6712 is in spring_rates'], startMs: 0, durationMs: 9,
  segments: ['Agentic CMS Prospect', 'Experimentation Buyers'], segmentsFetched: true, fallback: false, datafileRevision: '87', attributes: { source: 'linkedin' },
  variables: { headline: 'Rates that move with you' },
  allocation: { ranges: [{ key: 'original', start: 0, end: 5000 }, { key: 'spring_rates', start: 5000, end: 10000 }], bucket: 6712 },
  ...over,
})

/** In the test, 50 / 50, bucket 6,712. */
export const FX_IN = fxRecord()
/** The test only takes 50% of visitors and this bucket is outside it. */
export const FX_OUT_TRAFFIC = fxRecord({
  variationKey: null, segments: [],
  allocation: { ranges: [{ key: 'original', start: 0, end: 2500 }, { key: 'spring_rates', start: 2500, end: 5000 }, { key: null, start: 5000, end: 10000 }], bucket: 7410 },
})
/** The audience did not match. */
export const FX_OUT_AUDIENCE = fxRecord({ variationKey: null, segments: [], allocation: null, audiences: 'Paid social visitors' })
/** A delivery rule, not a test. */
export const FX_ROLLOUT = fxRecord({ ruleType: 'rollout', ruleKey: 'everyone_rollout', variationKey: 'on', audiences: null, allocation: null })

export const skipped = (over: Partial<WebSkipped> = {}): WebSkipped => ({
  id: '4980504661852160', name: 'Experiment 4980504661852160', why: 'audience', reason: null,
  rules: ['viewed cms_product_page in the last 30 days', 'viewed topic_hub_cms_search in the last 30 days'], untracked: [],
  appUrl: 'https://app.optimizely.com/v2/projects/4540931446145024/experiments/4980504661852160', 
  checks: [
    { name: 'cms_product_page', kind: 'page', tracked: true, seen: 0, needs: 1, days: 30 },
    { name: 'topic_hub_cms_search', kind: 'page', tracked: true, seen: 0, needs: 1, days: 30 },
  ],
  ...over,
})

export const webProbe = (over: Partial<WebProbe> = {}): WebProbe => ({
  state: 'on', projectId: '4540931446145024', revision: '42', experimentCount: 2, pageCount: 7, pagesMatching: 1, targetHosts: ['optitech-tg.optimizely-demos.com'],
  active: [], skipped: [], visitorId: 'oeu1790000009724', sameVisitorId: false, ...over,
})

export const odpProbe = (over: Partial<OdpProbe> = {}): OdpProbe => ({
  state: 'on', vuid: '549fbeef0e6240bd9a4c1c0d8aa30327', identifiers: [], events: [{ name: 'pageview', t: 1200, keys: [] }], requests: 5, problem: null, ...over,
})

export const probe = (over: Partial<BrowserProbe> = {}): BrowserProbe => ({ web: webProbe(), odp: odpProbe(), fxEvents: [], ...over })

export const ALL_ON: Connections = { fx: 'on', web: 'on', odp: 'on' }
export const ALL_OFF: Connections = { fx: 'off', web: 'off', odp: 'off' }

export const MEMBER = [
  'Agentic CMS Prospect', 'Experimentation Buyers', 'Enterprise Visitors', 'Blog Readers', 'Product Page Viewers',
  'Returning Visitors (7d)', 'High Intent', 'Demo Requesters', 'Pricing Page Viewers',
]
export const segs = (over: Partial<Extract<OdpSegmentsState, { state: 'ok' }>> = {}): OdpSegmentsState & { busy: boolean; refresh: () => void } =>
  ({ state: 'ok', member: MEMBER, total: 1266, at: 0, busy: false, refresh: () => {}, ...over })
