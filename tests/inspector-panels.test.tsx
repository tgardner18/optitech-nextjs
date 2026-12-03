import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import OdpPanel from '../components/inspector/OdpPanel'
import TestsPanel from '../components/inspector/TestsPanel'
import { fxPath, odpPath, segmentField, webActivePath, webRuleView, webSkippedPath } from '../lib/inspector/summary'
import * as F from './fixtures/inspector-panels'

const states = (steps: { state: string }[]) => steps.map((s) => s.state).join(',')

// ── Decision paths ───────────────────────────────────────────────────────────────────────────────

test('fxPath: a visitor in the test passes every step and ends on their variation', () => {
  const p = fxPath(F.FX_IN)
  assert.equal(states(p), 'done,done,done,done')
  assert.equal(p[3].value, 'spring_rates')
  assert.equal(p[1].value, 'Paid social visitors')
  assert.equal(p[2].value, '100% in test')
})

test('fxPath: a bucket outside the test traffic stops at Traffic and shows the original', () => {
  const p = fxPath(F.FX_OUT_TRAFFIC)
  assert.equal(states(p), 'done,done,stop,wait')
  assert.equal(p[2].value, 'Not in test')
  assert.equal(p[3].value, 'Original')
})

test('fxPath: no variation with no allocation but an audience stops at Audience', () => {
  const p = fxPath(F.FX_OUT_AUDIENCE)
  assert.equal(states(p), 'done,stop,wait,wait')
  assert.equal(p[1].value, 'Not a match')
})

test('fxPath: a delivery rule has no split, and an open rule says everyone', () => {
  const p = fxPath(F.FX_ROLLOUT)
  assert.equal(states(p), 'done,done,done,done')
  assert.equal(p[1].value, 'Everyone')
  assert.equal(p[2].value, 'Delivery rule')
  assert.equal(p[3].value, 'on')
})

test('fxPath: a long audience is shortened, the full text stays in the Why line', () => {
  const p = fxPath(F.fxRecord({ audiences: 'Visitors from paid social who viewed the pricing page twice' }))
  assert.ok(p[1].value.length <= 30 && p[1].value.endsWith('\u2026'))
})

test('webSkippedPath: the reason decides where the path stops', () => {
  assert.equal(states(webSkippedPath({ why: 'audience' })), 'done,stop,wait,wait')
  assert.equal(states(webSkippedPath({ why: 'traffic' })), 'done,done,stop,wait')
  assert.equal(states(webSkippedPath({ why: 'holdback' })), 'done,done,done,stop')
  assert.equal(webSkippedPath({ why: 'holdback' })[3].value, 'Holdback')
  assert.equal(states(webSkippedPath({ why: 'other' })), 'done,done,stop,wait')
})

test('webActivePath: every step passes and the last shows the variation', () => {
  assert.equal(states(webActivePath({ variation: 'Variation 1' })), 'done,done,done,done')
  assert.equal(webActivePath({ variation: 'Variation 1' })[3].value, 'Variation 1')
  assert.equal(webActivePath({ variation: null })[3].value, 'Active')
})

test('webRuleView: met, not yet, unrecordable and unknown', () => {
  const base = { name: 'cms_product_page', kind: 'page' as const, tracked: true, seen: 0, needs: 1, days: 30 }
  assert.deepEqual([webRuleView(base).state, webRuleView(base).badge], ['open', 'Not yet'])
  assert.equal(webRuleView({ ...base, seen: 2 }).state, 'met')
  assert.equal(webRuleView({ ...base, tracked: false, seen: null }).state, 'broken')
  assert.equal(webRuleView({ ...base, seen: null }).state, 'unknown')
  assert.equal(webRuleView(base).window, 'in the last 30 days')
  assert.equal(webRuleView({ ...base, kind: 'event', days: null }).verb, 'Triggered')
  assert.equal(webRuleView({ ...base, days: null }).window, null)
})

// ── ODP pipeline and segment field ───────────────────────────────────────────────────────────────

test('odpPath: reflects tracker, identity, events and segments', () => {
  const p = odpPath(F.odpProbe(), F.segs())
  assert.equal(states(p), 'done,done,done,done')
  assert.deepEqual(p.map((s) => s.value), ['Running', 'Anonymous', '1 sent', 'In 9'])
  assert.equal(odpPath(F.odpProbe({ identifiers: [{ key: 'email', value: 'a***@b.c' }] }), F.segs())[1].value, 'Known')
  const early = odpPath(F.odpProbe({ state: 'pending', vuid: null, events: [] }), { state: 'loading' })
  assert.equal(states(early), 'wait,wait,wait,wait')
  assert.equal(early[3].value, 'Checking')
  assert.equal(odpPath(F.odpProbe(), F.segs({ member: [] }))[3].value, 'None yet')
  assert.equal(odpPath(F.odpProbe(), { state: 'err', reason: 'network', at: 0 })[3].value, 'Unavailable')
})

test('segmentField: stable, unique and inside the field', () => {
  const a = segmentField(1266, F.MEMBER)
  const b = segmentField(1266, F.MEMBER)
  assert.deepEqual(a, b)
  assert.equal(a.perDot, 1)
  assert.equal(a.dots, 1266)
  assert.ok(a.cols >= 8 && a.cols <= 64 && a.rows * a.cols >= a.dots)
  assert.equal(new Set(a.lit.map((l) => l.index)).size, F.MEMBER.length)
  assert.ok(a.lit.every((l) => l.index >= 0 && l.index < a.dots))
})

