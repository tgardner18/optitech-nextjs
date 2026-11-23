'use client'

/**
 * "Behind the Page" DXP Inspector: what an editor configured on one block or section.
 *
 * Shared by the x-ray card (click a label on the page) and the CMS tab (expand a row), so both say
 * the same thing: what it is, which display template styles it, the style choices an editor made,
 * and what is nested inside. Everything is plain text from the CMS; nothing is evaluated.
 */
import type { BlockMarker } from '@/lib/inspector/types'
import { formatUtc } from '@/lib/inspector/summary'
import { Ic } from './icons'
import { plain } from './ui'

/** "OT_HeroBlock" → "Hero Block"; template keys read the same way. */
export const friendly = (s: string) => s.replace(/^OT_/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim()

function Settings({ items }: { items: { key: string; value: string }[] }) {
  return (
    <ul className="bset">
      {items.map((s) => (
        <li key={s.key}>
          <span className="k">{plain(s.key)}</span>
          <span className="v">{plain(s.value)}</span>
        </li>
      ))}
    </ul>
  )
}

export default function BlockDetail({ b, compact = false }: { b: BlockMarker; compact?: boolean }) {
  const settings = b.settings ?? []
  const inside = b.inside ?? []
  const section = b.kind === 'section'
  return (
    <div className={`bdet${compact ? ' compact' : ''}`}>
      <dl className="bfacts">
        <div>
          <dt>Kind</dt>
          <dd>{section ? 'Section (layout structure)' : 'Block (content item)'}</dd>
        </div>
        <div>
          <dt>Type</dt>
          <dd className="mono">{b.type}</dd>
        </div>
        <div>
          <dt>Template</dt>
          <dd>{b.template ? <>{friendly(b.template)} <span className="cap">{b.template}</span></> : <span className="notrec">None, uses its defaults</span>}</dd>
        </div>
        {b.layout && (
          <div>
            <dt>Layout</dt>
            <dd>{plain(b.layout)}</dd>
          </div>
        )}
        {b.content?.modified && (
          <div>
            <dt>Edited</dt>
            <dd>
              {formatUtc(b.content.modified)}
              {b.content.version ? <span className="cap"> v{b.content.version}</span> : null}
              {b.content.status ? <span className="cap"> {b.content.status}</span> : null}
            </dd>
          </div>
        )}
      </dl>

      <div className="bsec">
        <div className="bh">Style settings<span className="cap">{settings.length ? `${settings.length} chosen by an editor` : ''}</span></div>
        {settings.length ? <Settings items={settings} /> : <p className="bnone">No style choices made here. The template&apos;s defaults apply.</p>}
      </div>

      {inside.length > 0 && (
        <div className="bsec">
          <div className="bh">Inside<span className="cap">{inside.length >= 24 ? '24+ items' : `${inside.length} ${inside.length === 1 ? 'item' : 'items'}`}</span></div>
          <ul className="bin">
            {inside.map((c, i) => (
              <li key={i} style={{ ['--d' as string]: Math.min(c.depth - 1, 3) }}>
                <Ic n={c.kind === 'section' ? 'layers' : 'cms'} />
                <span className="bn">
                  <b>{c.name}</b>
                  <span className="cap">{c.type === '_Component' ? 'Layout structure' : c.type}{c.template ? ` · ${friendly(c.template)}` : ''}</span>
                  {c.settings.length > 0 && <Settings items={c.settings} />}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
