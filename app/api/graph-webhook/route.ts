/**
 * Optimizely Graph webhook: "content was published" (DXP Inspector, PR 3).
 *
 * Graph calls this after it re-indexes content an editor published. We reply straight away, then
 * (in `after`, so Graph never waits) look up the item's name and add a line to the inspector's
 * Live feed (lib/inspector/webhook-store.ts). It does not change caching or revalidate anything.
 *
 * Auth: Graph sends the shared secret we registered as the `x-api-key` header.
 *   OPTIMIZELY_GRAPH_CALLBACK_APIKEY  shared secret (route answers 404 until it is set)
 *
 * Register it once per deployment URL:
 *   node --env-file=.env.local scripts/inspector/register-graph-webhook.mjs https://<site>/api/graph-webhook
 *
 * Body (Graph docs): { type: { subject: "doc" | "bulk", action: "updated" | "expired" | … },
 *                      data: { docId: "{guid}_{locale}_{status}" } }
 */
import { after, type NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { recordWebhook } from '@/lib/inspector/webhook-store'
import { parseDocId, resolveFromGraph, summarizeGraphWebhook, type ResolvedContent } from '@/lib/inspector/webhooks'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BODY_BYTES = 64 * 1024
const GRAPH_URL = 'https://cg.optimizely.com/content/v2'

function secretMatches(given: string | null, expected: string): boolean {
  if (!given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

const ITEM_QUERY = `query InspectorWebhookItem($key: String!) {
  _Content(where: { _metadata: { key: { eq: $key } } }, limit: 10) {
    items { __typename _metadata { displayName version locale url { default hierarchical } } }
  }
}`

/** Best effort: the item's name, type, version and path. Null if anything goes wrong. */
async function lookUp(key: string, locale: string | null): Promise<ResolvedContent | null> {
  const singleKey = process.env.OPTIMIZELY_GRAPH_SINGLE_KEY
  if (!singleKey) return null
  try {
    const res = await fetch(GRAPH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `epi-single ${singleKey}` },
      body: JSON.stringify({ query: ITEM_QUERY, variables: { key } }),
      cache: 'no-store',
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return null
    const json = (await res.json()) as { data?: { _Content?: { items?: unknown } } }
    return resolveFromGraph(json.data?._Content?.items, locale)
  } catch {
    return null
  }
}

export async function POST(request: NextRequest) {
  const secret = process.env.OPTIMIZELY_GRAPH_CALLBACK_APIKEY
  if (!secret) return NextResponse.json({ error: 'Not configured' }, { status: 404 })
  if (!secretMatches(request.headers.get('x-api-key'), secret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const text = await request.text()
  if (text.length > MAX_BODY_BYTES) return NextResponse.json({ error: 'Too large' }, { status: 413 })
  let payload: unknown = null
  try {
    payload = JSON.parse(text)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  after(async () => {
    const doc = parseDocId((payload as { data?: { docId?: unknown } } | null)?.data?.docId)
    const resolved = doc ? await lookUp(doc.key, doc.locale) : null
    await recordWebhook(summarizeGraphWebhook(payload, resolved))
  })

  return NextResponse.json({ received: true })
}
