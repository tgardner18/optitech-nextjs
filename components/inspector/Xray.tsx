'use client'

/**
 * "Behind the Page" DXP Inspector: x-ray overlay (client).
 *
 * Outlines every top-level CMS block on the page with its name and type. The page itself is never
 * restyled: CompositionRenderer leaves hidden marker spans (XrayMarker.tsx) only when the inspector
 * is on, and this draws boxes in a fixed, click-through layer above the page.
 *
 *   on   → every block outlined and labelled
 *   peek → every block, dashed and lighter: a preview while the pointer or keyboard focus is on the
 *          x-ray control, so you can see what turning it on does before you do it
 *   hl   → one block emphasised (hovering a row in the CMS tab), even when x-ray is off
 *   sel  → a block's label was clicked: a card beside it shows its template, style settings and contents
 */
import { useEffect, useState } from 'react'
import type { BlockMarker } from '@/lib/inspector/types'
import BlockDetail, { friendly } from './BlockDetail'
import { Ic } from './icons'

export interface XrayBox {
  key: string
  ix: string
  name: string
  type: string
  kids: number
  x: number
  y: number
  w: number
  h: number
}

/** Union of the visible elements between a marker and the next marker (or the end marker). */
function rectAfter(marker: Element): DOMRect | null {
  let top = Infinity, left = Infinity, right = -Infinity, bottom = -Infinity
  for (let el = marker.nextElementSibling; el && !el.matches('[data-dxi-block],[data-dxi-end]'); el = el.nextElementSibling) {
    if (el.classList.contains('ot-anchor')) continue
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) continue
    top = Math.min(top, r.top)
    left = Math.min(left, r.left)
    right = Math.max(right, r.right)
    bottom = Math.max(bottom, r.bottom)
  }
  return top === Infinity ? null : new DOMRect(left, top, right - left, bottom - top)
}

export function measureBlocks(): XrayBox[] {
  return [...document.querySelectorAll<HTMLElement>('[data-dxi-block]')].flatMap((m) => {
    const r = rectAfter(m)
    if (!r) return []
    const d = m.dataset
    return [{
      key: d.dxiBlock ?? '',
      ix: d.dxiIx ?? '',
      name: d.dxiName ?? 'Block',
      type: d.dxiType ?? '',
      kids: Number(d.dxiKids) || 0,
      x: r.left, y: r.top, w: r.width, h: r.height,
    }]
  })
}

/** True when this page has x-ray markers for this block key. */
export function hasBlock(key: string): boolean {
  return !!document.querySelector(`[data-dxi-block="${CSS.escape(key)}"]`)
}

/** Scroll the page so a block is in view (just below the top). */
export function scrollToBlock(key: string) {
  const m = document.querySelector(`[data-dxi-block="${CSS.escape(key)}"]`)
  const r = m && rectAfter(m)
  if (!r) return
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  window.scrollTo({ top: Math.max(0, window.scrollY + r.top - 96), behavior: reduce ? 'auto' : 'smooth' })
}

const CARD_W = 380

