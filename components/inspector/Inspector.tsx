'use client'

/**
 * "Behind the Page" DXP Inspector: the drawer (client).
 *
 * Shows, in plain language, what the Optimizely products did to build the page you are looking at.
 * Opened with ⌘. (Ctrl+. on Windows/Linux) or the backtick key. Gated and fed by InspectorRoot.
 *
 * Voice: every "Value added" line is written for the prospect, not the presenter.
 * Honesty: unknown values show "n/a", never an invented number.
 */
import './inspector.css'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import type { Connections, ConnState, GraphCall, InspectorBootstrap, InspectorSnapshot, ProductKey } from '@/lib/inspector/types'
import {
  PRODUCT_NAMES,
  PRODUCT_ROLES,
  deriveStory,
  describeOperation,
  formatBytes,
  formatMs,
  formatUtc,
  graphTotals,
  resolveConnections,
  shortId,
  testsCount,
} from '@/lib/inspector/summary'
import { Ic, IconSprite, type IconName } from './icons'
import { Chip, SETUP_FIELD, plain, plural, safeColour, type Product } from './ui'
import TestsPanel from './TestsPanel'
import OdpPanel from './OdpPanel'
import LivePanel from './LivePanel'
import Xray, { hasBlock, scrollToBlock } from './Xray'
import BlockDetail from './BlockDetail'
import GraphQuery from './GraphQuery'
import { useBrowserProbe } from './useBrowserProbe'
import { useLiveFeed } from './useLiveFeed'
import { useOdpSegments } from './useOdpSegments'

type Tab = 'story' | 'cms' | 'graph' | 'tests' | 'odp' | 'live'

const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'story', label: 'Story', icon: 'story' },
  { id: 'cms', label: 'CMS', icon: 'cms' },
  { id: 'graph', label: 'Graph', icon: 'graph' },
  { id: 'tests', label: 'Tests', icon: 'split' },
  { id: 'odp', label: 'ODP', icon: 'odp' },
  { id: 'live', label: 'Live', icon: 'bolt' },
]

const subscribeNever = () => () => {}

// Dock side and width are per-browser preferences. A tiny external store keeps them out of effects
// and renders the safe default on the server.
type Dock = 'right' | 'left'
type Prefs = { dock: Dock; width: number }
const PREF_KEY = 'dxi-prefs'
const DEFAULT_WIDTH = 720
const MIN_WIDTH = 520
const MAX_WIDTH = 1080
const prefListeners = new Set<() => void>()
const subscribePrefs = (cb: () => void) => {
  prefListeners.add(cb)
  return () => {
    prefListeners.delete(cb)
  }
}
const readPrefs = (): string | null => {
  try {
    return localStorage.getItem(PREF_KEY)
  } catch {
    return null
  }
}
const parsePrefs = (raw: string | null): Prefs => {
  try {
    const p = raw ? (JSON.parse(raw) as Partial<Prefs>) : {}
    return {
      dock: p.dock === 'left' ? 'left' : 'right',
      width: typeof p.width === 'number' ? Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, p.width)) : DEFAULT_WIDTH,
    }
  } catch {
    return { dock: 'right', width: DEFAULT_WIDTH }
  }
}
const writePrefs = (next: Prefs) => {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(next))
  } catch {
    /* storage blocked: the change still applies for this session via the listeners below */
  }
  memoryPrefs = JSON.stringify(next)
  prefListeners.forEach((l) => l())
}
// Fallback when storage is unavailable, so the controls still work for the session.
let memoryPrefs: string | null = null
const getPrefsSnapshot = () => memoryPrefs ?? readPrefs()

