'use client'

/**
 * "Behind the Page" DXP Inspector: Tests tab.
 *
 * One card per experiment, each led by a decision path (flag or page, audience, traffic,
 * variation) so you can see how far the visitor got and, if they were held back, exactly where.
 * Feature Experimentation decides on the server (with the bucket the visitor landed in); Web
 * Experimentation decides in the browser. Products that are not set up show a dashed card with a
 * sketch of what they would add and which ThemeManager field to fill in.
 */
import { useState } from 'react'
import type { BrowserProbe, Connections, FxRecord, InspectorSnapshot, WebExperimentInfo, WebProbe, WebSkipped } from '@/lib/inspector/types'
import {
  allocationView,
  fxLabel,
  fxPath,
  fxWhy,
  isInTest,
  shortId,
  tallyEvents,
  testsCount,
  webActivePath,
  webCouldQualify,
  webNote,
  webQualifiesNow,
  webRuleView,
  webSkippedPath,
  webSkipWhy,
  type FlowStep,
  type RuleState,
} from '@/lib/inspector/summary'
import FlowPath from './FlowPath'
import { Ic, type IconName } from './icons'
import { Chip, OffCard, SETUP_FIELD, plural } from './ui'

const trim = (n: number) => `${Math.round(n * 10) / 10}`

