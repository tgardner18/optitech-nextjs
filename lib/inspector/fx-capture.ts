/**
 * "Behind the Page" DXP Inspector: Feature Experimentation capture (server only).
 *
 * lib/fx/variant-resolver.ts calls startFxCapture() before it decides and finish()/unavailable()
 * afterwards. startFxCapture() returns null (and costs nothing) unless the inspector gate is open,
 * so normal traffic never pays for the decision log, the datafile parse or the bucket maths.
 * Nothing here can throw into the resolver: every step is guarded.
 */
import type { Client, OptimizelyDecision, OptimizelyDecideOption } from '@optimizely/optimizely-sdk'
import { computeAllocation } from './bucketing'
import { getCollector } from './collector'
import { inspectorEnabled } from './gate'
import { redactVariables } from './summary'
import type { FxRecord } from './types'

export interface SegmentResult {
  /** True when the SDK could actually ask ODP (the FX project has the ODP integration). */
  fetched: boolean
  list: string[]
}

export interface FxCapture {
  /** Pass to decide() so the SDK keeps its decision log (INCLUDE_REASONS). */
  decideOptions: OptimizelyDecideOption[]
  /** FX was configured but could not produce a decision (datafile did not load, etc). */
  unavailable(): void
  finish(args: {
    client: Client
    decision: OptimizelyDecision
    userId: string
    attributes: Record<string, string | boolean | number>
    segments: SegmentResult
  }): void
}

// SDK enum is exported type-only from the main entry; runtime values are string literals.
const INCLUDE_REASONS = 'INCLUDE_REASONS' as OptimizelyDecideOption

const UNAVAILABLE_REASON = "Feature Experimentation could not load its configuration, so the original page was served."

export async function startFxCapture(kind: FxRecord['kind'], flagKey: string): Promise<FxCapture | null> {
  try {
    if (!(await inspectorEnabled())) return null
    const stop = getCollector().stopwatch()

    const base = (): FxRecord => ({
      kind, flagKey, enabled: false, variationKey: null, ruleKey: null, ruleType: null, audiences: null,
      reasons: [], ...stop(), segments: [], segmentsFetched: false, fallback: false,
      datafileRevision: null, attributes: {}, variables: null, allocation: null,
    })

    return {
      decideOptions: [INCLUDE_REASONS],

      unavailable() {
        try {
          getCollector().recordFx({ ...base(), fallback: true, reasons: [UNAVAILABLE_REASON] })
        } catch { /* never break a decision */ }
      },

      finish({ client, decision, userId, attributes, segments }) {
        const rec: FxRecord = {
          ...base(),
          enabled: decision.enabled,
          variationKey: decision.variationKey,
          ruleKey: decision.ruleKey,
          reasons: Array.isArray(decision.reasons) ? decision.reasons.slice(0, 40).map(String) : [],
          segments: segments.list.slice(0, 40),
          segmentsFetched: segments.fetched,
          attributes: Object.fromEntries(Object.entries(attributes).map(([k, v]) => [k, String(v)])),
          variables: nonEmpty(redactVariables(decision.variables)),
        }
        try {
          const config = client.getOptimizelyConfig()
          if (config) {
            rec.datafileRevision = config.revision ?? null
            const feature = config.featuresMap?.[decision.flagKey]
            const rule = [...(feature?.experimentRules ?? []), ...(feature?.deliveryRules ?? [])].find((r) => r.key === decision.ruleKey)
            rec.audiences = rule?.audiences?.trim() ? rule.audiences.trim() : null
            const found = computeAllocation(config.getDatafile(), decision.flagKey, decision.ruleKey, userId)
            if (found) {
              rec.ruleType = found.ruleType
              rec.allocation = found.allocation
            }
          }
        } catch { /* keep what we have */ }
        try {
          getCollector().recordFx(rec)
        } catch { /* never break a decision */ }
      },
    }
  } catch {
    return null
  }
}

const nonEmpty = (o: Record<string, unknown> | null) => (o && Object.keys(o).length ? o : null)