test('segmentField: a huge account is scaled down, a tiny one never loops forever', () => {
  const big = segmentField(30000, F.MEMBER)
  assert.ok(big.perDot > 1 && big.dots <= 2400)
  const tiny = segmentField(3, F.MEMBER)
  assert.equal(tiny.dots, 3)
  assert.equal(tiny.lit.length, F.MEMBER.length)
  assert.equal(segmentField(0, []).dots, 1)
})

// ── Rendering ────────────────────────────────────────────────────────────────────────────────────

const tests = (o: Partial<React.ComponentProps<typeof TestsPanel>> = {}) =>
  renderToStaticMarkup(<TestsPanel snapshot={F.snapshot()} conns={F.ALL_ON} probe={F.probe()} {...o} />)
const odp = (o: Partial<React.ComponentProps<typeof OdpPanel>> = {}) =>
  renderToStaticMarkup(<OdpPanel snapshot={F.snapshot()} conns={F.ALL_ON} probe={F.probe()} visitorId="99ae6a41c0d34b7aaec9" segs={F.segs()} {...o} />)

test('Tests tab: a visitor in a test sees the path, the result and the bucket', () => {
  const h = tests({ snapshot: F.snapshot([F.FX_IN]) })
  assert.match(h, /<ol class="fpath"[^>]*aria-label="How this visitor moved through home_hero_test"/)
  assert.ok(h.includes('You got') && h.includes('spring_rates') && h.includes('bucket 6,712'))
  assert.ok(!h.includes('Held back'))
})

test('Tests tab: a visitor held back by traffic is told where and why', () => {
  const h = tests({ snapshot: F.snapshot([F.FX_OUT_TRAFFIC]) })
  assert.ok(h.includes('You are seeing') && h.includes('Held back at traffic.'))
  assert.match(h, /fp-s stop/)
})

test('Tests tab: a Web Experimentation experiment that left you out shows the audience rules', () => {
  const h = tests({ conns: { fx: 'off', web: 'on', odp: 'off' }, probe: F.probe({ web: F.webProbe({ skipped: [F.skipped()] }) }) })
  assert.ok(h.includes('not for you') && h.includes('Not in audience') && h.includes('Open in Optimizely'))
  assert.ok(h.includes('cms_product_page') && h.includes('in the last 30 days') && h.includes('Not yet'))
  assert.ok(h.includes('meets any one of these'))
  assert.match(h, /fp-s stop/)
})

test('Tests tab: rules the snippet cannot record get the Override Page Trimming fix', () => {
  const x = F.skipped({
    untracked: ['cms_product_page'],
    checks: [{ name: 'cms_product_page', kind: 'page', tracked: false, seen: null, needs: 1, days: 30 }],
  })
  const h = tests({ conns: { fx: 'off', web: 'on', odp: 'off' }, probe: F.probe({ web: F.webProbe({ skipped: [x] }) }) })
  assert.ok(h.includes('Can’t be recorded') && h.includes('Override Page Trimming'))
  assert.match(h, /class="hint warn"/)
})

test('Tests tab: nothing connected shows a dashed sketch of what each product would add', () => {
  const h = tests({ conns: F.ALL_OFF })
  assert.equal((h.match(/class="fpath ghost"/g) ?? []).length, 2)
  assert.ok(h.includes('featureExperimentationSdkKey') && h.includes('webExperimentationProjectId'))
})

test('Tests tab: conversions are tallied as tiles', () => {
  const h = tests({ probe: F.probe({ fxEvents: [{ name: 'cta_click', t: 1, keys: ['label'] }, { name: 'cta_click', t: 2, keys: [] }] }) })
  assert.match(h, /<b class="cn">2<\/b>/)
  assert.ok(h.includes('cta_click') && h.includes('sends label'))
})

test('ODP tab: anonymous visitor sees the pipeline, identity graph, lit segments and the timeline', () => {
  const h = odp()
  assert.ok(h.includes('anonymous') && h.includes('class="fpath"') && h.includes('class="idg"'))
  assert.ok(h.includes('Email or customer ID') && h.includes('Not known yet'))
  assert.ok(h.includes('of 1,266 real-time segments are lit for you'))
  assert.equal((h.match(/class="lit"/g) ?? []).length, F.MEMBER.length)
  assert.ok(h.includes('Agentic CMS Prospect') && h.includes('class="tl"') && h.includes('pageview'))
})

test('ODP tab: an identified visitor shows their IDs and no ghost node', () => {
  const h = odp({ probe: F.probe({ odp: F.odpProbe({ identifiers: [{ key: 'email', value: 'd***@example.com' }, { key: 'customer_id', value: 'c-41\u202677' }] }) }) })
  assert.ok(h.includes('identified') && h.includes('d***@example.com') && h.includes('Customer ID'))
  assert.ok(!h.includes('Not known yet'))
})

test('ODP tab: segments Feature Experimentation also uses are marked on their chips', () => {
  const h = odp({ snapshot: F.snapshot([F.FX_IN]) })
  assert.ok(h.includes('Also used by a Feature Experimentation audience'))
  assert.ok(h.includes('also used by this project'))
})

test('ODP tab: no segments yet, a failed lookup and a first look each say so', () => {
  assert.ok(odp({ segs: F.segs({ member: [] }) }).includes('Do something a segment counts'))
  assert.ok(odp({ segs: { state: 'err', reason: 'network', at: 0, busy: false, refresh: () => {} } }).includes('Could not reach Data Platform'))
  assert.ok(odp({ segs: { state: 'loading', busy: true, refresh: () => {} } }).includes('Asking Data Platform'))
})

test('ODP tab: not connected keeps the setup card', () => {
  const h = odp({ conns: F.ALL_OFF })
  assert.ok(h.includes('not connected') && h.includes('odpPublicKey') && !h.includes('class="idg"'))
})
