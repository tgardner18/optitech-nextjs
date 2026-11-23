#!/usr/bin/env node
/**
 * Register the Optimizely Graph "content published" webhook for the DXP Inspector Live feed.
 *
 * Idempotent: if a webhook for the same URL already exists it is kept (duplicates are removed).
 *
 *   node --env-file=.env.local scripts/inspector/register-graph-webhook.mjs https://<site>/api/graph-webhook
 *   node --env-file=.env.local scripts/inspector/register-graph-webhook.mjs --list
 *   node --env-file=.env.local scripts/inspector/register-graph-webhook.mjs --remove https://<site>/api/graph-webhook
 *
 * Needs (already used elsewhere in this repo):
 *   OPTIMIZELY_GRAPH_APP_KEY, OPTIMIZELY_GRAPH_SECRET   Graph webhook API, Basic auth
 *   OPTIMIZELY_GRAPH_CALLBACK_APIKEY                     shared secret Graph sends back as x-api-key
 *                                                        (the same value must be set on the deployment)
 * Optional:
 *   OPTIMIZELY_GRAPH_GATEWAY                             defaults to https://cg.optimizely.com
 *
 * Graph docs: https://docs.optimizely.com/graph/docs/manage-webhooks
 */
const gateway = (process.env.OPTIMIZELY_GRAPH_GATEWAY || 'https://cg.optimizely.com').replace(/\/+$/, '')
const appKey = process.env.OPTIMIZELY_GRAPH_APP_KEY
const secret = process.env.OPTIMIZELY_GRAPH_SECRET
const callbackKey = process.env.OPTIMIZELY_GRAPH_CALLBACK_APIKEY

const args = process.argv.slice(2)
const mode = args.includes('--list') ? 'list' : args.includes('--remove') ? 'remove' : 'register'
const target = args.find((a) => !a.startsWith('--'))

function fail(msg) {
  console.error(`✖ ${msg}`)
  process.exit(1)
}

if (!appKey || !secret) fail('OPTIMIZELY_GRAPH_APP_KEY and OPTIMIZELY_GRAPH_SECRET must be set.')
if (mode !== 'list') {
  if (!target) fail('Pass the webhook URL, e.g. https://<site>/api/graph-webhook')
  let u
  try {
    u = new URL(target)
  } catch {
    fail(`Not a URL: ${target}`)
  }
  if (u.protocol !== 'https:') fail('Graph can only call an https URL that is reachable from the internet.')
}
if (mode === 'register' && !callbackKey) {
  fail('OPTIMIZELY_GRAPH_CALLBACK_APIKEY must be set (generate one with: openssl rand -hex 24).')
}

const endpoint = `${gateway}/api/webhooks`
const auth = `Basic ${Buffer.from(`${appKey}:${secret}`).toString('base64')}`

async function call(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { Authorization: auth, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  if (!res.ok) fail(`${method} ${url} → ${res.status} ${text.slice(0, 300)}`)
  try {
    return text ? JSON.parse(text) : null
  } catch {
    return text
  }
}

const existing = await call('GET', endpoint)
const hooks = Array.isArray(existing) ? existing : []

if (mode === 'list') {
  if (!hooks.length) console.log('No webhooks registered for this Graph account.')
  for (const h of hooks) {
    console.log(`${h.id}  ${h.disabled ? '(disabled) ' : ''}${h.request?.method ?? ''} ${h.request?.url ?? ''}  topic=${JSON.stringify(h.topic ?? ['*.*'])}`)
  }
  process.exit(0)
}

const matching = hooks.filter((h) => h.request?.url === target).sort((a, b) => String(a.id).localeCompare(String(b.id)))

if (mode === 'remove') {
  if (!matching.length) {
    console.log(`Nothing registered for ${target}.`)
    process.exit(0)
  }
  for (const h of matching) await call('DELETE', `${endpoint}/${h.id}`)
  console.log(`✔ Removed ${matching.length} webhook(s) for ${target}.`)
  process.exit(0)
}

if (matching.length) {
  for (const h of matching.slice(0, -1)) await call('DELETE', `${endpoint}/${h.id}`)
  console.log(`✔ Already registered (${matching.at(-1).id}).${matching.length > 1 ? ` Removed ${matching.length - 1} duplicate(s).` : ''}`)
  console.log('  If you changed OPTIMIZELY_GRAPH_CALLBACK_APIKEY, run with --remove first, then register again.')
  process.exit(0)
}

const created = await call('POST', endpoint, {
  disabled: false,
  request: { url: target, method: 'post', headers: { 'x-api-key': callbackKey } },
  topic: ['doc.*', 'bulk.completed'],
  filters: [{ status: { eq: 'Published' } }],
})
console.log(`✔ Registered ${created?.id ?? ''} → ${target}`)
console.log('  Publish something in the CMS, then open the Live tab in the inspector.')
