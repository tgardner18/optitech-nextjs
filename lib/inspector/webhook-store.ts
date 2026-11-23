/**
 * "Behind the Page" DXP Inspector: a small ring buffer of webhooks the site received (PR 3).
 *
 * Server only. Webhooks land on whichever serverless instance Vercel picks, and the drawer reads
 * from another, so the buffer lives in Vercel KV / Upstash Redis (same REST setup as
 * lib/cmpPreviewStore.ts: plain fetch, no SDK). Without KV env vars it falls back to memory,
 * which is fine for `next dev` but only sees webhooks that hit the same instance.
 *
 *   key  dxi:webhooks   Redis list, newest first, trimmed to MAX, expires after TTL of quiet
 *
 * Every call swallows its own errors: logging a webhook must never fail the webhook itself.
 */
import type { LiveFeed, WebhookEvent } from './types'
import type { WebhookDraft } from './webhooks'

const KEY = 'dxi:webhooks'
const MAX = 40
const TTL_SECONDS = 7 * 86_400

function kvConfig(): { url: string; token: string } | null {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null
}

/** Runs several Redis commands in one round trip (Upstash REST /pipeline). */
async function kvPipeline(cfg: { url: string; token: string }, commands: (string | number)[][]): Promise<unknown[]> {
  const res = await fetch(`${cfg.url}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
    cache: 'no-store',
  })
  if (!res.ok) throw new Error(`KV pipeline failed: ${res.status}`)
  const json = (await res.json()) as { result?: unknown; error?: string }[]
  return json.map((r) => r.result ?? null)
}

// Memory fallback, kept on globalThis so dev hot reloads don't drop it.
const g = globalThis as unknown as { __dxiWebhooks?: WebhookEvent[] }
const memory = (): WebhookEvent[] => (g.__dxiWebhooks ??= [])

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/** Store one webhook. Never throws. */
export async function recordWebhook(d: WebhookDraft): Promise<void> {
  const event: WebhookEvent = { id: newId(), at: Date.now(), ...d }
  try {
    const cfg = kvConfig()
    if (cfg) {
      await kvPipeline(cfg, [
        ['LPUSH', KEY, JSON.stringify(event)],
        ['LTRIM', KEY, 0, MAX - 1],
        ['EXPIRE', KEY, TTL_SECONDS],
      ])
      return
    }
    const list = memory()
    list.unshift(event)
    list.length = Math.min(list.length, MAX)
  } catch (err) {
    console.warn('[inspector] could not record webhook:', err instanceof Error ? err.message : err)
  }
}

const isEvent = (v: unknown): v is WebhookEvent =>
  !!v && typeof v === 'object' && typeof (v as WebhookEvent).id === 'string' && typeof (v as WebhookEvent).at === 'number'

/** Newest first. `since` (epoch ms) returns only newer events. Never throws: an outage reads as empty. */
export async function readWebhooks(since = 0): Promise<LiveFeed> {
  const cfg = kvConfig()
  let events: WebhookEvent[] = []
  try {
    if (cfg) {
      const [raw] = await kvPipeline(cfg, [['LRANGE', KEY, 0, MAX - 1]])
      events = (Array.isArray(raw) ? raw : []).flatMap((s) => {
        try {
          const v = JSON.parse(String(s))
          return isEvent(v) ? [v] : []
        } catch {
          return []
        }
      })
    } else {
      events = [...memory()]
    }
  } catch (err) {
    console.warn('[inspector] could not read webhooks:', err instanceof Error ? err.message : err)
  }
  // EXPIRE resets on every push, so drop anything older than the window ourselves.
  const now = Date.now()
  const oldest = Math.max(since, now - TTL_SECONDS * 1000)
  return { events: events.filter((e) => e.at > oldest), store: cfg ? 'kv' : 'memory', now }
}
