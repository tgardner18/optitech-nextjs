/**
 * "Behind the Page" DXP Inspector: a row of connected steps that shows how far something got.
 * Used by the Tests tab (flag, audience, traffic, variation) and the ODP tab (tracker, identity,
 * events, segments). State is never colour alone: a passed step has a tick, the step that held a
 * visitor back has a cross and says so, and steps not reached are dashed.
 */
import type { FlowStep } from '@/lib/inspector/summary'
import { Ic } from './icons'

export default function FlowPath({ steps, label, ghost }: { steps: FlowStep[]; label: string; ghost?: boolean }) {
  return (
    <ol className={`fpath${ghost ? ' ghost' : ''}`} aria-label={label}>
      {steps.map((s, i) => (
        <li key={s.key} className={`fp-s ${s.state}`} style={{ ['--i' as string]: i }}>
          <span className="fp-n" aria-hidden="true">
            {s.state === 'done' ? <Ic n="check" /> : s.state === 'stop' ? <Ic n="close" /> : <i />}
          </span>
          <span className="fp-l">{s.label}</span>
          <span className="fp-v" title={s.value}>{s.value}</span>
          {s.state === 'stop' && <span className="sr">Stopped here.</span>}
          {s.state === 'done' && !ghost && <span className="sr">Passed.</span>}
          {s.state === 'wait' && <span className="sr">Not reached.</span>}
        </li>
      ))}
    </ol>
  )
}
