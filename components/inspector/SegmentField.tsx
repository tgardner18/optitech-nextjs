'use client'

/**
 * "Behind the Page" DXP Inspector: every real-time segment in the account as a field of dots, with
 * the ones this visitor is in lit up. It makes "a few of many" visible at a glance. A dot's place
 * carries no meaning (Data Platform gives names, not an order); the same segment always lights
 * the same dot. Hover or focus a chip to find its dot.
 */
import { useId, useMemo, useState } from 'react'
import { segmentField } from '@/lib/inspector/summary'
import { Ic } from './icons'

const STEP = 10
/** How many chips to show before "show all". */
const SHOW = 12

export default function SegmentField({ total, member, fxSegments }: { total: number; member: string[]; fxSegments: string[] | null }) {
  const f = useMemo(() => segmentField(total, member), [total, member])
  const pid = `dxi-dots-${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const [hot, setHot] = useState<string | null>(null)
  const [all, setAll] = useState(false)

  const w = f.cols * STEP
  const h = f.rows * STEP
  const fullRows = Math.floor(f.dots / f.cols)
  const rest = f.dots % f.cols
  const shown = all ? member : member.slice(0, SHOW)
  const usedByFx = new Set(fxSegments ?? [])

  return (
    <>
      <div className="sfwrap">
        <div className="sfnum">
          <b>{member.length.toLocaleString('en-US')}</b>
          <span>of {total.toLocaleString('en-US')} real-time segments {member.length === 1 ? 'is' : 'are'} lit for you</span>
        </div>
        <svg className="sfield" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${member.length} of ${total.toLocaleString('en-US')} real-time segments lit`}>
          <defs>
            <pattern id={pid} width={STEP} height={STEP} patternUnits="userSpaceOnUse">
              <circle cx={STEP / 2} cy={STEP / 2} r="1.9" />
            </pattern>
          </defs>
          <g className="base" fill={`url(#${pid})`}>
            {fullRows > 0 && <rect x="0" y="0" width={w} height={fullRows * STEP} />}
            {rest > 0 && <rect x="0" y={fullRows * STEP} width={rest * STEP} height={STEP} />}
          </g>
          {f.lit.map((l, i) => {
            const cx = ((l.index % f.cols) + 0.5) * STEP
            const cy = (Math.floor(l.index / f.cols) + 0.5) * STEP
            const on = hot === l.name
            return (
              <g key={l.name} className={`lit${on ? ' hot' : ''}`} style={{ ['--i' as string]: i }}>
                <circle className="halo" cx={cx} cy={cy} r={on ? 17 : 12} />
                <circle className="dot" cx={cx} cy={cy} r={on ? 7 : 5.6} />
              </g>
            )
          })}
        </svg>
      </div>

      {member.length > 0 ? (
        <div className="chips">
          {shown.map((n) => (
            <button
              key={n}
              type="button"
              className={`pill ok seg${hot === n ? ' hot' : ''}`}
              onMouseEnter={() => setHot(n)}
              onMouseLeave={() => setHot(null)}
              onFocus={() => setHot(n)}
              onBlur={() => setHot(null)}
              title={usedByFx.has(n) ? 'Also used by a Feature Experimentation audience' : undefined}
            >
              {usedByFx.has(n) && <Ic n="split" />}
              {n}
            </button>
          ))}
          {member.length > SHOW && (
            <button type="button" className="pill line" onClick={() => setAll((v) => !v)}>
              {all ? 'Show fewer' : `Show all ${member.length}`}
            </button>
          )}
        </div>
      ) : (
        <p className="plainp sfnone">Do something a segment counts, like viewing a page it asks for, then check again.</p>
      )}
      {usedByFx.size > 0 && member.some((n) => usedByFx.has(n)) && (
        <p className="cap segcap">Chips with the split icon are also used by this project&apos;s Feature Experimentation audiences.</p>
      )}
      {f.perDot > 1 && <p className="cap segcap">Each dot stands for about {f.perDot} segments.</p>}
    </>
  )
}
