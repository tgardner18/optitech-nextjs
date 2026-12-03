/**
 * "Behind the Page" DXP Inspector: the visitor and every ID Data Platform can tie to them.
 * Solid nodes are IDs this browser really has; dashed nodes are ones it does not have yet.
 * Only IDs the page can observe are drawn (never profile attributes: that needs the private API).
 */
import type { OdpProbe } from '@/lib/inspector/types'
import { shortId } from '@/lib/inspector/summary'
import { Ic, type IconName } from './icons'
import { plain } from './ui'

interface IdNode { key: string; label: string; value: string; note: string; icon: IconName; ghost?: boolean }

export default function IdentityGraph({ odp, visitorId }: { odp: OdpProbe; visitorId: string | null }) {
  const identified = odp.identifiers.length > 0
  const known = odp.identifiers.slice(0, 2).map<IdNode>((i) => ({ key: i.key, label: plain(i.key).replace(/\bId\b/g, 'ID'), value: i.value, note: 'On this profile', icon: 'key' }))
  const nodes: (IdNode | null)[] = [
    { key: 'vuid', label: 'Anonymous ID', value: odp.vuid ? shortId(odp.vuid, 8, 4) : 'Starting\u2026', note: 'Set by the tracker', icon: 'odp', ghost: !odp.vuid },
    { key: 'vid', label: 'Visitor ID', value: shortId(visitorId, 6, 4), note: 'Shared with tests', icon: 'split', ghost: !visitorId },
    known[0] ?? { key: 'ghost', label: 'Email or customer ID', value: 'Not known yet', note: 'Signing in adds it', icon: 'key', ghost: true },
    known[1] ?? null,
  ]
  // Slot positions on the 100 x 100 line canvas: left column, then right column.
  const spots = [[38.5, 24], [38.5, 76], [61.5, 24], [61.5, 76]] as const

  return (
    <div className="idg" role="group" aria-label={identified ? 'This visitor is identified. IDs tied to the profile.' : 'This visitor is anonymous. IDs Data Platform has for them.'}>
      <svg className="idl" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <ellipse className="ring" cx="50" cy="50" rx="21" ry="30" />
        <ellipse className="ring" cx="50" cy="50" rx="38" ry="46" />
        {nodes.map((n, i) =>
          n ? (
            <line
              key={n.key}
              className={n.ghost ? 'ghost' : 'solid'}
              x1="50" y1="50" x2={spots[i][0]} y2={spots[i][1]}
              style={{ ['--i' as string]: i }}
            />
          ) : null,
        )}
      </svg>

      <div className="idc">
        <span className="you"><Ic n="person" /></span>
        <span className={`pill ${identified ? 'ok' : 'line'}`}>{identified ? 'Known' : 'Anonymous'}</span>
      </div>

      {nodes.map((n, i) =>
        n ? (
          <div key={n.key} className={`idn s${i}${n.ghost ? ' ghost' : ''}`}>
            <span className="idi"><Ic n={n.icon} /></span>
            <span className="it">
              <span className="il">{n.label}</span>
              <span className="iv mono">{n.value}</span>
              <span className="cap">{n.note}</span>
            </span>
          </div>
        ) : null,
      )}
    </div>
  )
}
