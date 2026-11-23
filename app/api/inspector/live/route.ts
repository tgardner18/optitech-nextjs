/**
 * DXP Inspector Live feed (PR 3): recent webhooks for the drawer's Live tab.
 *
 * API routes sit outside proxy.ts, so this checks the inspector session cookie itself. Anyone can
 * turn the inspector on with ?inspect=1, so the feed only ever holds display-safe summaries
 * (see lib/inspector/webhooks.ts): no payloads, headers or secrets.
 *
 *   GET /api/inspector/live?since=<epoch ms>
 */
import { type NextRequest, NextResponse } from 'next/server'
import { INSPECT_COOKIE } from '@/lib/inspector/constants'
import { readWebhooks } from '@/lib/inspector/webhook-store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  if (process.env.INSPECTOR_DISABLED === '1' || request.cookies.get(INSPECT_COOKIE)?.value !== '1') {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  const since = Number(request.nextUrl.searchParams.get('since')) || 0
  const feed = await readWebhooks(since)
  return NextResponse.json(feed, { headers: { 'Cache-Control': 'no-store' } })
}
