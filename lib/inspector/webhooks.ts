/**
 * "Behind the Page" DXP Inspector: turning webhooks into display-safe facts (PR 3).
 *
 * Pure and client-safe: no env, no I/O. The routes call these to decide what to store; the Live
 * tab calls buildLiveTimeline to merge stored webhooks with what this browser did.
 *
 * Rule: keep only what the drawer shows. No headers, secrets, tokens or raw payloads are kept.
 * Unknown values stay null, never invented.
 */
import type { BrowserProbe, LiveItem, WebhookEvent, WebhookSource } from './types'

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})
const str = (v: unknown, max = 120): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : null

/** A webhook ready to store, minus the id and receive time the store adds. */
export type WebhookDraft = Omit<WebhookEvent, 'id' | 'at'>

const draft = (source: WebhookSource, title: string, extra: Partial<WebhookDraft> = {}): WebhookDraft => ({
  source,
  title,
  detail: null,
  contentKey: null,
  locale: null,
  version: null,
  path: null,
  ...extra,
})

// ── Optimizely Graph ──────────────────────────────────────────────────────────────────────

/**
 * Graph doc ids look like "{guid}_{locale}_{status}", e.g.
 * "f282d0c1-6896-9c9a-…_en_Published". CMS content keys are the guid without dashes.
 */
export function parseDocId(docId: unknown): { key: string; locale: string | null; status: string | null } | null {
  if (typeof docId !== 'string' || !docId) return null
  const [guid, locale, ...rest] = docId.split('_')
  const key = guid.replace(/-/g, '').toLowerCase()
  if (!/^[0-9a-f]{32}$/.test(key)) return null
  return { key, locale: locale || null, status: rest.join('_') || null }
}

/** What Graph told us about the content item, when the name lookup worked. */
export interface ResolvedContent {
  displayName: string | null
  type: string | null
  version: string | null
  path: string | null
}

const ACTION_VERB: Record<string, string> = {
  updated: 'Published',
  expired: 'Expired',
  deleted: 'Removed',
  completed: 'Sync completed',
}

/** Graph webhook body → stored event. `resolved` is the optional name lookup. */
export function summarizeGraphWebhook(payload: unknown, resolved: ResolvedContent | null = null): WebhookDraft {
  const p = obj(payload)
  const type = obj(p.type)
  const subject = str(type.subject, 20) ?? 'doc'
  const action = str(type.action, 20) ?? 'updated'
  const data = obj(p.data)

  if (subject === 'bulk') {
    return draft('graph', 'Graph finished a bulk sync', { detail: 'Many content items were re-indexed at once' })
  }

  const doc = parseDocId(data.docId)
  const verb = ACTION_VERB[action] ?? action.charAt(0).toUpperCase() + action.slice(1)
  const name = resolved?.displayName ?? (doc ? `content ${doc.key.slice(0, 8)}…` : 'a content item')
  const bits = [resolved?.type, resolved?.version ? `version ${resolved.version}` : null, doc?.locale].filter(Boolean)
  return draft('graph', `${verb}: ${name}`, {
    detail: bits.length ? bits.join(' · ') : 'Graph re-indexed it, so the site serves the new version',
    contentKey: doc?.key ?? null,
    locale: doc?.locale ?? null,
    version: resolved?.version ?? null,
    path: resolved?.path ?? null,
  })
}

/** Pick the item in the requested locale from a `_Content` lookup, and read the display facts. */
export function resolveFromGraph(items: unknown, locale: string | null): ResolvedContent | null {
  if (!Array.isArray(items) || items.length === 0) return null
  const pick = items.find((i) => obj(obj(i)._metadata).locale === locale) ?? items[0]
  const m = obj(obj(pick)._metadata)
  const url = obj(m.url)
  const rawPath = str(url.default, 300) ?? str(url.hierarchical, 300)
  let path: string | null = null
  if (rawPath) {
    try {
      path = new URL(rawPath, 'https://x.invalid').pathname
    } catch {
      path = null
    }
  }
  return {
    displayName: str(m.displayName, 80),
    type: str(obj(pick).__typename, 60),
    version: m.version != null ? str(m.version, 20) : null,
    path,
  }
}

