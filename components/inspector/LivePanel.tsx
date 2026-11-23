'use client'

/**
 * "Behind the Page" DXP Inspector: Live tab (PR 3).
 *
 * Webhooks Optimizely sent to this site (CMS publishes via Graph, Feature Experimentation datafile
 * changes, CMP publishes), mixed with what this browser sent (Data Platform events, conversions),
 * newest first. Only what really arrived is shown: no sample rows, no invented counts.
 */
import { useSyncExternalStore } from 'react'
import type { BrowserProbe, Connections, WebhookSource } from '@/lib/inspector/types'
import { buildLiveTimeline, timeAgo } from '@/lib/inspector/webhooks'
import { Ic } from './icons'
import { Chip, plural } from './ui'
import type { LiveState } from './useLiveFeed'

// A shared 5-second clock so "12 s ago" stays current without an effect per row.
const clockSubs = new Set<() => void>()
let clockNow = 0
let clockTimer: ReturnType<typeof setInterval> | null = null
function subscribeClock(cb: () => void) {
  clockSubs.add(cb)
  if (clockSubs.size === 1) {
    clockNow = Date.now()
    clockTimer = setInterval(() => {
      clockNow = Date.now()
      clockSubs.forEach((l) => l())
    }, 5000)
  }
  return () => {
    clockSubs.delete(cb)
    if (clockSubs.size === 0 && clockTimer) clearInterval(clockTimer)
  }
}
const readClock = () => clockNow || (clockNow = Date.now())
const subscribeNever = () => () => {}

export default function LivePanel({
  live,
  probe,
  conns,
  pageKey,
  onReload,
}: {
  live: LiveState
  probe: BrowserProbe
  conns: Connections
  pageKey: string | null
  onReload: () => void
}) {
  const now = useSyncExternalStore(subscribeClock, readClock, () => 0)
  const origin = useSyncExternalStore(subscribeNever, () => performance.timeOrigin, () => 0)
  const host = useSyncExternalStore(subscribeNever, () => window.location.host, () => '')
  const items = origin ? buildLiveTimeline(live.events, probe, origin, pageKey) : []
  const n = (s: WebhookSource) => live.events.filter((e) => e.source === s).length
  const browserN = probe.odp.events.length + probe.fxEvents.length
  const webhooksN = live.events.length

  const rows: { p: 'cms' | 'fx' | 'cmp' | 'odp'; title: string; via: string; count: number; off?: boolean }[] = [
    { p: 'cms', title: 'CMS publishes', via: 'Optimizely Graph webhook', count: n('graph') },
    { p: 'fx', title: 'Experiment changes', via: 'Feature Experimentation webhook', count: n('fx'), off: conns.fx === 'off' && n('fx') === 0 },
    { p: 'cmp', title: 'CMP publishes', via: 'Content Marketing Platform webhook', count: n('cmp') },
    { p: 'odp', title: 'This browser', via: 'Data Platform events and conversions', count: browserN },
  ]

  return (
    <>
      <div>
        <h3 className="lead">
          Optimizely tells this site <mark>the moment</mark> something changes.
        </h3>
        <p className="sub">
          Publish in the CMS, change an experiment or publish from CMP, and it appears here within seconds. Events from this
          browser are mixed in.
        </p>
      </div>

      <div className="card">
        <div className="eb">
          Listening for
          <span className="r">{webhooksN >= 40 ? 'latest 40 webhooks' : webhooksN ? `${plural(webhooksN, 'webhook')} in the last 7 days` : 'last 7 days'}</span>
        </div>
        <ul className="listen">
          {rows.map((r) => (
            <li key={r.p}>
              <Chip p={r.p} sm ghost={r.off} />
              <span>
                <b>{r.title}</b>
                <span className="cap">{r.via}</span>
              </span>
              {r.off ? (
                <span className="pill line">Not set up</span>
              ) : r.count > 0 ? (
                <span className="pill ok">{r.count} received</span>
              ) : (
                <span className="pill line">{live.loaded ? 'Waiting' : 'Checking…'}</span>
              )}
            </li>
          ))}
        </ul>
        {live.loaded && n('graph') === 0 && (
          <div className="hint">
            <Ic n="plug" />
            <span>
              No CMS publish has reached this site yet. To register it once, run{' '}
              <code className="mono">scripts/inspector/register-graph-webhook.mjs https://{host || '<site>'}/api/graph-webhook</code>
            </span>
          </div>
        )}
        {live.store === 'memory' && (
          <p className="cap note">Kept in this server&apos;s memory only. Connect Vercel KV so every server instance shares the feed.</p>
        )}
        {live.failing && <p className="cap note">Can&apos;t reach the live feed right now. Retrying every few seconds.</p>}
      </div>

      <div className="card">
        <div className="eb">
          Timeline
          <span className="r">newest first</span>
        </div>
        {items.length > 0 ? (
          <ul className="lvlist">
            {items.map((it) => (
              <li key={it.id} className={`${it.origin}${it.thisPage ? ' mine' : ''}${now && now - it.at < 15000 ? ' fresh' : ''}`}>
                <Chip p={it.product} sm />
                <span className="lvtext">
                  <b>{it.title}</b>
                  {it.detail && <span className="cap">{it.detail}</span>}
                  {it.thisPage && (
                    <span className="lvact">
                      <span className="pill ok">This page</span>
                      <button className="toggle" type="button" onClick={onReload}>
                        <Ic n="refresh" />
                        Reload to see it
                      </button>
                    </span>
                  )}
                </span>
                <span className="lvt">
                  <span className="mono">{now ? timeAgo(it.at, now) : ''}</span>
                  <span className="cap">{it.origin === 'webhook' ? 'webhook' : 'this browser'}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="plainp">
            {live.loaded
              ? 'Nothing yet. Publish a change to this page in the CMS and it shows up here within a few seconds.'
              : 'Checking for recent webhooks…'}
          </p>
        )}
      </div>

      <div className="value">
        <Ic n="trend" />
        <b>Value added</b>
        <p>
          Every product tells the site the moment something changes, so search, caches and other systems can react right away,
          with no polling and no nightly rebuild.
        </p>
      </div>
    </>
  )
}
