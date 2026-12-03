/**
 * The per-demo id that keeps one demo's ODP profiles apart from the next.
 *
 * Every presenter and browser shares the same demo personas, and presenters often type the same
 * email into a form, so without a suffix every demo would pile into the same few ODP profiles.
 * The id lives in localStorage: a profile builds up across one demo, and "Reset demo"
 * (localStorage.clear) starts the next one clean. Browser only.
 */
const DEMO_ID_KEY = 'ot_demo_id'
const DEMO_ID = /^[a-z0-9]{6}$/

let memoryDemoId: string | null = null

/** This browser's demo id (6 chars), created on first use. */
export function getDemoId(): string {
  try {
    const stored = window.localStorage.getItem(DEMO_ID_KEY)
    if (stored && DEMO_ID.test(stored)) return stored
  } catch { /* storage blocked — fall back to memory */ }
  memoryDemoId ??= Math.random().toString(36).slice(2, 8).padEnd(6, '0')
  try { window.localStorage.setItem(DEMO_ID_KEY, memoryDemoId) } catch { /* ignore */ }
  return memoryDemoId
}

/** `name@example.com` → `name+<demoId>@example.com` (the ODP identifier only). */
export function demoEmail(email: string, demoId = getDemoId()): string {
  const at = email.indexOf('@')
  return at > 0 ? `${email.slice(0, at)}+${demoId}${email.slice(at)}` : email
}
