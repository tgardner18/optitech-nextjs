import { test } from 'node:test'
import assert from 'node:assert/strict'
import { identityFromEntries, readFormEntries, sendFormToOdp, type FormEntry } from '../lib/forms/odp'
import { demoEmail } from '../lib/commerce/demo-id'

const e = (value: string, over: Partial<FormEntry> = {}): FormEntry => ({ name: '', value, ...over })

// ── Recognising fields ───────────────────────────────────────────────────────────────────────────

test('autocomplete hints win over name and label', () => {
  const id = identityFromEntries([
    e('ada@acme.com', { name: 'q1', label: 'Reach you at', autocomplete: 'email' }),
    e('Ada', { name: 'q2', label: 'Nickname', autocomplete: 'given-name' }),
    e('Lovelace', { name: 'q3', label: 'Other', autocomplete: 'section-a family-name' }),
    e('+1 555 010 0199', { name: 'q4', label: 'Other', autocomplete: 'tel' }),
  ])
  assert.deepEqual(id, { email: 'ada@acme.com', attributes: { first_name: 'Ada', last_name: 'Lovelace', phone: '+1 555 010 0199' } })
})

test('CMS forms with no SubmissionFieldName (names are node keys) are found by label', () => {
  const id = identityFromEntries([
    e('Ada', { name: 'f3a91c0de7b24f6a', label: 'First name' }),
    e('Lovelace', { name: '8c4b2f0ef05c3aa1', label: 'Last name' }),
    e('ada@acme.com', { name: '0d51aa72b3c94e18', label: 'Work email' }),
    e('555-010-0199', { name: '77aa11bb22cc33dd', label: 'Mobile phone' }),
  ])
  assert.equal(id.email, 'ada@acme.com')
  assert.deepEqual(id.attributes, { first_name: 'Ada', last_name: 'Lovelace', phone: '555-010-0199' })
})

test('submission names are matched however they are written', () => {
  for (const name of ['email', 'Email_Address', 'work-email', 'contactEmail', 'E-mail']) {
    assert.equal(identityFromEntries([e('a@b.co', { name })]).email, 'a@b.co', name)
  }
  assert.equal(identityFromEntries([e('Ada', { name: 'first_name' }), e('L', { name: 'lastName' })]).attributes.first_name, 'Ada')
  assert.equal(identityFromEntries([e('L', { name: 'lastName' })]).attributes.last_name, 'L')
  assert.equal(identityFromEntries([e('5550100199', { name: 'work_phone' })]).attributes.phone, '5550100199')
})

test('a single full-name field is split at the first space, and company names are not names', () => {
  assert.deepEqual(identityFromEntries([e('Ada King Lovelace', { name: 'name' })]).attributes, { first_name: 'Ada', last_name: 'King Lovelace' })
  assert.deepEqual(identityFromEntries([e('Ada', { name: 'x', label: 'Full name (single-line text)' })]).attributes, { first_name: 'Ada' })
  assert.deepEqual(identityFromEntries([e('Acme', { name: 'company', label: 'Company name' })]).attributes, {})
  assert.deepEqual(identityFromEntries([e('Acme', { name: 'x', label: 'Name of your company' })]).attributes, {})
  // explicit first/last beat a full-name field
  assert.deepEqual(identityFromEntries([e('Ada L', { name: 'name' }), e('Grace', { name: 'first_name' })]).attributes, { first_name: 'Grace' })
})

test('only email, name and phone are ever picked: company, notes and the rest are ignored', () => {
  const id = identityFromEntries([
    e('Acme', { name: 'company', autocomplete: 'organization' }),
    e('We need help with SSO', { name: 'notes', label: 'What are you hoping to solve?' }),
    e('7', { name: 'teamSize', label: 'Team size' }),
    e('https://acme.com', { name: 'website' }),
  ])
  assert.deepEqual(id, { email: null, attributes: {} })
})

// ── Email edge cases ─────────────────────────────────────────────────────────────────────────────

test('an invalid value in an email field is skipped, and a later valid one is used', () => {
  assert.equal(identityFromEntries([e('not an email', { name: 'email' })]).email, null)
  assert.equal(identityFromEntries([e('on', { name: 'emailOptIn' }), e('ada@acme.com', { name: 'email' })]).email, 'ada@acme.com')
  assert.equal(identityFromEntries([e('ada@acme', { name: 'email' })]).email, null)
})

test('with no recognised email field, a field whose whole value is an email is used, a message that mentions one is not', () => {
  assert.equal(identityFromEntries([e('ada@acme.com', { name: 'a1b2c3' })]).email, 'ada@acme.com')
  assert.equal(identityFromEntries([e('please write to ada@acme.com about SSO', { name: 'notes' })]).email, null)
})

test('values are trimmed, empties ignored, and long values clipped', () => {
  assert.equal(identityFromEntries([e('  ada@acme.com  ', { name: 'email' })]).email, 'ada@acme.com')
  assert.deepEqual(identityFromEntries([e('   ', { name: 'first_name' })]).attributes, {})
  assert.equal(identityFromEntries([e('A'.repeat(400), { name: 'first_name' })]).attributes.first_name?.length, 100)
})