export default function Inspector({ snapshot, bootstrap }: { snapshot: InspectorSnapshot; bootstrap: InspectorBootstrap }) {
  const router = useRouter()
  const pathname = usePathname()
  // ?inspect=open opens the drawer on arrival (handy for presenting); after that the user is in charge.
  const autoOpen = useSyncExternalStore(subscribeNever, () => new URLSearchParams(window.location.search).get('inspect') === 'open', () => false)
  const [userOpen, setUserOpen] = useState<boolean | null>(null)
  const open = userOpen ?? autoOpen
  const [tab, setTabState] = useState<Tab>('story')
  // X-ray outlines every CMS block on the page; hl emphasises one (hovering a row in the CMS tab).
  const [xray, setXray] = useState(false)
  // Pointer or keyboard focus on the x-ray card previews the outlines before it is switched on.
  const [peek, setPeek] = useState(false)
  const [hl, setHl] = useState<string | null>(null)
  // The block whose label was clicked in x-ray: a card shows how it is configured.
  const [sel, setSel] = useState<string | null>(null)
  // Full screen: the same drawer, as a centred dialog over a dimmed page.
  const [full, setFull] = useState(false)
  // Webhooks newer than this count as "new" (badge + toast). Starts at the page's render time.
  const [seenAt, setSeenAt] = useState(snapshot.startedAt)
  const [toastGone, setToastGone] = useState<string | null>(null)
  // Browser-only facts, read without an effect: the server snapshot is the safe default.
  const embedded = useSyncExternalStore(subscribeNever, () => window.self !== window.top, () => false)
  const isMac = useSyncExternalStore(subscribeNever, () => /Mac|iPhone|iPad/i.test(navigator.platform), () => true)
  const renderedAt = useSyncExternalStore(subscribeNever, () => new Date(snapshot.startedAt).toLocaleTimeString(), () => '')
  const [refreshing, startRefresh] = useTransition()
  const prefs = parsePrefs(useSyncExternalStore(subscribePrefs, getPrefsSnapshot, () => null))
  const [resizing, setResizing] = useState(false)
  const drawerRef = useRef<HTMLElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const openRef = useRef(false)
  const xrayRef = useRef(false)
  const tabRef = useRef<Tab>('story')
  const lastPath = useRef(pathname)

  const probe = useBrowserProbe()
  const live = useLiveFeed()
  const conns = resolveConnections(bootstrap.connections, snapshot, probe)
  // Real-time segments, asked of Data Platform directly (only while the drawer is open).
  const odpSegs = useOdpSegments(open && conns.odp === 'on', probe.odp.vuid)

  // The Live feed counts as read only when you actually look at it: opening the Live tab, or
  // leaving it (anything that arrived while it was on screen).
  const setTab = useCallback((t: Tab) => {
    if (t === 'live' || tabRef.current === 'live') setSeenAt(Date.now())
    tabRef.current = t
    setTabState(t)
  }, [])
  const show = useCallback(() => {
    returnFocus.current = document.activeElement as HTMLElement | null
    setUserOpen(true)
  }, [])
  const hide = useCallback(() => {
    setUserOpen(false)
    setFull(false)
    setHl(null)
    setPeek(false)
    if (tabRef.current === 'live') setSeenAt(Date.now())
    returnFocus.current?.focus?.()
  }, [])
  // X-ray needs blocks to outline: it can always be turned off, but only on when the page has some.
  const blockCountRef = useRef(0)
  const toggleXray = useCallback(() => {
    setPeek(false)
    setXray((v) => (v ? false : blockCountRef.current > 0))
  }, [])

  useEffect(() => {
    xrayRef.current = xray
  }, [xray])
  useEffect(() => {
    blockCountRef.current = snapshot.blocks.length
  }, [snapshot.blocks.length])

  useEffect(() => {
    openRef.current = open
    document.body.classList.toggle('dx-open', open)
    if (open) drawerRef.current?.focus()
    return () => document.body.classList.remove('dx-open')
  }, [open])

  // Keyboard: ⌘. / Ctrl+. and ` toggle, Esc closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      const typing = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
      const toggle = () => (openRef.current ? hide() : show())
      if ((e.metaKey || e.ctrlKey) && e.key === '.') {
        e.preventDefault()
        toggle()
      } else if (e.key === '`' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        toggle()
      } else if (e.key === 'Escape' && openRef.current) {
        hide()
      } else if (e.key === 'Escape' && xrayRef.current) {
        setXray(false)
      } else if ((e.key === 'x' || e.key === 'X') && !typing && !e.metaKey && !e.ctrlKey && !e.altKey && (openRef.current || xrayRef.current)) {
        // X toggles x-ray while the drawer is open, and turns it off after the drawer is closed.
        e.preventDefault()
        toggleXray()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [show, hide, toggleXray])

  // The root layout survives client-side navigation, so its server data would go stale.
  // When the route changes, ask Next to re-render the current route (layouts included).
  useEffect(() => {
    if (pathname === lastPath.current) return
    lastPath.current = pathname
    startRefresh(() => router.refresh())
  }, [pathname, router])

  const newHooks = live.events.filter((e) => e.at > seenAt)
  const viewingLive = open && tab === 'live'
  const unseen = viewingLive ? 0 : newHooks.length
  const toast = !viewingLive && newHooks[0] && newHooks[0].id !== toastGone ? newHooks[0] : null
  const toastId = toast?.id ?? null
  const pageKey = snapshot.page?.key ?? null

  // A toast stays for 9 s, then gets out of the way.
  useEffect(() => {
    if (!toastId) return
    const t = setTimeout(() => setToastGone(toastId), 9000)
    return () => clearTimeout(t)
  }, [toastId])

  const reloadPage = useCallback(() => startRefresh(() => router.refresh()), [router])

  // Width is clamped to what the viewport can actually hold, whatever was saved.
  const maxW = () => Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, window.innerWidth - 24))
  const setWidth = (w: number) => writePrefs({ ...prefs, width: Math.round(Math.min(maxW(), Math.max(MIN_WIDTH, w))) })
  const onGripDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    setResizing(true)
  }
  const onGripMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!resizing) return
    setWidth(prefs.dock === 'right' ? window.innerWidth - e.clientX - 12 : e.clientX - 12)
  }
  const onGripKey = (e: React.KeyboardEvent) => {
    const grow = prefs.dock === 'right' ? 'ArrowLeft' : 'ArrowRight'
    const shrink = prefs.dock === 'right' ? 'ArrowRight' : 'ArrowLeft'
    if (e.key === grow) setWidth(prefs.width + 24)
    else if (e.key === shrink) setWidth(prefs.width - 24)
    else if (e.key === 'Home' || e.key === 'Enter') setWidth(DEFAULT_WIDTH)
    else return
    e.preventDefault()
  }

  if (embedded) return null

  const story = deriveStory(snapshot, conns, probe, odpSegs)
  const totals = graphTotals(snapshot.graph)
  const blocks = snapshot.blocks.length
  const kbd = isMac ? '⌘' : 'Ctrl'

  const onTabKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const i = TABS.findIndex((x) => x.id === tab)
    const next = TABS[(i + (e.key === 'ArrowDown' ? 1 : TABS.length - 1)) % TABS.length]
    setTab(next.id)
    document.getElementById(`dxi-tab-${next.id}`)?.focus()
  }

  const testsN = testsCount(snapshot, probe)
  const isOff = (id: Tab) => (id === 'tests' && conns.fx === 'off' && conns.web === 'off') || (id === 'odp' && conns.odp === 'off')
  const badge = (id: Tab) => {
    if (isOff(id)) return <span className="n off">off</span>
    if (id === 'live') return unseen > 0 ? <span className="n new">{unseen}</span> : null
    const n = id === 'graph' ? totals.count : id === 'tests' ? testsN : id === 'odp' ? probe.odp.events.length : 0
    return n > 0 ? <span className="n">{n}</span> : null
  }

  const nodeState = (p: ProductKey): string => (conns[p] === 'off' ? ' off' : conns[p] === 'err' ? ' err' : '')
  const fxRec = snapshot.fx.find((f) => f.kind === 'content') ?? snapshot.fx[0]

  return (
    <div className={`dxi${prefs.dock === 'left' ? ' l' : ''}`}>
      <IconSprite />
      <Xray on={xray} peek={peek && !xray} hl={hl} blocks={snapshot.blocks} sel={sel} onSelect={setSel} cover={open && !full ? { side: prefs.dock, width: prefs.width } : null} />
      {open && full && <div className="dx-scrim" onClick={() => setFull(false)} aria-hidden="true" />}

      <button className="dx-launch" type="button" onClick={show} aria-expanded={open} aria-controls="dxi-drawer">
        <span className="pulse" />
        Behind the page
        {unseen > 0 && <span className="lnew">{unseen} new</span>}
        <kbd>{kbd}</kbd>
        <kbd>.</kbd>
      </button>
      {xray && !open && (
        <button className="dx-xchip" type="button" onClick={toggleXray} title="Turn off x-ray (X or Esc)">
          <Ic n="xray" />
          X-ray on
          <Ic n="close" />
        </button>
      )}
      {toast && (
        <div className="dx-toast" role="status" aria-live="polite">
          <Chip p={toast.source === 'graph' ? 'cms' : toast.source} sm />
          <span className="tt">
            <b>{toast.title}</b>
            <span>{toast.detail ?? 'Just arrived'}</span>
          </span>
          {toast.source === 'graph' && pageKey && toast.contentKey === pageKey.replace(/-/g, '').toLowerCase() && (
            <button className="tb" type="button" onClick={() => { setToastGone(toast.id); reloadPage() }}>Reload</button>
          )}
          <button className="tb" type="button" onClick={() => { setToastGone(toast.id); setTab('live'); show() }}>Open Live</button>
          <button className="tx" type="button" aria-label="Dismiss" onClick={() => setToastGone(toast.id)}><Ic n="close" /></button>
        </div>
      )}

      <aside
        id="dxi-drawer"
        ref={drawerRef}
        className={`dx${open ? ' open' : ''}${full ? ' full' : ''}${resizing ? ' resizing' : ''}`}
        style={{ ['--w' as string]: `${prefs.width}px` }}
        role="dialog"
        aria-label="Behind the page inspector"
        aria-modal={full ? true : undefined}
        aria-hidden={!open}
        tabIndex={-1}
        inert={!open}
      >
        <div
          className="dx-grip"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize inspector. Arrow keys change the width, Home resets it."
          aria-valuemin={MIN_WIDTH}
          aria-valuemax={MAX_WIDTH}
          aria-valuenow={prefs.width}
          tabIndex={0}
          onPointerDown={onGripDown}
          onPointerMove={onGripMove}
          onPointerUp={() => setResizing(false)}
          onPointerCancel={() => setResizing(false)}
          onLostPointerCapture={() => setResizing(false)}
          onDoubleClick={() => setWidth(DEFAULT_WIDTH)}
          onKeyDown={onGripKey}
        />
        <header className="dx-head">
          <div className="hrow">
            <div className="htitle">
              <h2>
                Behind the page{' '}
                <span className="live">
                  <i />
                  {refreshing ? 'Updating' : 'This page'}
                </span>
              </h2>
              <p>
                GET {snapshot.path} · {snapshot.locale} · {snapshot.host || 'localhost'}
                {renderedAt ? ` · rendered ${renderedAt}` : ''}
              </p>
              <p className="vis">
                Visitor {shortId(bootstrap.identity.visitorId, 4, 4)}
                {bootstrap.identity.acquisition ? ` · from ${bootstrap.identity.acquisition}` : ''}
              </p>
            </div>
            {blocks > 0 && <XrayPill on={xray} count={blocks} onToggle={toggleXray} onPeek={setPeek} />}
            <button
              className="hb dockbtn"
              type="button"
              onClick={() => writePrefs({ ...prefs, dock: prefs.dock === 'right' ? 'left' : 'right' })}
              title={`Move to the ${prefs.dock === 'right' ? 'left' : 'right'} side`}
              aria-label={`Move inspector to the ${prefs.dock === 'right' ? 'left' : 'right'} side of the screen`}
            >
              <Ic n={prefs.dock === 'right' ? 'tol' : 'tor'} />
            </button>
            <button
              className="hb"
              type="button"
              onClick={() => setFull((v) => !v)}
              aria-pressed={full}
              title={full ? 'Back to the side panel' : 'Open full screen'}
              aria-label={full ? 'Return inspector to the side panel' : 'Open inspector full screen'}
            >
              <Ic n={full ? 'shrink' : 'expand'} />
            </button>
            <button className="hb" type="button" onClick={hide} title="Close (Esc)" aria-label="Close inspector">
              <Ic n="close" />
            </button>
          </div>

          <div className="flow" aria-label="How this request flowed">
            <div className="fnodes">
              <button className="fn" type="button" onClick={() => setTab('story')}>
                <span className="pc pc-proxy"><Ic n="person" /></span>
                <span className="l">Visitor</span>
                <span className="m">{bootstrap.identity.visitorId ? 'known' : 'new'}</span>
              </button>
              <button className={`fn${nodeState('fx')}`} type="button" onClick={() => setTab('tests')}>
                <span className="pc pc-fx"><Ic n="split" /></span>
                <span className="l">Decide</span>
                <span className="m">{conns.fx === 'on' ? (fxRec ? formatMs(fxRec.durationMs) : 'ready') : conns.fx === 'err' ? 'error' : 'off'}</span>
              </button>
              <button className="fn" type="button" onClick={() => setTab('graph')}>
                <span className="pc pc-graph"><Ic n="graph" /></span>
                <span className="l">Graph</span>
                <span className="m">{totals.count ? formatMs(totals.wallMs) : 'n/a'}</span>
              </button>
              <button className="fn" type="button" onClick={() => setTab('cms')}>
                <span className="pc pc-cms"><Ic n="cms" /></span>
                <span className="l">Build</span>
                <span className="m">{blocks ? `${blocks} blocks` : 'page'}</span>
              </button>
              <button className={`fn${nodeState('web')}`} type="button" onClick={() => setTab('tests')}>
                <span className="pc pc-web"><Ic n="web" /></span>
                <span className="l">Browser</span>
                <span className="m">{conns.web === 'on' ? (probe.web.active.length ? plural(probe.web.active.length, 'test') : probe.web.skipped.length ? 'not in test' : probe.web.state === 'on' ? 'ready' : 'loading') : conns.web === 'err' ? 'blocked' : 'off'}</span>
              </button>
              <button className={`fn${nodeState('odp')}`} type="button" onClick={() => setTab('odp')}>
                <span className="pc pc-odp"><Ic n="odp" /></span>
                <span className="l">ODP</span>
                <span className="m">{conns.odp === 'on' ? (probe.odp.state === 'on' ? (probe.odp.events.length ? plural(probe.odp.events.length, 'event') : 'tracking') : 'loading') : conns.odp === 'err' ? 'blocked' : 'off'}</span>
              </button>
            </div>
          </div>
        </header>

        <div className="dx-body">
          <nav className="rail" role="tablist" aria-orientation="vertical" onKeyDown={onTabKey} style={{ ['--ai' as string]: TABS.findIndex((x) => x.id === tab) }}>
            <span className="rind" aria-hidden="true" />
            {TABS.map((t, i) => (
              <button
                key={t.id}
                id={`dxi-tab-${t.id}`}
                className={`rb${isOff(t.id) ? ' dim' : ''}`}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                aria-controls={`dxi-panel-${t.id}`}
                tabIndex={tab === t.id ? 0 : -1}
                style={{ ['--i' as string]: i }}
                onClick={() => setTab(t.id)}
              >
                <Ic n={t.icon} />
                {t.label}
                {badge(t.id)}
              </button>
            ))}
          </nav>

          <div className="content">
            <section id="dxi-panel-story" className={`panel${tab === 'story' ? ' active in' : ''}`} role="tabpanel" aria-labelledby="dxi-tab-story">
              <StoryPanel story={story} conns={conns} />
            </section>
            <section id="dxi-panel-cms" className={`panel${tab === 'cms' ? ' active in' : ''}`} role="tabpanel" aria-labelledby="dxi-tab-cms">
              <CmsPanel snapshot={snapshot} bootstrap={bootstrap} goGraph={() => setTab('graph')} onHover={setHl} xray={xray} toggleXray={toggleXray} />
            </section>
            <section id="dxi-panel-graph" className={`panel${tab === 'graph' ? ' active in' : ''}`} role="tabpanel" aria-labelledby="dxi-tab-graph">
              <GraphPanel snapshot={snapshot} />
            </section>
            <section id="dxi-panel-tests" className={`panel${tab === 'tests' ? ' active in' : ''}`} role="tabpanel" aria-labelledby="dxi-tab-tests">
              <TestsPanel snapshot={snapshot} conns={conns} probe={probe} />
            </section>
            <section id="dxi-panel-odp" className={`panel${tab === 'odp' ? ' active in' : ''}`} role="tabpanel" aria-labelledby="dxi-tab-odp">
              <OdpPanel snapshot={snapshot} conns={conns} probe={probe} visitorId={bootstrap.identity.visitorId} segs={odpSegs} />
            </section>
            <section id="dxi-panel-live" className={`panel${tab === 'live' ? ' active in' : ''}`} role="tabpanel" aria-labelledby="dxi-tab-live">
              <LivePanel live={live} probe={probe} conns={conns} pageKey={pageKey} onReload={reloadPage} />
            </section>
          </div>
        </div>

        <footer className="dx-foot">
          <span className="k"><kbd>Esc</kbd> close</span>
          <span className="k"><kbd>{kbd}</kbd><kbd>.</kbd> toggle</span>
          <span className="k"><kbd>X</kbd> x-ray</span>
          <span className="sp" />
          <span className="k">Hide with <span className="mono">?inspect=0</span></span>
        </footer>
      </aside>
    </div>
  )
}

