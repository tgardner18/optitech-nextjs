'use client'

/**
 * "Behind the Page" DXP Inspector: a Graph query you can actually read.
 *
 * Graph sends one long minified document with every fragment first and the operation last. This
 * shows the operation first (indented and coloured), and tucks the fragments behind a list where
 * each one opens on its own, with its type and field count. Copy gives you the whole document.
 */
import { useMemo, useState } from 'react'
import { parseGraphql, tokenizeLine, type GqlDef } from '@/lib/inspector/graphql-format'
import { Ic } from './icons'
import { plural } from './ui'

function Code({ def }: { def: GqlDef }) {
  const lines = def.text.split('\n')
  return (
    <pre className="gql" tabIndex={0} aria-label={`${def.kind} ${def.name}`}>
      {lines.map((line, i) => (
        <span className="gl" key={i}>
          <span className="gn" aria-hidden="true">{i + 1}</span>
          <span className="gt">
            {tokenizeLine(line).map((t, j) => (t.kind === 'punc' ? t.text : <span key={j} className={`g-${t.kind}`}>{t.text}</span>))}
          </span>
        </span>
      ))}
      {def.cut && <span className="gl"><span className="gn" aria-hidden="true">…</span><span className="gt g-cut">Shortened here for display</span></span>}
    </pre>
  )
}

export default function GraphQuery({ query }: { query: string }) {
  const defs = useMemo(() => parseGraphql(query), [query])
  const ops = defs.filter((d) => d.kind === 'operation')
  const frags = defs.filter((d) => d.kind === 'fragment')
  const [openFrag, setOpenFrag] = useState<string | null>(null)
  const [showFrags, setShowFrags] = useState(false)
  const [copied, setCopied] = useState(false)

  const copy = () => {
    void navigator.clipboard?.writeText(defs.map((d) => d.text).join('\n\n') || query).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    })
  }

  if (!defs.length) return <pre className="code">{query}</pre>

  return (
    <div className="gq">
      <div className="gq-bar">
        <span className="cap">
          {plural(ops.length || 1, 'operation')} · {plural(frags.length, 'fragment')} · {query.length.toLocaleString('en-US')} characters
        </span>
        <button className="gq-copy" type="button" onClick={copy}>
          <Ic n={copied ? 'check' : 'copy'} />
          {copied ? 'Copied' : 'Copy query'}
        </button>
      </div>

      {ops.length > 0 ? (
        ops.map((d) => (
          <div key={d.name} className="gq-def">
            <div className="gq-h"><span className="gq-k">Query</span><b className="mono">{d.name}</b><span className="cap">asks for {plural(d.fields, 'field')}</span></div>
            <Code def={d} />
          </div>
        ))
      ) : (
        <p className="cap gq-note">The query itself was longer than what is kept here. Its fragments are below.</p>
      )}

      {frags.length > 0 && (
        <div className="gq-def">
          <button className="toggle" type="button" aria-expanded={showFrags} onClick={() => setShowFrags((v) => !v)}>
            {showFrags ? 'Hide' : 'Show'} the {plural(frags.length, 'fragment')} it reuses
            <Ic n="chev" />
          </button>
          {showFrags && (
            <ul className="gq-frags">
              {frags.map((f) => (
                <li key={f.name} className={openFrag === f.name ? 'open' : ''}>
                  <button type="button" aria-expanded={openFrag === f.name} onClick={() => setOpenFrag(openFrag === f.name ? null : f.name)}>
                    <b className="mono">{f.name}</b>
                    <span className="cap">on {f.on} · {plural(f.fields, 'field')}</span>
                    <Ic n="chev" />
                  </button>
                  {openFrag === f.name && <Code def={f} />}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