test('a phone needs at least seven digits', () => {
  assert.equal(identityFromEntries([e('12345', { name: 'phone' })]).attributes.phone, undefined)
  assert.equal(identityFromEntries([e('(555) 010-0199', { name: 'phone' })]).attributes.phone, '(555) 010-0199')
})

// ── Sending ──────────────────────────────────────────────────────────────────────────────────────

function fakeZaius() {
  const calls: { m: string; a: unknown[] }[] = []
  return { calls, z: { customer: (...a: unknown[]) => { calls.push({ m: 'customer', a }) }, event: (...a: unknown[]) => { calls.push({ m: 'event', a }) } } as never }
}
const entries: FormEntry[] = [
  e('Ada', { name: 'first_name' }), e('Lovelace', { name: 'last_name' }), e('ada@acme.com', { name: 'email' }),
  e('I would like a demo of SSO', { name: 'notes', label: 'Notes' }),
]

test('sendFormToOdp identifies first, then sends one submission event with no field values', () => {
  const { calls, z } = fakeZaius()
  sendFormToOdp(entries, 'Contact us', { zaius: z, mapEmail: (m) => m.replace('@', '+k3f9a2@') })
  assert.deepEqual(calls, [
    { m: 'customer', a: [{ email: 'ada+k3f9a2@acme.com' }, { first_name: 'Ada', last_name: 'Lovelace' }] },
    { m: 'event', a: ['web_form', { action: 'submission', form_name: 'Contact us' }] },
  ])
  assert.ok(!JSON.stringify(calls).includes('SSO'))
})

test('sendFormToOdp: no email means no customer call, but the submission is still recorded', () => {
  const { calls, z } = fakeZaius()
  const id = sendFormToOdp([e('Ada', { name: 'first_name' })], 'Newsletter', { zaius: z })
  assert.deepEqual(calls.map((c) => c.m), ['event'])
  assert.equal(id?.email, null)
})

test('sendFormToOdp: the default email mapping plus-addresses with the demo id', () => {
  const { calls, z } = fakeZaius()
  sendFormToOdp(entries, 'Contact us', { zaius: z })
  const sent = (calls[0].a[0] as { email: string }).email
  assert.match(sent, /^ada\+[a-z0-9]{6}@acme\.com$/)
  assert.equal(demoEmail('ada@acme.com', 'k3f9a2'), 'ada+k3f9a2@acme.com')
})

test('sendFormToOdp: a blank form name falls back to "Form"', () => {
  const { calls, z } = fakeZaius()
  sendFormToOdp(entries, '   ', { zaius: z })
  assert.deepEqual(calls[1].a, ['web_form', { action: 'submission', form_name: 'Form' }])
})

test('sendFormToOdp does nothing without ODP, and never throws when ODP does', () => {
  assert.equal(sendFormToOdp(entries, 'Contact us'), null)
  const boom = { customer: () => { throw new Error('boom') }, event: () => { throw new Error('boom') } } as never
  assert.doesNotThrow(() => sendFormToOdp(entries, 'Contact us', { zaius: boom }))
})

// ── Reading a rendered form ──────────────────────────────────────────────────────────────────────

type Ctl = { type: string; name: string; value: string; checked?: boolean; getAttribute: (n: string) => string | null }
const ctl = (type: string, name: string, value: string, extra: Partial<Ctl> & { ac?: string } = {}): Ctl =>
  ({ type, name, value, checked: extra.checked, getAttribute: (n) => (n === 'autocomplete' ? extra.ac ?? null : null) })
const field = (label: string | null, controls: Ctl[]) => ({
  querySelector: () => (label === null ? null : { textContent: `${label} *` }),
  querySelectorAll: () => controls,
})
const form = (fields: ReturnType<typeof field>[]) => ({ querySelectorAll: () => fields }) as unknown as HTMLFormElement

test('readFormEntries reads labels and autocomplete, and leaves out passwords, files, hidden and unchecked boxes', () => {
  const out = readFormEntries(form([
    field('Work email', [ctl('text', 'email', 'ada@acme.com', { ac: 'email' })]),
    field('Password', [ctl('password', 'pw', 'hunter2')]),
    field('Resume', [ctl('file', 'cv', 'cv.pdf')]),
    field(null, [ctl('hidden', 'csrf', 'abc')]),
    field('Sign me up', [ctl('checkbox', 'optin', 'on', { checked: false })]),
    field('Contact me', [ctl('checkbox', 'contact', 'yes', { checked: true })]),
  ]))
  assert.deepEqual(out, [
    { name: 'email', label: 'Work email', autocomplete: 'email', value: 'ada@acme.com' },
    { name: 'contact', label: 'Contact me', autocomplete: undefined, value: 'yes' },
  ])
  assert.ok(!JSON.stringify(out).includes('hunter2'))
})
