/**
 * "Behind the Page" DXP Inspector: Graph client instrumentation (server only).
 *
 * Every high-level SDK call (getContentByPath, getItems, getPreviewContent, ...) ends in
 * GraphClient.request(), and the site's own queries call it directly. Wrapping that one method on
 * the singleton client times and records all of them, with no change to any caller.
 *
 * The wrapper is transparent: same arguments, same return value, same errors. Recording failures
 * are swallowed so the inspector can never break a page.
 */
import { getCollector } from './collector'

const PATCHED = Symbol.for('dxp.inspector.graph.patched')

type RequestFn = (query: string, variables?: unknown, previewToken?: string, cache?: boolean, ...rest: unknown[]) => Promise<unknown>

export function instrumentGraphClient<T extends object>(client: T): T {
  const target = client as unknown as { request?: RequestFn; [PATCHED]?: boolean }
  if (target[PATCHED] || typeof target.request !== 'function') return client

  const original = target.request.bind(client)
  target.request = async (query, variables, previewToken, cache, ...rest) => {
    let end: ((r: { ok: boolean; response?: unknown; error?: string }) => void) | null = null
    try {
      // The SDK defaults `cache` to true when it is not passed.
      end = getCollector().beginGraph(String(query), variables, cache !== false)
    } catch {
      /* never let recording break the request */
    }
    try {
      const response = await original(query, variables, previewToken, cache, ...rest)
      end?.({ ok: true, response })
      return response
    } catch (err) {
      end?.({ ok: false, error: err instanceof Error ? err.message : String(err) })
      throw err
    }
  }
  target[PATCHED] = true
  return client
}
