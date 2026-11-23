/**
 * "Behind the Page" DXP Inspector icons: one inline sprite, referenced with <use>.
 * Material-Rounded-style line icons from the approved mockup. Ids are prefixed dxi- so they can
 * never collide with anything else on the page.
 */
const ICONS: Record<string, string> = {
  story: '<path d="M3.5 6c2.6-1.2 5.4-1.2 8.5.8 3.1-2 5.9-2 8.5-.8v12.5c-2.6-1.2-5.4-1.2-8.5.8-3.1-2-5.9-2-8.5-.8z"/><path d="M12 6.8v12.5"/>',
  cms: '<rect x="3.5" y="4" width="17" height="16" rx="3"/><path d="M3.5 9.5h17M10 9.5V20"/>',
  graph: '<circle cx="12" cy="12" r="2.4"/><circle cx="5" cy="5.5" r="1.9"/><circle cx="19" cy="5.5" r="1.9"/><circle cx="5" cy="18.5" r="1.9"/><circle cx="19" cy="18.5" r="1.9"/><path d="M6.4 6.9l3.9 3.5M17.6 6.9l-3.9 3.5M6.4 17.1l3.9-3.5M17.6 17.1l-3.9-3.5"/>',
  split: '<circle cx="6.5" cy="5" r="2"/><circle cx="6.5" cy="19" r="2"/><circle cx="17.5" cy="6" r="2"/><path d="M6.5 7v10M17.5 8v.5a5 5 0 0 1-5 5h-6"/>',
  odp: '<ellipse cx="12" cy="6" rx="7" ry="2.8"/><path d="M5 6v12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8V6M5 12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8"/>',
  web: '<rect x="3" y="4.5" width="18" height="15" rx="3"/><path d="M3 9h18"/><path d="M6.5 6.8h.01M9 6.8h.01"/>',
  person: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.5"/><path d="M15.5 8.5V6.5A2.5 2.5 0 0 0 13 4H6.5A2.5 2.5 0 0 0 4 6.5V13a2.5 2.5 0 0 0 2.5 2.5h2"/>',
  chev: '<path d="M6.5 9.5 12 15l5.5-5.5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  checkc: '<circle cx="12" cy="12" r="8.5"/><path d="M8.3 12.2l2.6 2.6 4.8-5"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  flag: '<path d="M5.5 20.5V4M5.5 4.5h11l-2.2 4 2.2 4h-11"/>',
  key: '<circle cx="8" cy="15.5" r="3.8"/><path d="M10.7 12.8 19 4.5M16 7.5l2.5 2.5M14 9.5l1.8 1.8"/>',
  layers: '<path d="M12 4l8.5 4.5L12 13 3.5 8.5z"/><path d="M3.5 12.5 12 17l8.5-4.5M3.5 16.2 12 20.7l8.5-4.5"/>',
  code: '<path d="M8.5 7 3.5 12l5 5M15.5 7l5 5-5 5"/>',
  cal: '<rect x="4" y="5.5" width="16" height="14.5" rx="3"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
  cursor: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".6"/>',
  trend: '<path d="M3.5 17 9.5 11l4 4 7-7.5"/><path d="M15 7.5h5.5V13"/>',
  plug: '<path d="M9 3.5v4M15 3.5v4M6.5 7.5h11v3a5.5 5.5 0 0 1-11 0z"/><path d="M12 16v4.5"/>',
  alert: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.8v5M12 16.2h.01"/>',
  // Page blocks under a magnifier: "inspect the blocks on this page".
  xray: '<rect x="3.5" y="3.5" width="17" height="6" rx="1.8"/><rect x="3.5" y="12.5" width="7" height="8" rx="1.8"/><circle cx="16.3" cy="15.8" r="3.3"/><path d="M18.7 18.2 21 20.5"/>',
  bolt: '<path d="M13 3.5 5.5 13.5H12l-1 7 7.5-10H12z"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>',
  // "Move to the left / right edge": an arrow running into an edge bar. Clear about where the window will go.
  tol: '<path d="M4.5 4.5v15"/><path d="M19.5 12H9M13 7.5 8.5 12l4.5 4.5"/>',
  tor: '<path d="M19.5 4.5v15"/><path d="M4.5 12H15M11 7.5l4.5 4.5-4.5 4.5"/>',
  expand: '<path d="M14 4.5h5.5V10M10 19.5H4.5V14M19.5 4.5 13.5 10.5M4.5 19.5l6-6"/>',
  shrink: '<path d="M19.5 10H14V4.5M4.5 14H10v5.5M14 10l5.5-5.5M10 14l-5.5 5.5"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 7.8h.01"/>',
  dockl: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M9.5 4.5v15"/>',
  dockr: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M14.5 4.5v15"/>',
  cmp: '<path d="M6 3.5h8.5l4 4v13H6z"/><path d="M14.5 3.5v4h4M9 12.5h6.5M9 16h4.5"/>',
}

export type IconName = keyof typeof ICONS

const SPRITE = Object.entries(ICONS)
  .map(([id, body]) => `<symbol id="dxi-${id}" viewBox="0 0 24 24">${body}</symbol>`)
  .join('')

/** Render once, anywhere inside the inspector root. */
export function IconSprite() {
  return <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: SPRITE }} />
}

export function Ic({ n, className }: { n: IconName; className?: string }) {
  return (
    <svg className={className ? `ic ${className}` : 'ic'} aria-hidden="true" focusable="false">
      <use href={`#dxi-${n}`} />
    </svg>
  )
}
