/**
 * "Behind the Page" DXP Inspector: server entry.
 *
 * Mounted once in the root layout inside <Suspense>. Does nothing (returns null, no waiting) unless
 * the gate is open (see lib/inspector/gate.ts). When it is, it waits for the page to finish
 * building, snapshots what the request-scoped collector saw, and hands plain data to the client
 * drawer. Because it is inside Suspense it streams in last and never delays the page itself.
 */
import { cookies, headers } from 'next/headers'
import { ACQ_COOKIE, parseAcquisition } from '@/lib/acquisition'
import { getCollector } from '@/lib/inspector/collector'
import { inspectorEnabled } from '@/lib/inspector/gate'
import type { InspectorBootstrap, ThemeInfo } from '@/lib/inspector/types'
import Inspector from './Inspector'

const USER_ID_COOKIE = 'optimizely_user_id'

const COLOUR_FIELDS: [label: string, field: string][] = [
  ['Brand', 'colorBrand'],
  ['Accent', 'colorAccent'],
  ['Canvas', 'colorCanvas'],
  ['Surface', 'colorSurface'],
  ['Text', 'colorFg'],
]

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

function themeInfo(raw: unknown): ThemeInfo | null {
  if (!raw || typeof raw !== 'object') return null
  const s = raw as Record<string, unknown>
  const meta = (s._metadata && typeof s._metadata === 'object' ? s._metadata : {}) as Record<string, unknown>
  return {
    key: text(meta.key),
    siteName: text(s.siteName),
    colors: COLOUR_FIELDS.flatMap(([label, field]) => {
      const value = text(s[field])
      return value ? [{ label, value }] : []
    }),
    primaryFont: text(s.primaryFont),
    cornerStyle: text(s.cornerStyle),
    motion: text(s.motionIntensity),
    navbar: text(s.navbarStyle),
    mode: text(s.defaultMode),
  }
}

export default async function InspectorRoot({
  settings,
  locale,
  fx,
  web,
  odp,
}: {
  /** The matched OT_ThemeManager record (or null). */
  settings: unknown
  locale: string
  /** Which products have a key configured on this site. */
  fx: boolean
  web: boolean
  odp: boolean
}) {
  if (!(await inspectorEnabled())) return null

  const collector = getCollector()
  await collector.settle()

  const [h, jar] = await Promise.all([headers(), cookies()])
  const snapshot = collector.snapshot({
    path: h.get('x-internal-path') ?? '/',
    host: h.get('host') ?? '',
    locale,
  })

  const acq = parseAcquisition(jar.get(ACQ_COOKIE)?.value)
  const bootstrap: InspectorBootstrap = {
    connections: { fx: fx ? 'on' : 'off', web: web ? 'on' : 'off', odp: odp ? 'on' : 'off' },
    theme: themeInfo(settings),
    identity: {
      visitorId: jar.get(USER_ID_COOKIE)?.value ?? null,
      acquisition: acq ? [acq.source, acq.medium].filter(Boolean).join(' / ') : null,
    },
  }

  return <Inspector snapshot={snapshot} bootstrap={bootstrap} />
}