export default function Xray({
  on,
  peek = false,
  hl,
  blocks,
  sel,
  onSelect,
  cover,
}: {
  on: boolean
  peek?: boolean
  hl: string | null
  blocks: BlockMarker[]
  sel: string | null
  onSelect: (key: string | null) => void
  /** Which side of the screen the open drawer covers, and how much, so the card never opens underneath it. */
  cover: { side: 'left' | 'right'; width: number } | null
}) {
  const active = on || peek || !!hl || !!sel
  const [boxes, setBoxes] = useState<XrayBox[]>([])
  const [vh, setVh] = useState(0)
  const [vw, setVw] = useState(0)

  useEffect(() => {
    if (!active) return
    let frame = 0
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        setBoxes(measureBlocks())
        setVh(window.innerHeight)
        setVw(window.innerWidth)
      })
    }
    update()
    window.addEventListener('scroll', update, { passive: true, capture: true })
    window.addEventListener('resize', update)
    const ro = new ResizeObserver(update)
    ro.observe(document.body)
    // Lazy images, carousels and fonts can move blocks without resizing <body>.
    const safety = setInterval(update, 1200)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', update, { capture: true })
      window.removeEventListener('resize', update)
      ro.disconnect()
      clearInterval(safety)
    }
  }, [active])

  // Esc closes the card first; a second Esc does what it always did.
  useEffect(() => {
    if (!sel) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      onSelect(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [sel, onSelect])

  if (!active) return null
  const all = on || peek
  const shown = all ? boxes : boxes.filter((b) => b.key === hl || b.key === sel)
  const picked = sel ? boxes.find((b) => b.key === sel) : undefined
  const detail = sel ? blocks.find((b) => b.key === sel) : undefined

  let card: React.ReactNode = null
  if (picked && detail && vh > 0) {
    const labelY = Math.min(Math.max(picked.y, 8) - picked.y, Math.max(0, picked.h - 40))
    const lo = (cover?.side === 'left' ? cover.width + 24 : 0) + 12
    const hi = (cover?.side === 'right' ? vw - cover.width - 24 : vw) - 12
    const left = Math.max(lo, Math.min(picked.x + 12, hi - CARD_W))
    // Open below the label when there is room, otherwise above it, so the card is never squeezed.
    const labelTop = picked.y + labelY + 12
    const below = vh - (labelTop + 38) - 12
    const above = labelTop - 8 - 12
    const up = below < 300 && above > below
    const place = up ? { bottom: vh - labelTop + 8, maxHeight: Math.max(200, above) } : { top: Math.max(12, labelTop + 38), maxHeight: Math.max(200, below) }
    card = (
      <div className="xc" role="dialog" aria-label={`${detail.name}: how it is configured`} style={{ left, width: Math.min(CARD_W, hi - lo), ...place }}>
        <div className="xc-h">
          <i>{picked.ix}</i>
          <span className="xc-t">
            <b>{detail.name}</b>
            <span className="cap">{detail.type}</span>
          </span>
          <button type="button" className="xc-x" aria-label="Close details" onClick={() => onSelect(null)}><Ic n="close" /></button>
        </div>
        <div className="xc-b"><BlockDetail b={detail} compact /></div>
      </div>
    )
  }

  return (
    <div className={`dxi-xray${on ? ' on' : peek ? ' peek' : ''}`} aria-hidden={on || card ? undefined : 'true'}>
      {shown.map((b) => {
        // Keep the label on screen while you scroll through a tall block.
        const labelY = Math.min(Math.max(b.y, 8) - b.y, Math.max(0, b.h - 40))
        const offscreen = b.y + b.h < 0 || b.y > vh
        if (offscreen) return null
        const d = blocks.find((x) => x.key === b.key)
        const nSet = d?.settings?.length ?? 0
        return (
          <div
            key={b.key}
            className={`xb${hl === b.key || sel === b.key ? ' hl' : ''}${hl && hl !== b.key && sel !== b.key ? ' dim' : ''}`}
            style={{ transform: `translate(${b.x}px, ${b.y}px)`, width: b.w, height: b.h }}
          >
            <button
              type="button"
              className={`xl${sel === b.key ? ' sel' : ''}`}
              style={{ transform: `translateY(${labelY}px)` }}
              aria-pressed={sel === b.key}
              aria-label={`${b.name}, ${b.type}. Show how it is configured`}
              tabIndex={on ? 0 : -1}
              onClick={() => onSelect(sel === b.key ? null : b.key)}
            >
              <i>{b.ix}</i>
              <b>{b.name}</b>
              <span>{b.type}{b.kids ? ` · ${b.kids} inside` : ''}</span>
              {d?.template && <em>{friendly(d.template)}</em>}
              {nSet > 0 && <em className="n">{nSet} {nSet === 1 ? 'style' : 'styles'}</em>}
              <Ic n="info" />
            </button>
          </div>
        )
      })}
      {card}
    </div>
  )
}
