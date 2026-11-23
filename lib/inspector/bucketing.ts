/**
 * "Behind the Page" DXP Inspector: where a visitor lands on a test's 0–9999 bucket line.
 *
 * The FX SDK does not report the bucket, only the resulting variation, so the drawer works it out
 * the same way the SDK does: murmurhash3 (seed 1) of `bucketingId + ruleId`, scaled to 0–9999,
 * then looked up in the rule's traffic allocation. tests/inspector.test.ts checks this against
 * the real SDK on a synthetic datafile, and the drawer only shows the marker when this module
 * returns a result. Anything it cannot do exactly (mutually exclusive groups, unknown rules)
 * returns null and the drawer simply omits the marker.
 *
 * Pure: no React, no Next, no SDK import. Runs on the server only when the inspector is on.
 */
import type { Allocation, AllocationRange } from './types'

const HASH_SEED = 1
const MAX_HASH_VALUE = 2 ** 32
const MAX_TRAFFIC_VALUE = 10000

/**
 * 32-bit murmurhash3, byte-for-byte what the SDK's `murmurhash` dependency does: it reads each
 * UTF-16 code unit's low byte (identical to UTF-8 for the ASCII ids the SDK hashes).
 */
export function murmur3(key: string, seed = HASH_SEED): number {
  const c1 = 0xcc9e2d51
  const c2 = 0x1b873593
  const len = key.length
  const blocks = len - (len & 3)
  const byte = (i: number) => key.charCodeAt(i) & 0xff
  let h1 = seed | 0
  let i = 0
  while (i < blocks) {
    let k1 = byte(i) | (byte(i + 1) << 8) | (byte(i + 2) << 16) | (byte(i + 3) << 24)
    i += 4
    k1 = Math.imul(k1, c1)
    k1 = (k1 << 15) | (k1 >>> 17)
    k1 = Math.imul(k1, c2)
    h1 ^= k1
    h1 = (h1 << 13) | (h1 >>> 19)
    h1 = (Math.imul(h1, 5) + 0xe6546b64) | 0
  }
  const rest = len & 3
  if (rest > 0) {
    let k1 = 0
    if (rest >= 3) k1 ^= byte(i + 2) << 16
    if (rest >= 2) k1 ^= byte(i + 1) << 8
    k1 ^= byte(i)
    k1 = Math.imul(k1, c1)
    k1 = (k1 << 15) | (k1 >>> 17)
    k1 = Math.imul(k1, c2)
    h1 ^= k1
  }
  h1 ^= len
  h1 ^= h1 >>> 16
  h1 = Math.imul(h1, 0x85ebca6b)
  h1 ^= h1 >>> 13
  h1 = Math.imul(h1, 0xc2b2ae35)
  h1 ^= h1 >>> 16
  return h1 >>> 0
}

/** 0–9999, the visitor's position for a given `bucketingId + ruleId`. */
export function bucketValue(bucketingKey: string): number {
  return Math.floor((murmur3(bucketingKey) / MAX_HASH_VALUE) * MAX_TRAFFIC_VALUE)
}

interface DfVariation { id?: unknown; key?: unknown }
interface DfRule {
  id?: unknown
  key?: unknown
  groupId?: unknown
  variations?: unknown
  trafficAllocation?: unknown
}
interface DfFlag { key?: unknown; experimentIds?: unknown; rolloutId?: unknown }
interface Datafile {
  featureFlags?: unknown
  experiments?: unknown
  rollouts?: unknown
}

const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])
const text = (v: unknown): string => (typeof v === 'string' ? v : '')

/**
 * Finds the rule that made a decision and works out the visitor's bucket against it.
 * `ruleKey` is the `ruleKey` the SDK returned from decide().
 */
export function computeAllocation(
  datafile: string | object,
  flagKey: string,
  ruleKey: string | null,
  bucketingId: string,
): { ruleType: 'experiment' | 'rollout'; allocation: Allocation | null } | null {
  if (!ruleKey) return null
  let df: Datafile
  try {
    df = typeof datafile === 'string' ? (JSON.parse(datafile) as Datafile) : (datafile as Datafile)
  } catch {
    return null
  }

  const flag = arr<DfFlag>(df.featureFlags).find((f) => f.key === flagKey)
  if (!flag) return null

  const experimentIds = new Set(arr<string>(flag.experimentIds))
  const rollout = arr<{ id?: unknown; experiments?: unknown }>(df.rollouts).find((r) => r.id === flag.rolloutId)

  let rule: DfRule | undefined
  let ruleType: 'experiment' | 'rollout' = 'experiment'
  rule = arr<DfRule>(df.experiments).find((e) => experimentIds.has(text(e.id)) && e.key === ruleKey)
  if (!rule && rollout) {
    rule = arr<DfRule>(rollout.experiments).find((e) => e.key === ruleKey)
    if (rule) ruleType = 'rollout'
  }
  if (!rule) return null

  // Mutually exclusive groups bucket twice (group, then experiment): not modelled, so no marker.
  if (rule.groupId) return { ruleType, allocation: null }

  const ruleId = text(rule.id)
  if (!ruleId) return { ruleType, allocation: null }

  const names = new Map<string, string>()
  for (const v of arr<DfVariation>(rule.variations)) names.set(text(v.id), text(v.key))

  const allocations = arr<{ entityId?: unknown; endOfRange?: unknown }>(rule.trafficAllocation)
    .map((a) => ({ entityId: text(a.entityId), end: Number(a.endOfRange) }))
    .filter((a) => Number.isFinite(a.end))
    .sort((a, b) => a.end - b.end)

  const ranges: AllocationRange[] = []
  let start = 0
  for (const a of allocations) {
    const end = Math.min(MAX_TRAFFIC_VALUE, a.end)
    if (end > start) ranges.push({ key: names.get(a.entityId) || null, start, end })
    start = Math.max(start, end)
  }
  if (start < MAX_TRAFFIC_VALUE) ranges.push({ key: null, start, end: MAX_TRAFFIC_VALUE })

  return { ruleType, allocation: { ranges, bucket: bucketValue(bucketingId + ruleId) } }
}

/** Which variation owns a bucket. null means "not in the test". */
export function variationAtBucket(allocation: Allocation): string | null {
  return allocation.ranges.find((r) => allocation.bucket >= r.start && allocation.bucket < r.end)?.key ?? null
}
