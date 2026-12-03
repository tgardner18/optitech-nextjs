import { rotateVisitorId, setFxAttribute } from '@/lib/fx/browser-client'
import { trackSignIn } from '@/lib/commerce/track'
import type { DemoPersona } from '@/lib/commerce/personas'
import { demoEmail } from '@/lib/commerce/demo-id'

// Re-exported so existing imports keep working. They live in demo-id.ts so a form can use them
// without pulling the whole commerce tracker (which registers events as it loads) into the page.
export { demoEmail, getDemoId } from '@/lib/commerce/demo-id'

/**
 * Identify a signed-in demo persona to ODP and FX (browser only).
 *
 * ODP: zaius.customer() keyed by the persona's example.com email, plus-addressed
 * with a per-demo id (eleanor.marsh+k3f9a2@example.com). Every presenter and
 * browser shares the same three personas, so without the suffix their demos
 * would all pile into three ODP profiles. The id lives in localStorage, so a
 * profile builds up across one demo, and "Reset demo" (localStorage.clear)
 * starts the next one clean. The ODP web SDK's vuid joins the profile to the
 * fs_user_id the FX ODP manager identifies, so the server's
 * fetchQualifiedSegments() sees the persona's ODP segments.
 * FX: `loyalty_tier` goes on the browser user context (events carry it); the
 * server reads the same value from the ot_persona cookie for decide().
 *
 * loyalty_tier / home_city / home_country are custom ODP customer fields
 * (APP-006), listed in ODP_CUSTOMER_FIELDS and printed by `yarn fx:events`.
 */
export function identifyPersona(p: DemoPersona): void {
  if (typeof window === 'undefined') return
  try {
    window.zaius?.customer(
      { email: demoEmail(p.address.email) },
      {
        first_name:   p.address.firstName,
        last_name:    p.address.lastName,
        loyalty_tier: p.segment,
        home_city:    p.address.city,
        home_country: p.address.country,
      },
    )
  } catch { /* ODP not loaded */ }
  setFxAttribute('loyalty_tier', p.segment)
  trackSignIn(p.segment)
}

/**
 * Sign-out / switch shopper: start a fresh anonymous identity. Without this the
 * browser keeps its ODP vuid and FX user id, and the next sign-in would merge
 * both shoppers into one ODP profile. Bucketing re-rolls — a different shopper
 * is a different user.
 */
export function forgetPersona(): void {
  if (typeof window === 'undefined') return
  try { window.zaius?.anonymize?.() } catch { /* ODP not loaded */ }
  rotateVisitorId()
}
