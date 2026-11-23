'use client'

/**
 * "Behind the Page" DXP Inspector: Data Platform tab.
 *
 * Only shows what the page can really observe: the tracker's state, the anonymous and identified
 * IDs, the events this page sent, and the real-time segments this visitor is in (asked of Data
 * Platform directly with the site's public tracker ID, see lib/inspector/odp-segments.ts). It never
 * shows a profile's attributes: that needs ODP's private API.
 */
import { useState } from 'react'
import type { BrowserProbe, Connections, InspectorSnapshot } from '@/lib/inspector/types'
import { formatMs, odpProblemText, shortId, tallyEvents } from '@/lib/inspector/summary'
import { Ic } from './icons'
import { OffCard, SETUP_FIELD, plural } from './ui'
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
  const events = tallyEvents(odp.events)
  const fxRec = snapshot.fx.find((f) => f.segmentsFetched)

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
        <div className="eb">Identity<span className="r">what Data Platform knows this visit as</span></div>
        <dl className="kv">
          <div>
            <dt><Ic n="person" />Anonymous ID</dt>
            <dd>{odp.vuid ? <span className="mono">{shortId(odp.vuid, 8, 4)}</span> : 'Starting…'}</dd>
          </div>
          <div>
            <dt><Ic n="key" />Identified as</dt>
            <dd>
              {identified
                ? odp.identifiers.map((i) => (<span key={`${i.key}${i.value}`} className="pill line"><span className="mono">{i.key}</span>&nbsp;{i.value}</span>))
                : <span className="notrec">Not yet</span>}
            </dd>
          </div>
          <div>
            <dt><Ic n="split" />Visitor ID</dt>
            <dd><span className="mono">{shortId(visitorId, 6, 4)}</span></dd>
          </div>
        </dl>
      </div>

      <div className="card">
        <div className="eb">Real-time segments<span className="r">read from Data Platform</span></div>
        <SegmentsBody segs={segs} fxSegments={fxRec?.segments ?? null} />
      </div>

      <div className="card">
        <div className="eb">
          Events sent from this page
          <span className="r">{odp.requests > 0 ? `${plural(odp.requests, 'request')} to Data Platform` : ''}</span>
        </div>
        {events.length > 0 ? (
          <ul className="evlist">
            {events.map((e) => (
              <li key={e.name}>
                <span className="ms">{e.count}×</span>
                <span>
                  <b>{e.name}</b>
                  <span className="cap">{e.keys.length ? e.keys.join(', ') : 'no fields'} · last at {formatMs(e.last)}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="cap">No events yet. A page view is sent as soon as the page loads.</p>
        )}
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

/** How many chips to show before "show all". */
const SHOW = 12

const count = (n: number) => `${n.toLocaleString('en-US')} real-time ${n === 1 ? 'segment' : 'segments'}`

function SegmentsBody({ segs, fxSegments }: { segs: OdpSegments; fxSegments: string[] | null }) {
  const [all, setAll] = useState(false)

  if (segs.state === 'ok') {
    const shown = all ? segs.member : segs.member.slice(0, SHOW)
    return (
      <>
        {segs.member.length > 0 ? (
          <div className="chips" style={{ marginTop: 0 }}>
            {shown.map((n) => (<span key={n} className="pill ok">{n}</span>))}
            {segs.member.length > SHOW && (
              <button type="button" className="pill line" onClick={() => setAll((v) => !v)}>
                {all ? 'Show fewer' : `Show all ${segs.member.length}`}
              </button>
            )}
          </div>
        ) : (
          <p className="plainp">Not in any of the {count(segs.total)} yet.</p>
        )}
        <p className="cap segcap">
          {segs.member.length > 0 ? `In ${segs.member.length} of ${count(segs.total)} in this account. ` : ''}
          Segments update within a couple of minutes of an event.{' '}
          <button type="button" className="lnk" onClick={segs.refresh} disabled={segs.busy}>{segs.busy ? 'Checking…' : 'Check again'}</button>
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
