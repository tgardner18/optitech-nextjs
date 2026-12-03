import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import TabsBlockClient, { folderRail } from '../components/blocks/TabsBlock.client'
import { getTabsStyles } from '../cms/styling/OT_TabsBlock.styling'
import type { TabsStyleOptions } from '../cms/styling/OT_TabsBlock.styling'

const TABS = [
  { tabLabel: 'Experiment', heading: 'Test every idea', body: 'Run A/B tests.' },
  { tabLabel: 'Personalize', heading: 'Show the right page', body: 'Build audiences.' },
  { tabLabel: 'Analyze', heading: 'Know what moved', body: 'Join warehouse data.' },
]

const html = (tabStyle: TabsStyleOptions['tabStyle'], extra: Record<string, string> = {}) =>
  renderToStaticMarkup(
    <TabsBlockClient tabs={TABS} styleOptions={getTabsStyles({ tabStyle, ...extra })} heading="Platform" />,
  )

const sectionTag = (h: string) => h.match(/<section[^>]*>/)![0]

test('folderRail: only Button Group becomes folder tabs, on the tonal rail', () => {
  assert.equal(folderRail('buttonGroup'), 'tonal')
  assert.equal(folderRail('underline'), undefined)
  assert.equal(folderRail('pill'), undefined)
})

test('Button Group renders the folder hooks on the block root', () => {
  const s = sectionTag(html('buttonGroup'))
  assert.match(s, /data-style="buttonGroup"/)
  assert.match(s, /data-folder=""/)
  assert.match(s, /data-rail="tonal"/)
})

test('Underline and Pill render exactly as before: no folder hooks', () => {
  for (const style of ['underline', 'pill'] as const) {
    const s = sectionTag(html(style))
    assert.match(s, new RegExp(`data-style="${style}"`), style)
    assert.doesNotMatch(s, /data-folder/, style)
    assert.doesNotMatch(s, /data-rail/, style)
  }
})

test('folder tabs keep the tabs pattern: tablist, one selected tab, labelled panel', () => {
  const variants: Record<string, string>[] = [{}, { tabPosition: 'side' }, { color: 'brand' }, { autoPlay: 'on' }]
  for (const extra of variants) {
    const h = html('buttonGroup', extra)
    assert.match(h, /role="tablist"/)
    assert.equal(h.match(/aria-selected="true"/g)?.length, 1)
    assert.match(h, /role="tabpanel"[^>]*aria-labelledby="tab-/)
    assert.ok(h.includes('Test every idea'))
  }
})

test('the folder rules are keyed on the markup hooks and the trailing curve is fixed', () => {
  const css = readFileSync(join(__dirname, '../components/blocks/tabs.css'), 'utf8')
  assert.match(css, /\[data-block="tabs"\]\[data-folder\]\s*\{[^}]*--tb-sw:\s*3\.25rem/)
  assert.match(css, /\[data-rail="tonal"\]/)
  // the S-curve width must not follow Corner Style
  assert.doesNotMatch(css, /--tb-sw:\s*var\(--ot-radius/)
})