// ── Feature Experimentation ───────────────────────────────────────────────────────────────

/** FX "datafile updated" webhook body → stored event. `manual` = someone opened /api/fx-refresh. */
export function summarizeFxWebhook(payload: unknown, manual = false): WebhookDraft {
  if (manual) return draft('fx', 'Experiment settings reloaded', { detail: 'Refreshed by hand, so the next page uses the latest rules' })
  const p = obj(payload)
  const data = obj(p.data)
  const bits = [
    str(data.revision, 20) ? `revision ${str(data.revision, 20)}` : null,
    str(data.environment, 40) ? `${str(data.environment, 40)} environment` : null,
  ].filter(Boolean)
  return draft('fx', 'Experiment settings changed', {
    detail: bits.length ? `${bits.join(' · ')}. The next page uses the new rules` : 'The next page uses the new rules',
  })
}

// ── Content Marketing Platform ────────────────────────────────────────────────────────────

const CMS_WRITE_COPY: Record<string, string> = {
  created: 'Draft page created in the CMS',
  updated: 'Draft page updated in the CMS',
  skipped: 'Nothing to change in the CMS',
  error: 'The CMS update did not go through',
}

/** CMP publish webhook → stored event. Only the event name and the CMS outcome are kept. */
export function summarizeCmpWebhook(eventName: unknown, cmsWriteStatus: unknown): WebhookDraft {
  const name = str(eventName, 60)
  const title = name === 'asset_published' ? 'Content published from CMP' : name ? `CMP sent "${name.replace(/_/g, ' ')}"` : 'CMP sent an update'
  const status = str(cmsWriteStatus, 20)
  return draft('cmp', title, { detail: status ? CMS_WRITE_COPY[status] ?? null : null })
}

// ── Live tab timeline ─────────────────────────────────────────────────────────────────────

const PRODUCT_OF: Record<WebhookSource, LiveItem['product']> = { graph: 'cms', fx: 'fx', cmp: 'cmp' }

/**
 * Merge stored webhooks with what this browser did (ODP events, FX conversions), newest first.
 * `timeOrigin` turns the probe's "ms since page start" into wall-clock time.
 */
export function buildLiveTimeline(
  webhooks: WebhookEvent[],
  probe: BrowserProbe,
  timeOrigin: number,
  pageKey: string | null,
  limit = 40,
): LiveItem[] {
  const key = pageKey?.replace(/-/g, '').toLowerCase() ?? null
  const items: LiveItem[] = webhooks.map((w) => ({
    id: w.id,
    at: w.at,
    product: PRODUCT_OF[w.source] ?? 'cms',
    origin: 'webhook',
    title: w.title,
    detail: w.detail,
    thisPage: !!key && w.contentKey === key,
  }))
  probe.odp.events.forEach((e, i) =>
    items.push({
      id: `odp-${i}-${e.t}`,
      at: timeOrigin + e.t,
      product: 'odp',
      origin: 'browser',
      title: `Sent "${e.name}" to Data Platform`,
      detail: e.keys.length ? `fields: ${e.keys.slice(0, 5).join(', ')}` : 'no fields',
      thisPage: false,
    }),
  )
  probe.fxEvents.forEach((e, i) =>
    items.push({
      id: `fx-${i}-${e.t}`,
      at: timeOrigin + e.t,
      product: 'fx',
      origin: 'browser',
      title: `Conversion "${e.name}" sent to Feature Experimentation`,
      detail: e.keys.length ? `tags: ${e.keys.slice(0, 5).join(', ')}` : null,
      thisPage: false,
    }),
  )
  return items.sort((a, b) => b.at - a.at).slice(0, limit)
}

/** "just now", "12 s ago", "4 min ago", "3 h ago", "2 d ago". */
export function timeAgo(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 5) return 'just now'
  if (s < 60) return `${s} s ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 48) return `${h} h ago`
  return `${Math.round(h / 24)} d ago`
}
