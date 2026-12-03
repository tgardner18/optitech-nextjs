/**
 * Forms → Data Platform.
 *
 * When a visitor submits a form on one of these demo sites, tell ODP who they are (if they gave an
 * email) and that a form was submitted. In the inspector's ODP tab the visitor flips from
 * "anonymous" to "identified" and a `web_form` event appears in the timeline.
 *
 *   zaius.customer({ email }, { first_name, last_name, phone })   only when an email was entered
 *   zaius.event('web_form', { action: 'submission', form_name })  always; carries no field values
 *
 * `web_form` / `submission` is the event type and action Optimizely's own CMS-forms-to-ODP guide
 * uses. ODP adds the visitor's cookie ID (vuid) to both calls, which is what joins the earlier
 * anonymous page views to the person.
 *
 * Forms are authored in the CMS, so there is no fixed field list. A field is recognised by, in
 * order: its autocomplete hint (email, given-name, family-name, name, tel), its submission name,
 * then its visible label. Anything else is ignored: nothing outside email, first name, last name
 * and phone is ever sent, because other fields would need custom fields created in ODP first.
 * Passwords and files are never read.
 *
 * Demo-only behavior: the email is plus-addressed with this browser's demo id
 * (ada@acme.com becomes ada+k3f9a2@acme.com) so one presenter's demos do not pile into one
 * profile. See lib/commerce/demo-id.ts. It still reaches the same inbox.
 */
import { demoEmail } from '@/lib/commerce/demo-id'

export interface FormEntry {
  /** The control's `name` (an author-set SubmissionFieldName, or the node key when none is set). */
  name: string
  /** Visible label, without the required asterisk. */
  label?: string
  /** The control's autocomplete attribute. */
  autocomplete?: string
  value: string
}

export interface FormIdentity {
  email: string | null
  attributes: { first_name?: string; last_name?: string; phone?: string }
}

type Kind = 'email' | 'first' | 'last' | 'full' | 'phone'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MAX = 100

const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

function byAutocomplete(ac: string | undefined): Kind | null {
  for (const t of (ac ?? '').toLowerCase().split(/\s+/)) {
    if (t === 'email') return 'email'
    if (t === 'given-name') return 'first'
    if (t === 'family-name') return 'last'
    if (t === 'name') return 'full'
    if (t === 'tel' || t === 'tel-national') return 'phone'
  }
  return null
}

function byName(raw: string): Kind | null {
  const n = flat(raw)
  if (!n) return null
  if (n.includes('email')) return 'email'
  if (n.endsWith('firstname') || n === 'fname' || n === 'givenname' || n === 'forename') return 'first'
  if (n.endsWith('lastname') || n === 'lname' || n === 'surname' || n === 'familyname') return 'last'
  if (n === 'name' || n === 'fullname' || n === 'yourname' || n === 'contactname') return 'full'
  if (n === 'tel' || n === 'cell' || n === 'mobile' || n.endsWith('phone') || n.endsWith('phonenumber') || n.endsWith('mobilenumber')) return 'phone'
  return null
}

function byLabel(raw: string | undefined): Kind | null {
  const l = (raw ?? '').toLowerCase().replace(/\*/g, '').trim()
  if (!l) return null
  if (/\be-?mail\b/.test(l)) return 'email'
  if (/\b(first|given)\s*name\b|\bforename\b/.test(l)) return 'first'
  if (/\b(last|family)\s*name\b|\bsurname\b/.test(l)) return 'last'
  if (/\b(phone|mobile|cell|telephone)\b/.test(l)) return 'phone'
  // "Name", "Full name", "Your name", optionally followed by a parenthetical. Not "Company name".
  if (/^(your |full |contact )?name\s*(\([^)]*\))?$/.test(l)) return 'full'
  return null
}

/** Picks the email, name and phone out of whatever the form collected. */
export function identityFromEntries(entries: FormEntry[]): FormIdentity {
  let email: string | null = null
  let first: string | undefined
  let last: string | undefined
  let full: string | undefined
  let phone: string | undefined

  for (const e of entries) {
    const v = e.value.trim().slice(0, MAX)
    if (!v) continue
    const kind = byAutocomplete(e.autocomplete) ?? byName(e.name) ?? byLabel(e.label)
    if (kind === 'email') { if (!email && EMAIL.test(v)) email = v }
    else if (kind === 'first') first ??= v
    else if (kind === 'last') last ??= v
    else if (kind === 'full') full ??= v
    else if (kind === 'phone') { if (!phone && (v.match(/\d/g)?.length ?? 0) >= 7) phone = v }
  }

  // No field was recognised as the email: take the first one whose whole value is an email address.
  if (!email) email = entries.map((e) => e.value.trim()).find((v) => EMAIL.test(v) && v.length <= MAX) ?? null

  // Only a single "Full name" field: split it at the first space.
  if (!first && !last && full) {
    const [f, ...rest] = full.split(/\s+/)
    first = f
    last = rest.join(' ') || undefined
  }

  const attributes: FormIdentity['attributes'] = {}
  if (first) attributes.first_name = first
  if (last) attributes.last_name = last
  if (phone) attributes.phone = phone
  return { email, attributes }
}

/**
 * Reads what a rendered form collected. Only inside a `[data-part="field"]` wrapper, and never
 * passwords, files, buttons or hidden inputs. Unchecked boxes and radios are skipped.
 */
export function readFormEntries(form: HTMLFormElement): FormEntry[] {
  const out: FormEntry[] = []
  form.querySelectorAll<HTMLElement>('[data-part="field"]').forEach((field) => {
    const label = (field.querySelector('[data-part="label"]')?.textContent ?? '').replace(/\s*\*\s*$/, '').trim()
    field.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input, select, textarea').forEach((el) => {
      const type = (el as HTMLInputElement).type
      if (['password', 'file', 'hidden', 'submit', 'reset', 'button', 'image'].includes(type)) return
      if ((type === 'checkbox' || type === 'radio') && !(el as HTMLInputElement).checked) return
      out.push({ name: el.name, label, autocomplete: el.getAttribute('autocomplete') ?? undefined, value: el.value })
    })
  })
  return out
}

interface Zaius { customer: (ids: Record<string, unknown>, attrs?: Record<string, unknown>) => void; event: (name: string, data?: Record<string, unknown>) => void }

/**
 * Sends the identity (when there is an email) and the submission event to ODP. Does nothing when ODP
 * is not on the page. Never throws: a tracking problem must not turn a good submit into an error.
 * Returns what it identified, or null when ODP is absent.
 */
export function sendFormToOdp(
  entries: FormEntry[],
  formName: string,
  opts: { zaius?: Zaius; mapEmail?: (email: string) => string } = {},
): FormIdentity | null {
  const z = opts.zaius ?? (typeof window === 'undefined' ? undefined : window.zaius)
  if (!z) return null
  const id = identityFromEntries(entries)
  try {
    // Identify first so the submission event lands on the identified profile.
    if (id.email) z.customer({ email: (opts.mapEmail ?? demoEmail)(id.email) }, id.attributes)
    z.event('web_form', { action: 'submission', form_name: formName.trim().slice(0, MAX) || 'Form' })
  } catch {
    /* ODP threw: the form itself already succeeded */
  }
  return id
}