// ── Story ────────────────────────────────────────────────────────────────────────────────────

function StoryPanel({ story, conns }: { story: ReturnType<typeof deriveStory>; conns: Connections }) {
  const rows: { k: Product; state: ConnState }[] = [
    { k: 'cms', state: 'on' },
    { k: 'graph', state: 'on' },
    { k: 'fx', state: conns.fx },
    { k: 'web', state: conns.web },
    { k: 'odp', state: conns.odp },
  ]
  return (
    <>
      <div>
        <h3 className="lead">
          {story.lead.before}
          <mark>{story.lead.mark}</mark>
          {story.lead.after}
        </h3>
        <p className="sub">{story.sub}</p>
      </div>

      <div className="facts">
        {story.facts.map((f) => (
          <div key={f.label} className={`fact${f.muted ? ' dim' : ''}`}>
            <div className="t"><Chip p={f.product} sm />{f.label}</div>
            <div className="v">{f.value}</div>
            <div className="c">{f.caption}</div>
          </div>
        ))}
      </div>

      <div className="value">
        <Ic n="trend" />
        <b>Value added</b>
        <p>{story.value}</p>
      </div>

      <div className="card">
        <div className="eb">Connected on this site<span className="r">from the ThemeManager</span></div>
        <div className="conns">
          {rows.map(({ k, state }) => (
            <div key={k} className={`conn${state === 'off' ? ' off' : state === 'err' ? ' err' : ''}`}>
              <Chip p={k} ghost={state !== 'on'} />
              <div>
                <b>{PRODUCT_NAMES[k as ProductKey | 'cms' | 'graph']}</b>
                <small>
                  {state === 'off' && (k === 'fx' || k === 'web' || k === 'odp') ? (
                    <>Add <span className="mono">{SETUP_FIELD[k]}</span> on the ThemeManager</>
                  ) : (
                    PRODUCT_ROLES[k as ProductKey | 'cms' | 'graph']
                  )}
                </small>
              </div>
              <span className="st">
                {state === 'on' ? (<><Ic n="check" />Connected</>) : state === 'err' ? 'Unavailable' : 'Not set up'}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <div className="eb">How this page came together<span className="r">time from request</span></div>
        <ol className="steps">
          {story.steps.map((s) => (
            <li key={s.title} className={s.muted ? 'off' : undefined}>
              <Chip p={s.product} />
              <span className="st"><b>{s.title}</b><span>{s.text}</span></span>
              <span className="ms">{s.time}</span>
            </li>
          ))}
        </ol>
      </div>
    </>
  )
}

// ── CMS ──────────────────────────────────────────────────────────────────────────────────────

/**
 * The x-ray control: a compact switch in the header. Hovering it (or tabbing to it) previews the
 * outlines on the page before it is switched on; the full sentence lives in its label and tooltip.
 */
function XrayPill({ on, count, onToggle, onPeek }: { on: boolean; count: number; onToggle: () => void; onPeek: (v: boolean) => void }) {
  return (
    <button
      className={`xpill${on ? ' on' : ''}`}
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={`X-ray: outline and label the ${plural(count, 'CMS block')} on this page`}
      title={on ? 'Turn off x-ray (X)' : `See how this page is built: hover to preview, click to outline its ${plural(count, 'CMS block')} (X)`}
      onClick={onToggle}
      onPointerEnter={(e) => e.pointerType === 'mouse' && onPeek(true)}
      onPointerLeave={() => onPeek(false)}
      onFocus={(e) => e.currentTarget.matches(':focus-visible') && onPeek(true)}
      onBlur={() => onPeek(false)}
    >
      <Ic n="xray" />
      <span className="xl2">{on ? 'X-ray on' : 'X-ray'}</span>
      <span className="xn">{count}</span>
      <span className="sw" aria-hidden="true" />
    </button>
  )
}

function CmsPanel({
  snapshot,
  bootstrap,
  goGraph,
  onHover,
  xray,
  toggleXray,
}: {
  snapshot: InspectorSnapshot
  bootstrap: InspectorBootstrap
  goGraph: () => void
  onHover: (key: string | null) => void
  xray: boolean
  toggleXray: () => void
}) {
  const p = snapshot.page
  const theme = bootstrap.theme
  const [copied, setCopied] = useState(false)
  const [openRow, setOpenRow] = useState<string | null>(null)

  const copy = (v: string) => {
    void navigator.clipboard?.writeText(v).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    })
  }

  return (
    <>
      <div>
        {p ? (
          <>
            <h3 className="lead">
              {p.displayName ?? 'This page'}
              {p.version ? `, version ${p.version}` : ''}
              {p.variation ? (<>, showing <mark>{p.variation}</mark></>) : null}.
            </h3>
            <p className="sub">
              {p.variation
                ? 'Built in the CMS. The variation lives on the same page as the original, so there is no copy to keep in sync.'
                : 'Built in the CMS and published by an editor. No developer is needed to change it.'}
            </p>
          </>
        ) : (
          <>
            <h3 className="lead">This route is <mark>not a CMS page</mark>.</h3>
            <p className="sub">It is built by the site itself, for example a catalog or search page, so there is no CMS record to show.</p>
          </>
        )}
      </div>

      {p && (
        <div className="card">
          <dl className="kv">
            <div>
              <dt><Ic n="checkc" />Status</dt>
              <dd>{p.status ? <span className={`pill${/publish/i.test(p.status) ? ' ok' : ''}`}>{/publish/i.test(p.status) && <Ic n="check" />}{p.status}</span> : 'n/a'}</dd>
            </div>
            <div>
              <dt><Ic n="cms" />Content type</dt>
              <dd>{p.typename ?? 'n/a'}</dd>
            </div>
            <div>
              <dt><Ic n="cal" />Last published</dt>
              <dd>{formatUtc(p.published)}</dd>
            </div>
            <div>
              <dt><Ic n="flag" />Linked flag</dt>
              <dd>{p.fxFlagKey ? <span className="mono">{p.fxFlagKey}</span> : <span className="notrec">None linked</span>}</dd>
            </div>
            <div>
              <dt><Ic n="layers" />Locale</dt>
              <dd>{p.locale ?? snapshot.locale}</dd>
            </div>
            <div>
              <dt><Ic n="key" />Content key</dt>
              <dd>
                <span className="mono">{shortId(p.key, 8, 7)}</span>
                {p.key && (
                  <button className="copy" type="button" title="Copy key" aria-label="Copy content key" onClick={() => copy(p.key as string)}>
                    <Ic n={copied ? 'check' : 'copy'} />
                  </button>
                )}
              </dd>
            </div>
          </dl>
        </div>
      )}

      {p && (p.fxFlagKey || p.variation) && (
        <div className="card">
          <div className="eb">Which version you got</div>
          <div className="vars" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div className={`var${p.variation ? '' : ' on'}`}>
              <b>Original</b>
              <span>The default page</span>
            </div>
            <div className={`var${p.variation ? ' on' : ''}`}>
              <b>{p.variation ?? 'A variation'}</b>
              <span>{p.variation ? 'Served by Feature Experimentation' : 'Served when a test picks it'}</span>
            </div>
          </div>
          <div className="actions">
            <button className="btn2" type="button" onClick={goGraph}>
              <Ic n="graph" />
              See the Graph query
            </button>
          </div>
        </div>
      )}

      <div className="value">
        <Ic n="trend" />
        <b>Value added</b>
        <p>Editors change this page in the CMS and publish it. No ticket to a developer and no deploy, so campaigns go live when marketing is ready.</p>
      </div>

      {snapshot.blocks.length > 0 && (
        <div className="card">
          <div className="eb">What is on this page<span className="r">point at a block to find it on the page</span></div>
          <ul className="blocks" onMouseLeave={() => onHover(null)}>
            {snapshot.blocks.map((b) => {
              const nSet = b.settings?.length ?? 0
              return (
                <li key={b.key} className={openRow === b.key ? 'open' : ''}>
                  <div className="blkrow">
                    <button
                      type="button"
                      className="blk"
                      onMouseEnter={() => onHover(b.key)}
                      onFocus={() => onHover(b.key)}
                      onBlur={() => onHover(null)}
                      onClick={() => {
                        if (!hasBlock(b.key)) return
                        onHover(b.key)
                        scrollToBlock(b.key)
                      }}
                      title="Show this block on the page"
                    >
                      <span className="ix">{b.index + 1}</span>
                      <span>
                        <b>{b.name}</b>
                        <span className="cap">{b.type}{b.template ? ` · ${b.template}` : ''}</span>
                      </span>
                      <span className="tpl">{b.children ? `${b.children} inside` : 'block'}{nSet ? ` · ${nSet} ${nSet === 1 ? 'style' : 'styles'}` : ''}</span>
                    </button>
                    <button
                      type="button"
                      className="bmore"
                      aria-expanded={openRow === b.key}
                      aria-label={`${openRow === b.key ? 'Hide' : 'Show'} how ${b.name} is configured`}
                      title="How it is configured"
                      onClick={() => setOpenRow(openRow === b.key ? null : b.key)}
                    >
                      <Ic n="chev" />
                    </button>
                  </div>
                  {openRow === b.key && <BlockDetail b={b} />}
                </li>
              )
            })}
          </ul>
          <button className="toggle" type="button" aria-pressed={xray} onClick={toggleXray}>
            <Ic n="xray" />
            {xray ? 'Turn off x-ray' : 'X-ray the whole page'}
          </button>
        </div>
      )}

      {theme && (
        <div className="card">
          <div className="eb">Theme<span className="r">from the ThemeManager</span></div>
          <dl className="kv">
            <div><dt><Ic n="eye" />Site</dt><dd>{theme.siteName ?? 'n/a'}</dd></div>
            <div><dt><Ic n="code" />Font</dt><dd>{plain(theme.primaryFont)}</dd></div>
            <div><dt><Ic n="layers" />Corners</dt><dd>{plain(theme.cornerStyle)}</dd></div>
            <div><dt><Ic n="web" />Navigation</dt><dd>{plain(theme.navbar)}</dd></div>
            {theme.colors.length > 0 && (
              <div>
                <dt><Ic n="cursor" />Colours</dt>
                <dd>
                  <span className="sw">
                    {theme.colors.map((c) => (
                      <i key={c.label} title={`${c.label}: ${c.value}`} style={{ background: safeColour(c.value) }} />
                    ))}
                  </span>
                </dd>
              </div>
            )}
          </dl>
        </div>
      )}
    </>
  )
}

// ── Graph ────────────────────────────────────────────────────────────────────────────────────

function GraphPanel({ snapshot }: { snapshot: InspectorSnapshot }) {
  const calls = snapshot.graph
  const totals = graphTotals(calls)
  const cacheable = calls.filter((c) => c.cacheRequested).length
  const end = Math.max(50, ...calls.map((c) => c.startMs + c.durationMs))
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(end * f))
  const [openId, setOpenId] = useState<number | null>(null)
  const [showQuery, setShowQuery] = useState<number | null>(null)

  return (
    <>
      <div>
        <h3 className="lead">
          {totals.count ? (<>The whole page came from <mark>{totals.count} Graph {totals.count === 1 ? 'call' : 'calls'}</mark>.</>) : (<>No <mark>Graph calls</mark> were recorded.</>)}
        </h3>
        <p className="sub">{totals.count ? 'Click a call to see what it asked for.' : 'This page did not need to ask the CMS for anything.'}</p>
      </div>

      <div className="nums">
        <div className="num"><b>{totals.count}</b><span>queries</span></div>
        <div className="num"><b>{totals.wallMs}<small>ms</small></b><span>total time</span></div>
        <div className="num"><b>{cacheable}</b><span>cache on</span></div>
        <div className="num"><b>{formatBytes(totals.bytes).replace(' ', '')}</b><span>received</span></div>
      </div>

      {totals.count > 0 && (
        <div className="card">
          <div className="axis">
            <span>Call</span>
            <span className="tk">{ticks.map((t, i) => (<span key={i}>{t}{i === ticks.length - 1 ? ' ms' : ''}</span>))}</span>
            <span />
          </div>
          {calls.map((c, i) => (
            <GraphRow
              key={c.id}
              call={c}
              index={i}
              end={end}
              open={openId === c.id}
              showQuery={showQuery === c.id}
              onToggle={() => setOpenId(openId === c.id ? null : c.id)}
              onToggleQuery={() => setShowQuery(showQuery === c.id ? null : c.id)}
            />
          ))}
          {snapshot.truncated && <p className="cap" style={{ marginTop: 10 }}>More calls happened than are shown here.</p>}
        </div>
      )}

      <div className="value">
        <Ic n="trend" />
        <b>Value added</b>
        <p>The page and everything it needs come back in a few typed requests, so it renders quickly and the same content can feed any other channel.</p>
      </div>
    </>
  )
}

