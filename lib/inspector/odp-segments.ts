/**
 * "Behind the Page" DXP Inspector: which real-time segments is this visitor in?
 *
 * Asks Data Platform directly, from the browser, using the same public tracker ID the page's own
 * tracker already uses (no private key, no Feature Experimentation needed):
 *
 *   1. list every real-time audience in the account      { audiences { edges { node { name } } } }
 *   2. ask which of them this visitor is in              { customer(vuid) { audiences(subset: [...]) } }
 *
 * Step 2 needs the full list from step 1 because the `subset` argument is a filter: ODP only
 * reports membership for the names you ask about. (Feature Experimentation's own lookup passes
 * only the segments its audiences use, which is why it cannot show the full picture.)
 *
 * Docs: https://docs.optimizely.com/data-platform/docs/realtimesegments-querying-real-time-segments
 * Pure functions plus an injectable fetch so everything here is testable without a network.
 */
import type { OdpSegmentsState } from './types'

export interface OdpAccess { key: string; host: string }

const DEFAULT_HOST = 'https://api.zaius.com'
/** How many names go in one `subset` argument. One call handled 1,266; this keeps big accounts bounded. */
export const CHUNK = 600
const LIST_TTL_MS = 10 * 60_000
const VUID = /^[0-9a-f]{32}$/i

/**
 * Finds the tracker ID and API host this page's own Data Platform tracker uses, from the resource
 * names the browser recorded: `.../v2/<TRACKER_ID>/zaius-min.js` and `https://<host>/v2/zaius.gif`.
 * Defaults to the US host until a tracker request shows a regional one.
 */
export function findOdpAccess(resourceNames: string[]): OdpAccess | null {
  let key: string | null = null
  let host: string | null = null
  for (const name of resourceNames) {
    if (!key) key = name.match(/\/v[23]\/([A-Za-z0-9_-]{15,})\/zaius-min\.js/)?.[1] ?? null
    if (!host) {
      try {
        const u = new URL(name)
        if (/\/zaius\.gif$/.test(u.pathname) && /(^|\.)(zaius\.com|odp\.optimizely\.com)$/.test(u.hostname)) host = `${u.protocol}//${u.host}`
      } catch {
        /* not a URL */
      }
    }
  }
  return key ? { key, host: host ?? DEFAULT_HOST } : null
}

export const LIST_QUERY = '{ audiences { edges { node { name } } } }'

/** The vuid must already be validated (hex only), so it is safe to inline. Names are JSON-escaped. */
export function memberQuery(vuid: string, names: string[]): string {
  return `{ customer(vuid: ${JSON.stringify(vuid)}) { audiences(subset: ${JSON.stringify(names)}) { edges { node { name } } } } }`
}

function edgeNames(conn: unknown): string[] | null {
  const edges = (conn as { edges?: unknown } | null | undefined)?.edges
  if (!Array.isArray(edges)) return null
  return edges.flatMap((e) => {
    const n = (e as { node?: { name?: unknown } } | null)?.node?.name
    return typeof n === 'string' ? [n] : []
  })
}

export const parseAudienceList = (json: unknown): string[] | null =>
  edgeNames((json as { data?: { audiences?: unknown } } | null)?.data?.audiences)

/** A visitor ODP has not created a profile for yet comes back as `customer: null`: in no segments. */
export function parseMembership(json: unknown): string[] | null {
  const data = (json as { data?: { customer?: { audiences?: unknown } | null } } | null)?.data
  if (!data) return null
  if (data.customer === null) return []
  return edgeNames(data.customer?.audiences)
}

export const chunk = <T,>(xs: T[], size: number): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size))
  return out
}

export type FetchLike = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>

export interface KeyValueCache { get(k: string): string | null; set(k: string, v: string): void }

type Posted = { json: unknown } | { fail: Extract<OdpSegmentsState, { state: 'err' }>['reason'] }

export async function fetchOdpSegments(o: {
  access: OdpAccess
  vuid: string
  fetchFn: FetchLike
  cache?: KeyValueCache
  now?: () => number
}): Promise<OdpSegmentsState> {
  const { access, fetchFn, cache } = o
  const now = o.now ?? Date.now
  const vuid = o.vuid.replaceAll('-', '')
  const err = (reason: Extract<OdpSegmentsState, { state: 'err' }>['reason']): OdpSegmentsState => ({ state: 'err', reason, at: now() })
  if (!VUID.test(vuid)) return err('shape')

  const url = `${access.host}/v3/graphql`
  const headers = { 'content-type': 'application/json', 'x-api-key': access.key }
  const post = async (query: string): Promise<Posted> => {
    let res: Awaited<ReturnType<FetchLike>>
    try {
      res = await fetchFn(url, { method: 'POST', headers, body: JSON.stringify({ query }) })
    } catch {
      return { fail: 'network' }
    }
    if (res.status === 401 || res.status === 403) return { fail: 'auth' }
    if (!res.ok) return { fail: 'network' }
    try {
      return { json: await res.json() }
    } catch {
      return { fail: 'shape' }
    }
  }

  // 1. every real-time audience in the account (cached: it rarely changes)
  const cacheKey = `dxi:odp-audiences:${access.host}:${access.key.slice(0, 6)}`
  let names: string[] | null = null
  try {
    const hit = JSON.parse(cache?.get(cacheKey) ?? 'null') as { at: number; names: string[] } | null
    if (hit && Array.isArray(hit.names) && now() - hit.at < LIST_TTL_MS) names = hit.names
  } catch {
    /* bad cache entry: refetch */
  }
  if (!names) {
    const listed = await post(LIST_QUERY)
    if ('fail' in listed) return err(listed.fail)
    names = parseAudienceList(listed.json)
    if (!names) return err('shape')
    try {
      cache?.set(cacheKey, JSON.stringify({ at: now(), names }))
    } catch {
      /* storage full or blocked: carry on without the cache */
    }
  }
  if (names.length === 0) return { state: 'ok', member: [], total: 0, at: now() }

  // 2. which of them is this visitor in
  const results = await Promise.all(chunk(names, CHUNK).map((c) => post(memberQuery(vuid, c))))
  const member = new Set<string>()
  for (const r of results) {
    if ('fail' in r) return err(r.fail)
    const got = parseMembership(r.json)
    if (!got) return err('shape')
    got.forEach((n) => member.add(n))
  }
  return { state: 'ok', member: [...member].sort((a, b) => a.localeCompare(b)), total: names.length, at: now() }
}