const ghost = (...labels: [string, string][]): FlowStep[] => labels.map(([label, value]) => ({ key: label, label, value, state: 'wait' as const }))
const GHOST_FX = ghost(['Flag', 'Linked to a page'], ['Audience', 'Who qualifies'], ['Traffic', 'How many'], ['Variation', 'What you get'])
const GHOST_WEB = ghost(['Page', 'URL rule'], ['Audience', 'Behavior rules'], ['Traffic', 'The split'], ['Variation', 'Visual change'])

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
      ? 'Web Experimentation checked this page and left you out. The path below shows where.'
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
        <OffCard p="fx" title="Feature Experimentation" field={SETUP_FIELD.fx} preview={<FlowPath ghost steps={GHOST_FX} label="What a Feature Experimentation decision would show" />}>
          It decides which version of a page each visitor gets on the server, before the page is built, so nobody sees a flicker.
        </OffCard>
      )}
      {conns.fx !== 'off' && recs.length === 0 && (
        <div className="card">
          <div className="eb"><Chip p="fx" sm />Feature Experimentation<span className="r">on the server</span></div>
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
            <ul className="convs">
              {conversions.map((e) => (
                <li key={e.name}>
                  <b className="cn">{e.count}</b>
                  <span className="ct"><b>{e.name}</b><span className="cap">{e.keys.length ? `sends ${e.keys.join(', ')}` : 'no fields'}</span></span>
                </li>
              ))}
            </ul>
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
  const because = fxWhy(rec)[0].text
  const vars = rec.variables ? Object.entries(rec.variables).slice(0, 6) : []
  const attrs = Object.entries(rec.attributes)
  const side = view ? (view.markerPct > 78 ? ' end' : view.markerPct < 22 ? ' start' : '') : ''
  const steps = fxPath(rec)
  const held = steps.find((s) => s.state === 'stop')
  const kind = rec.ruleType === 'experiment' ? 'A/B test' : rec.ruleType === 'rollout' ? 'Delivery rule' : 'Rule'

  return (
    <div className="card">
      <div className="eb">
        <Chip p="fx" sm />
        Feature Experimentation
        <span className="r">{rec.datafileRevision ? `server · datafile rev ${rec.datafileRevision}` : 'on the server'}</span>
      </div>
      <div className="flagname">{rec.flagKey}</div>

      <FlowPath steps={steps} label={`How this visitor moved through ${rec.flagKey}`} />

      <div className={`verdict${held ? ' out' : ''}`}>
        <span className="vk">{held ? 'You are seeing' : 'You got'}</span>
        <span className="lead"><mark>{fxLabel(rec)}</mark></span>
        {rec.ruleKey && <span className="vr">{kind} <span className="mono">{rec.ruleKey}</span></span>}
      </div>
      <p className="because"><b>{held ? `Held back at ${held.label.toLowerCase()}.` : 'Why you:'}</b> {held ? (held.key === 'traffic' ? 'Your bucket falls outside the share of visitors in the test.' : 'This visitor does not match the audience.') : because}</p>

      {view && (
        <>
          <div className="alloc">
            <div className="abar">
              {view.segments.map((s, i) => (
                <div
                  key={i}
                  className={`cell${s.key === null ? ' none' : ''}${s.mine ? ' mine' : ''}`}
                  style={{ width: `${s.pct}%` }}
                  title={`${s.label} \u00b7 ${trim(s.pct)}%`}
                >
                  <span className="l"><span className="n">{s.label}</span><span className="t">{` \u00b7 ${trim(s.pct)}%`}</span></span>
                  <span className="p">{`${trim(s.pct)}%`}</span>
                </div>
              ))}
            </div>
            <div className="mtrack" style={{ ['--pos' as string]: `${view.markerPct}%` }}>
              <span className={`marker${side}`} data-label={`You \u00b7 bucket ${view.bucket.toLocaleString('en-US')}`} />
            </div>
          </div>
          <div className="ascale"><span>0</span><span>5,000</span><span>10,000</span></div>
          <p className="cap legend">Each visitor is hashed into one of 10,000 buckets. Yours is {view.bucket.toLocaleString('en-US')}.</p>
        </>
      )}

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

const RULE_ICON: Record<RuleState, IconName> = { met: 'checkc', open: 'clock', broken: 'alert', unknown: 'info' }

/** The audience's behavior rules as meters: what each asks for and how far this browser is. */
function AudienceRules({ x }: { x: WebSkipped }) {
  const views = x.checks.map(webRuleView)
  return (
    <>
      <p className="xwhy">
        {views.length > 1 ? 'The audience lets in anyone who meets any one of these:' : 'The audience needs:'}
      </p>
      <ul className="rules">
        {views.map((v) => (
          <li key={v.name} className={`rule ${v.state}`}>
            <span className="rn"><Ic n={RULE_ICON[v.state]} /></span>
            <span className="rt">
              <span>{v.verb} <b className="mono">{v.name}</b></span>
              {v.window && <span className="cap">{v.window}</span>}
            </span>
            <span className="rm">
              {v.state !== 'broken' && v.state !== 'unknown' && (
                <span className="pips" aria-hidden="true">
                  {Array.from({ length: Math.min(v.needs, 5) }, (_, i) => (<i key={i} className={i < v.seen ? 'on' : ''} />))}
                </span>
              )}
              <span className="rbadge">{v.badge}</span>
            </span>
            <span className="sr">{v.state === 'broken' ? 'The snippet does not include this, so it is never recorded.' : `${v.seen} of ${v.needs} recorded.`}</span>
          </li>
        ))}
      </ul>
    </>
  )
}

function SkippedExperiment({ x }: { x: WebSkipped }) {
  const reload = (label: string) => (
    <button type="button" className="lnk" onClick={() => window.location.reload()}>{label}</button>
  )
  return (
    <li className="xp">
      <div className="xph">
        <b>{x.name}</b>
        <span className="pill line">{x.why === 'audience' ? 'Not in audience' : x.why === 'traffic' ? 'Not in traffic split' : x.why === 'holdback' ? 'Holdback' : 'Not included'}</span>
        {x.appUrl && (<a className="skl" href={x.appUrl} target="_blank" rel="noreferrer">Open in Optimizely</a>)}
      </div>
      <FlowPath steps={webSkippedPath(x)} label={`Why you are not in ${x.name}`} />
      {x.why === 'audience' && x.checks.length > 0 ? (
        <>
          <AudienceRules x={x} />
          {webQualifiesNow(x) ? (
            <p className="xnote go">
              This browser now meets the audience. Audiences are checked when the page loads, so {reload('reload this page')} to be let in.
            </p>
          ) : webCouldQualify(x) ? (
            <p className="xnote">
              This is what the snippet knew when this page loaded. Just visited one of these in another tab? {reload('Reload this page')}.
            </p>
          ) : null}
        </>
      ) : (
        <p className="xwhy">{webSkipWhy(x)}</p>
      )}
    </li>
  )
}

function ActiveExperiment({ a }: { a: WebExperimentInfo }) {
  return (
    <li className="xp">
      <div className="xph">
        <b>{a.name}</b>
        <span className="pill ok">{a.variation ?? 'active'}</span>
      </div>
      <FlowPath steps={webActivePath(a)} label={`How you got into ${a.name}`} />
    </li>
  )
}

function WebCard({ web, state, host }: { web: WebProbe; state: Connections['web']; host: string }) {
  const [more, setMore] = useState(false)

  if (state === 'off') {
    return (
      <OffCard p="web" title="Web Experimentation" field={SETUP_FIELD.web} preview={<FlowPath ghost steps={GHOST_WEB} label="What a Web Experimentation decision would show" />}>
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
        <span className="r">{web.projectId ? `browser · project ${web.projectId}` : 'in the browser'}</span>
      </div>

      {web.state !== 'on' ? (
        <p className="plainp">Waiting for the snippet to load in the browser.</p>
      ) : (
        <>
          {web.active.length + web.skipped.length > 0 ? (
            <ul className="xps">
              {web.active.map((a) => (<ActiveExperiment key={a.id} a={a} />))}
              {web.skipped.map((x) => (<SkippedExperiment key={x.id} x={x} />))}
            </ul>
          ) : (
            <p className="plainp">No experiment is running for you on this page.</p>
          )}

          {note && (
            <div className={`hint${web.skipped.some((x) => x.untracked.length > 0) ? ' warn' : ''}`}><Ic n="alert" /><span>{note}</span></div>
          )}

          <button className="toggle" type="button" aria-expanded={more} onClick={() => setMore(!more)}>
            {more ? 'Hide project details' : 'Show project details'}
            <Ic n="chev" />
          </button>
          <div className={`reveal${more ? ' show' : ''}`}>
            <dl className="kv">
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
          </div>
        </>
      )}
    </div>
  )
}
