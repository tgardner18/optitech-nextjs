'use client'

/**
 * "Behind the Page" DXP Inspector: Tests tab.
 *
 * Feature Experimentation decisions (server side, with the bucket the visitor landed in),
 * Web Experimentation (in the browser) and the conversions FX has seen. Products that are not
 * set up show a dashed card that says what they would add and which ThemeManager field to fill in.
 */
import { useState } from 'react'
import type { BrowserProbe, Connections, FxRecord, InspectorSnapshot, WebProbe } from '@/lib/inspector/types'
import {
  allocationView,
  fxLabel,
  fxWhy,
  isInTest,
  shortId,
  tallyEvents,
  testsCount,
  webCheckLine,
  webCouldQualify,
  webNote,
  webQualifiesNow,
  webSkipWhy,
} from '@/lib/inspector/summary'
import { Ic } from './icons'
import { Chip, OffCard, SETUP_FIELD, plural } from './ui'

const trim = (n: number) => `${Math.round(n * 10) / 10}`

export default function TestsPanel({
  snapshot,
  conns,
  probe,
}: {
  snapshot: InspectorSnapshot
  conns: Connections
  probe: BrowserProbe
}) {
  const recs = snapshot.fx
  const n = testsCount(snapshot, probe)
  const server = recs.filter(isInTest).length
  const browser = probe.web.active.length
  const anyOn = conns.fx !== 'off' || conns.web !== 'off'
  const conversions = tallyEvents(probe.fxEvents)

  const skippedN = probe.web.skipped.length
  const sub =
    n === 0 && skippedN > 0
      ? 'Web Experimentation checked this page and left you out. The reason is below.'
      : n > 0
      ? [server ? `${plural(server, 'was', 'were')} decided on the server before the page was built` : '', browser ? `${plural(browser, 'ran', 'ran')} in the browser` : '']
          .filter(Boolean)
          .join(', ')
          .replace(/^./, (c) => c.toUpperCase()) + '.'
      : anyOn
        ? 'A test shows up here when this page is linked to a flag, or a Web Experimentation page rule matches it.'
        : 'Neither Feature Experimentation nor Web Experimentation is set up on this site yet.'

  return (
    <>
      <div>
        <h3 className="lead">
          {n > 0 ? (<>You&apos;re in <mark>{plural(n, 'experiment')}</mark> on this page.</>) : skippedN > 0 ? (<>{skippedN > 1 ? `${skippedN} experiments run` : 'An experiment runs'} here, but <mark>not for you</mark>.</>) : (<>No <mark>experiment</mark> is running for you here.</>)}
        </h3>
        <p className="sub">{sub}</p>
      </div>

      {conns.fx === 'off' && (
        <OffCard p="fx" title="Feature Experimentation" field={SETUP_FIELD.fx}>
          It decides which version of a page each visitor gets on the server, before the page is built, so nobody sees a flicker.
        </OffCard>
      )}
      {conns.fx !== 'off' && recs.length === 0 && (
        <div className="card">
          <div className="eb"><Chip p="fx" sm />Feature Experimentation</div>
          <p className="plainp">
            Connected, but this page is not linked to a flag, so everyone sees the original. Link a page by setting its{' '}
            <span className="mono">FxFlagKey</span> in the CMS.
          </p>
        </div>
      )}
      {recs.map((r, i) =>
        r.fallback ? (
          <OffCard key={`${r.flagKey}-${i}`} p="fx" title="Feature Experimentation" error>
            {r.flagKey ? <><span className="mono">{r.flagKey}</span>: </> : null}its configuration did not load, so the original page was served. The page still works.
          </OffCard>
        ) : (
          <FxCard key={`${r.flagKey}-${i}`} rec={r} />
        ),
      )}

      <WebCard web={probe.web} state={conns.web} host={snapshot.host} />

      {conns.fx !== 'off' && (
        <div className="card">
          <div className="eb">Conversions this visit<span className="r">tracked by Feature Experimentation</span></div>
          {conversions.length > 0 ? (
            <table className="evt">
              <thead><tr><th>Event</th><th>Times</th><th>Fields sent</th></tr></thead>
              <tbody>
                {conversions.map((e) => (
                  <tr key={e.name}>
                    <td><b>{e.name}</b></td>
                    <td className="cnt">{e.count}</td>
                    <td className="cap">{e.keys.join(', ') || 'none'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="cap">Nothing yet. Add to bag, sign in or click a call to action and it appears here.</p>
          )}
        </div>
      )}

      <div className="value">
        <Ic n="trend" />
        <b>Value added</b>
        <p>
          {anyOn
            ? 'Marketers launch and measure experiments on the same content they publish, with no release. Server-side tests are decided before the page loads, so visitors never see a flicker.'
            : 'Experimentation plugs into this same site when you are ready: server-side tests with no flicker, and visual tests marketers run without a release.'}
        </p>
      </div>
    </>
  )
}

function FxCard({ rec }: { rec: FxRecord }) {
  const [log, setLog] = useState(false)
  const view = allocationView(rec)
  const why = fxWhy(rec)
  const vars = rec.variables ? Object.entries(rec.variables).slice(0, 6) : []
  const attrs = Object.entries(rec.attributes)
  const side = view ? (view.markerPct > 78 ? ' end' : view.markerPct < 22 ? ' start' : '') : ''

  return (
    <div className="card">
      <div className="eb">
        <Chip p="fx" sm />
        Feature Experimentation
        <span className="r">{rec.datafileRevision ? `datafile rev ${rec.datafileRevision}` : ''}</span>
      </div>
      <div className="flagname">{rec.flagKey}</div>
      <div className="result">
        <span>You got</span>
        <span className="lead"><mark>{fxLabel(rec)}</mark></span>
      </div>

      {view && (
        <>
          <div className="alloc">
            <div className="abar">
              {view.segments.map((s, i) => (
                <div
                  key={i}
                  className={`cell${s.key === null ? ' none' : ''}${s.mine ? ' mine' : ''}`}
                  style={{ width: `${s.pct}%` }}
                  title={`${s.label} · ${trim(s.pct)}%`}
                >
                  <span className="l"><span className="n">{s.label}</span><span className="t">{` · ${trim(s.pct)}%`}</span></span>
                  <span className="p">{`${trim(s.pct)}%`}</span>
                </div>
              ))}
            </div>
            <div className="mtrack" style={{ ['--pos' as string]: `${view.markerPct}%` }}>
              <span className={`marker${side}`} data-label={`You · bucket ${view.bucket.toLocaleString('en-US')}`} />
            </div>
          </div>
          <div className="ascale"><span>0</span><span>5,000</span><span>10,000</span></div>
          <p className="cap legend">{view.segments.map((s) => `${s.label} ${trim(s.pct)}%`).join('  ·  ')}</p>
        </>
      )}

      <div className="why">
        {why.map((w) => (
          <div key={w.label}><b>{w.label}</b><span>{w.text}</span></div>
        ))}
      </div>

      {rec.segmentsFetched && (
        <div className="chips">
          <span className="cap" title="Feature Experimentation only asks Data Platform about the segments this project's audiences use">Matched segments (the ones this project&apos;s audiences use)</span>
          {rec.segments.length > 0
            ? rec.segments.map((s) => (<span key={s} className="pill ok">{s}</span>))
            : <span className="pill line">none yet</span>}
        </div>
      )}
      {vars.length > 0 && (
        <div className="chips">
          <span className="cap">Variables</span>
          {vars.map(([k, v]) => (
            <span key={k} className="pill line"><span className="mono">{k}</span>&nbsp;{typeof v === 'string' ? v : JSON.stringify(v)}</span>
          ))}
        </div>
      )}

      {(rec.reasons.length > 0 || attrs.length > 0) && (
        <>
          <button className="toggle" type="button" aria-expanded={log} onClick={() => setLog(!log)}>
            {log ? 'Hide decision log' : 'Show decision log'}
            <Ic n="chev" />
          </button>
          <div className={`reveal${log ? ' show' : ''}`}>
            <pre className="code">
              {[
                ...rec.reasons,
                ...(attrs.length ? ['', 'Attributes the audiences saw:', ...attrs.map(([k, v]) => `  ${k} = ${v}`)] : []),
              ].join('\n')}
            </pre>
          </div>
        </>
      )}
    </div>
  )
}

function WebCard({ web, state, host }: { web: WebProbe; state: Connections['web']; host: string }) {
  if (state === 'off') {
    return (
      <OffCard p="web" title="Web Experimentation" field={SETUP_FIELD.web}>
        Marketers test copy, layout and images in the browser with a visual editor, with no developer and no release.
      </OffCard>
    )
  }
  if (state === 'err') {
    return (
      <OffCard p="web" title="Web Experimentation" error>
        The snippet did not load, usually because of an ad blocker or a privacy setting. The page kept its default content.
      </OffCard>
    )
  }

  const note = webNote(web, host)
  return (
    <div className="card">
      <div className="eb">
        <Chip p="web" sm />
        Web Experimentation
        <span className="r">{web.projectId ? `project ${web.projectId}` : ''}</span>
      </div>

      {web.state !== 'on' ? (
        <p className="plainp">Waiting for the snippet to load in the browser.</p>
      ) : (
        <>
          {web.active.length > 0 ? (
            <ul className="exlist">
              {web.active.map((a) => (
                <li key={a.id}>
                  <b>{a.name}</b>
                  <span className="pill ok">{a.variation ?? 'active'}</span>
                </li>
              ))}
            </ul>
          ) : web.skipped.length === 0 ? (
            <p className="plainp">No experiment is running for you on this page.</p>
          ) : null}

          {web.skipped.length > 0 && (
            <div className="skips">
              <p className="cap">Runs here, but not for you</p>
              <ul className="exlist">
                {web.skipped.map((x) => (
                  <li key={x.id}>
                    <span className="skn">
                      <b>{x.name}</b>
                      <span className="pill line">{x.why === 'audience' ? 'Not in audience' : x.why === 'traffic' ? 'Not in traffic split' : x.why === 'holdback' ? 'Holdback' : 'Not included'}</span>
                      {x.appUrl && (
                        <a className="skl" href={x.appUrl} target="_blank" rel="noreferrer">Open in Optimizely</a>
                      )}
                    </span>
                    {x.why === 'audience' && x.checks.length > 0 ? (
                      <>
                        <span className="skw">You are not in its audience. It looks at:</span>
                        <ul className="skc">
                          {x.checks.map((c) => {
                            const met = c.tracked && c.seen !== null && c.seen >= c.needs
                            return (
                              <li key={c.name} className={met ? 'met' : !c.tracked ? 'broken' : ''}>
                                <Ic n={met ? 'checkc' : !c.tracked ? 'alert' : 'clock'} />
                                <span>{webCheckLine(c)}</span>
                              </li>
                            )
                          })}
                        </ul>
                        {webQualifiesNow(x) ? (
                          <span className="skr">
                            This browser now meets the audience. Audiences are checked when the page loads, so{' '}
                            <button type="button" className="lnk" onClick={() => window.location.reload()}>reload this page</button>{' '}
                            to be let in.
                          </span>
                        ) : webCouldQualify(x) ? (
                          <span className="skn2">
                            This is what the snippet knew when this page loaded. Just visited one of these in another tab?{' '}
                            <button type="button" className="lnk" onClick={() => window.location.reload()}>Reload this page</button>.
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <span className="skw">{webSkipWhy(x)}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <dl className="kv" style={{ marginTop: 14 }}>
            <div>
              <dt><Ic n="layers" />In the project</dt>
              <dd>{plural(web.experimentCount, 'experiment')} · {plural(web.pageCount, 'page')}</dd>
            </div>
            <div>
              <dt><Ic n="checkc" />Matching this URL</dt>
              <dd>{plural(web.pagesMatching, 'page')}</dd>
            </div>
            <div>
              <dt><Ic n="person" />Visitor ID</dt>
              <dd>
                {web.sameVisitorId === true
                  ? 'Same as the site'
                  : web.sameVisitorId === false
                    ? <>Its own <span className="mono">{shortId(web.visitorId, 6, 4)}</span></>
                    : shortId(web.visitorId, 6, 4)}
              </dd>
            </div>
          </dl>

          {note && (
            <div className="hint"><Ic n="alert" /><span>{note}</span></div>
          )}
        </>
      )}
    </div>
  )
}
