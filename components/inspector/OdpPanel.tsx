'use client'

/**
 * "Behind the Page" DXP Inspector: Data Platform tab.
 *
 * Only shows what the page can really observe: the tracker's state, the anonymous and identified
 * IDs, the events this page sent, and the real-time segments this visitor is in (asked of Data
 * Platform directly with the site's public tracker ID, see lib/inspector/odp-segments.ts). It never
 * shows a profile's attributes: that needs ODP's private API.
 */
import type { BrowserProbe, Connections, InspectorSnapshot } from '@/lib/inspector/types'
import { formatMs, odpPath, odpProblemText } from '@/lib/inspector/summary'
import FlowPath from './FlowPath'
import { Ic } from './icons'
import IdentityGraph from './IdentityGraph'
import SegmentField from './SegmentField'
import { Chip, OffCard, SETUP_FIELD, plural } from './ui'
import type { OdpSegments } from './useOdpSegments'

export default function OdpPanel({
  snapshot,
  conns,
  probe,
  visitorId,
  segs,
}: {
  snapshot: InspectorSnapshot
  conns: Connections
  probe: BrowserProbe
  visitorId: string | null
  segs: OdpSegments
}) {
  const odp = probe.odp

  if (conns.odp === 'off') {
    return (
      <>
        <div>
          <h3 className="lead">Data Platform is <mark>not connected</mark>.</h3>
          <p className="sub">Nothing is tracked or segmented on this site yet.</p>
        </div>
        <OffCard p="odp" title="Data Platform" field={SETUP_FIELD.odp}>
          It builds one profile per visitor from every page view and click, and qualifies them for real-time segments that experiments and content can target.
        </OffCard>
        <ValueCard text="Content and customer data share one visitor ID, so every page view builds a profile you can act on right away." />
      </>
    )
  }

  if (conns.odp === 'err') {
    return (
      <>
        <div>
          <h3 className="lead">Data Platform is <mark>not tracking</mark> this visit.</h3>
          <p className="sub">The page still works. Nothing from it reaches the profile.</p>
        </div>
        <OffCard p="odp" title="Data Platform" error>
          {odpProblemText(odp) || 'The tracker did not start.'}
        </OffCard>
      </>
    )
  }

  const identified = odp.identifiers.length > 0
  const fxRec = snapshot.fx.find((f) => f.segmentsFetched)
  const recent = [...odp.events].sort((a, b) => b.t - a.t)
  const shownEvents = recent.slice(0, 8)

  return (
    <>
      <div>
        <h3 className="lead">
          You&apos;re <mark>{identified ? 'identified' : 'anonymous'}</mark> in Data Platform.
        </h3>
        <p className="sub">
          {odp.state === 'on'
            ? identified
              ? 'This visit is tied to a person, so past and future activity joins one profile.'
              : 'Every page view and click on this site builds one profile. Signing in ties it to a person.'
            : 'Waiting for the tracker to start in the browser.'}
        </p>
      </div>

      <div className="card">
        <div className="eb">How this visit becomes a profile<span className="r">what the browser can see</span></div>
        <FlowPath steps={odpPath(odp, segs)} label="How this visit becomes a profile in Data Platform" />
      </div>

      <div className="card">
        <div className="eb">Who Data Platform thinks you are<span className="r">IDs on one profile</span></div>
        <IdentityGraph odp={odp} visitorId={visitorId} />
      </div>

      <div className="card">
        <div className="eb">Real-time segments<span className="r">read from Data Platform</span></div>
        <SegmentsBody segs={segs} fxSegments={fxRec?.segments ?? null} />
      </div>

      <div className="card">
        <div className="eb">
          What this page told Data Platform
          <span className="r">{odp.requests > 0 ? `${plural(odp.requests, 'request')} sent` : ''}</span>
        </div>
        <div className="wire" aria-hidden="true">
          <span className="wn"><Chip p="proxy" sm />This browser</span>
          <span className="wl"><i /><i /><i /><i /></span>
          <span className="wn"><Chip p="odp" sm />Data Platform</span>
        </div>
        {shownEvents.length > 0 ? (
          <ol className="tl">
            {shownEvents.map((e, i) => (
              <li key={`${e.name}-${e.t}-${i}`}>
                <span className="tmark">{formatMs(e.t)}</span>
                <span className="td" aria-hidden="true" />
                <span className="tbody">
                  <b>{e.name}</b>
                  <span className="cap">{e.keys.length ? `sent ${e.keys.join(', ')}` : 'no fields'}</span>
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="cap">No events yet. A page view is sent as soon as the page loads.</p>
        )}
        {recent.length > shownEvents.length && <p className="cap note">and {recent.length - shownEvents.length} earlier</p>}
        <p className="cap note">The browser can show that requests left this page, not that Data Platform received them.</p>
      </div>

      <ValueCard text="Every click builds one profile, so segments update in real time and the very next page can respond to them." />
    </>
  )
}

function ValueCard({ text }: { text: string }) {
  return (
    <div className="value">
      <Ic n="trend" />
      <b>Value added</b>
      <p>{text}</p>
    </div>
  )
}

function SegmentsBody({ segs, fxSegments }: { segs: OdpSegments; fxSegments: string[] | null }) {
  if (segs.state === 'ok') {
    return (
      <>
        <SegmentField total={segs.total} member={segs.member} fxSegments={fxSegments} />
        <p className="cap segcap">
          Segments update within a couple of minutes of an event.{' '}
          <button type="button" className="lnk" onClick={segs.refresh} disabled={segs.busy}>{segs.busy ? 'Checking\u2026' : 'Check again'}</button>
        </p>
      </>
    )
  }

  if (segs.state === 'err') {
    const why = {
      'no-key': "Could not find this site's Data Platform tracker ID in the browser, so segments were not looked up.",
      auth: "Data Platform did not accept this site's tracker ID for the segment lookup.",
      network: 'Could not reach Data Platform from this browser. An ad blocker or network setting may be blocking it.',
      shape: 'Data Platform answered in a format the inspector did not expect.',
    }[segs.reason]
    return (
      <>
        <p className="plainp">{why}</p>
        {fxSegments && (
          <>
            <p className="cap segcap">Matched through Feature Experimentation instead (only the segments this project&apos;s audiences use):</p>
            {fxSegments.length > 0 ? (
              <div className="chips" style={{ marginTop: 6 }}>
                {fxSegments.map((n) => (<span key={n} className="pill ok">{n}</span>))}
              </div>
            ) : (
              <p className="cap segcap">None matched.</p>
            )}
          </>
        )}
        <p className="cap segcap"><button type="button" className="lnk" onClick={segs.refresh} disabled={segs.busy}>Try again</button></p>
      </>
    )
  }

  return <p className="plainp">{odpWaiting(segs)}</p>
}

const odpWaiting = (segs: OdpSegments) => (segs.state === 'loading' ? 'Asking Data Platform which real-time segments this visitor is in…' : 'Waiting for the tracker to give this visit an ID.')