function GraphRow({
  call: c,
  index,
  end,
  open,
  showQuery,
  onToggle,
  onToggleQuery,
}: {
  call: GraphCall
  index: number
  end: number
  open: boolean
  showQuery: boolean
  onToggle: () => void
  onToggleQuery: () => void
}) {
  const info = describeOperation(c.name)
  const left = Math.min(98, (c.startMs / end) * 100)
  const width = Math.max(2, Math.min(100 - left, (c.durationMs / end) * 100))
  const vars = c.variables ? Object.entries(c.variables).slice(0, 6) : []
  const fmt = (v: unknown) => {
    const s = typeof v === 'string' ? v : JSON.stringify(v)
    return s.length > 40 ? s.slice(0, 40) + '…' : s
  }
  return (
    <div className={`wq${open ? ' open' : ''}`}>
      <button className="wrow" type="button" aria-expanded={open} onClick={onToggle}>
        <span><b>{info.title}</b><span className="cap">{c.name}</span></span>
        <span className="wtrack">
          <i className={`wbar${c.cacheRequested ? ' cached' : ''}`} style={{ ['--d' as string]: index, left: `${left}%`, width: `${width}%` }} />
        </span>
        <span className="wms"><b>{formatMs(c.durationMs)}</b><span>{c.ok ? (c.cacheRequested ? 'cache on' : 'no cache') : 'failed'}</span></span>
      </button>
      <div className="wdet">
        {!c.ok && (
          <div className="hint"><Ic n="alert" /><span>{c.error ?? 'The request failed.'}</span></div>
        )}
        {info.asks.length > 0 && (
          <ul className="asked">
            {info.asks.map((a) => (<li key={a}><Ic n="check" /><span>{a}</span></li>))}
          </ul>
        )}
        {vars.length > 0 && (
          <div className="chips">
            {vars.map(([k, v]) => (<span key={k} className="pill line"><span className="mono">{k}</span>&nbsp;{fmt(v)}</span>))}
          </div>
        )}
        <button className="toggle" type="button" aria-expanded={showQuery} onClick={onToggleQuery}>
          {showQuery ? 'Hide GraphQL' : 'Show GraphQL'}
          <Ic n="chev" />
        </button>
        <div className={`reveal${showQuery ? ' show' : ''}`}>
          {showQuery && <GraphQuery query={c.query} />}
        </div>
      </div>
    </div>
  )
}
