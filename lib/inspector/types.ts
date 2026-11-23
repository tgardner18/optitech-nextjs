/**
 * "Behind the Page" DXP Inspector: shared types.
 *
 * Client-safe: no server imports here. The server collector (collector.ts) fills a
 * snapshot, the client drawer (components/inspector) renders it.
 */

/** The Optimizely products a site can optionally have connected. CMS + Graph are always on. */
export type ProductKey = 'fx' | 'web' | 'odp'

/**
 * on  = configured and (as far as we can tell) working
 * off = not configured on this site (no key in the ThemeManager)
 * err = configured, but it failed to load / was blocked
 */
export type ConnState = 'on' | 'off' | 'err'
export type Connections = Record<ProductKey, ConnState>

export interface GraphCall {
  id: number
  /** GraphQL operation name, or 'Query' when the document is anonymous. */
  name: string
  /** ms since the request began */
  startMs: number
  durationMs: number
  /** Approximate response size (JSON length), not wire bytes. */
  bytes: number
  /** Whether the SDK asked for the Next.js data cache (not whether it hit). */
  cacheRequested: boolean
  ok: boolean
  error?: string
  query: string
  variables: Record<string, unknown> | null
}

/** Where the visitor landed on the 0–9999 bucket line, and who owns each stretch of it. */
export interface AllocationRange {
  /** Variation key, or null for the part of the line that is not in the test. */
  key: string | null
  /** 0–10000, start inclusive, end exclusive. */
  start: number
  end: number
}
export interface Allocation {
  ranges: AllocationRange[]
  /** The visitor's bucket (0–9999). */
  bucket: number
}

export interface FxRecord {
  kind: 'content' | 'flag'
  flagKey: string
  enabled: boolean
  variationKey: string | null
  ruleKey: string | null
  /** 'experiment' = an A/B test rule, 'rollout' = a delivery rule, null when unknown. */
  ruleType: 'experiment' | 'rollout' | null
  /** Audience conditions on the rule that decided, in the project's own words, or null. */
  audiences: string | null
  /** The SDK's decision log. Only filled while the inspector is on. */
  reasons: string[]
  startMs: number
  durationMs: number
  /** ODP real-time segments the SDK qualified this visitor for. */
  segments: string[]
  /** True when the SDK could actually ask ODP (the FX project has the ODP integration). */
  segmentsFetched: boolean
  /** True when FX was unavailable and the default was served. */
  fallback: boolean
  datafileRevision: string | null
  /** The user attributes the audiences were evaluated against. */
  attributes: Record<string, string>
  /** Flag variables, clipped. */
  variables: Record<string, unknown> | null
  /** Null whenever it cannot be computed exactly (mutually exclusive groups, unknown rules). */
  allocation: Allocation | null
}

export interface PageInfo {
  typename: string | null
  displayName: string | null
  key: string | null
  version: string | null
  status: string | null
  locale: string | null
  url: string | null
  published: string | null
  fxFlagKey: string | null
  /** CMS variation slug that was served, or null for the original. */
  variation: string | null
}

export interface InspectorSnapshot {
  path: string
  host: string
  locale: string
  /** epoch ms the server began collecting */
  startedAt: number
  /** ms from first collector access until the snapshot was taken */
  settledMs: number
  page: PageInfo | null
  fx: FxRecord[]
  graph: GraphCall[]
  /** Top-level composition nodes of the served page (empty for non-composition pages). */
  blocks: BlockMarker[]
  /** True if more Graph calls happened than we keep. */
  truncated: boolean
}

// ── Browser probes (read from the live page by lib/inspector/probe-read.ts) ───────────────────

/** pending = not heard back yet, on = working, err = blocked or never loaded. */
export type ProbeState = 'pending' | 'on' | 'err'

export interface WebExperimentInfo {
  id: string
  /** Best name the snippet gives us (campaign, then experiment), else "Experiment <id>". */
  name: string
  variation: string | null
}

/** An experiment the snippet evaluated on this page but did not put this visitor in. */
export interface WebSkipped {
  id: string
  name: string
  /** Why the snippet left the visitor out. */
  why: 'audience' | 'traffic' | 'holdback' | 'other'
  /** The snippet's own reason text, as given. */
  reason: string | null
  /** Short plain descriptions of the audience's behavior rules, e.g. "viewed cms_product_page in the last 30 days". */
  rules: string[]
  /**
   * Pages or events the audience counts that this snippet does not include (usually removed by
   * "Trim Unused Pages"). While this is non-empty, nobody can join the audience.
   */
  untracked: string[]
  /** Link to the experiment in the Optimizely app, when the project is known. */
  appUrl: string | null
  /** Each behavior rule of the audience, checked against this browser. */
  checks: WebRuleCheck[]
}

/** One behavior rule ("viewed cms_product_page in the last 30 days") and where this browser stands. */
export interface WebRuleCheck {
  /** Page or event name, without the project-id prefix. */
  name: string
  kind: 'page' | 'event'
  /** False when the snippet does not include this page or event, so it can never be recorded. */
  tracked: boolean
  /** Matching visits/events this browser has recorded inside the rule's time window; null if unknown. */
  seen: number | null
  /** How many the rule needs (usually 1). */
  needs: number
  /** Rule window in days, when it has one. */
  days: number | null
}

export interface WebProbe {
  state: ProbeState
  projectId: string | null
  revision: string | null
  /** Experiments and pages defined in the project (not necessarily running here). */
  experimentCount: number
  pageCount: number
  /** Project pages whose URL rules match this page right now. */
  pagesMatching: number
  /** Hosts that the project's page URL rules point at. */
  targetHosts: string[]
  /** Experiments this visitor is active in on this page. */
  active: WebExperimentInfo[]
  /** Experiments that run on this page but left this visitor out, with the reason. */
  skipped: WebSkipped[]
  visitorId: string | null
  /** True when the snippet uses the same visitor ID as the site's own cookie, null if unknown. */
  sameVisitorId: boolean | null
}

export interface ProbeEvent {
  name: string
  /** ms since the page started loading */
  t: number
  /** Names of the data fields sent (never their values). */
  keys: string[]
}

export interface OdpIdentifier {
  key: string
  /** Masked for display, e.g. "d***@example.com". */
  value: string
}

export interface OdpProbe {
  state: ProbeState
  /** ODP's anonymous visitor ID once the tracker has started. */
  vuid: string | null
  identifiers: OdpIdentifier[]
  events: ProbeEvent[]
  /** Requests the browser made to ODP (attempts: the browser cannot confirm delivery). */
  requests: number
  /** Why it is in the error state, for the drawer to explain. */
  problem: 'blocked' | 'timeout' | 'no-visitor' | null
}

export interface BrowserProbe {
  web: WebProbe
  odp: OdpProbe
  /** Conversion events the FX browser client saw. */
  fxEvents: ProbeEvent[]
}

/** ThemeManager values the drawer shows. Plain strings, passed straight from the CMS. */
export interface ThemeInfo {
  key: string | null
  siteName: string | null
  colors: { label: string; value: string }[]
  primaryFont: string | null
  cornerStyle: string | null
  motion: string | null
  navbar: string | null
  mode: string | null
}

export interface InspectorIdentity {
  visitorId: string | null
  /** e.g. "linkedin / paid_social" or null */
  acquisition: string | null
}

export interface InspectorBootstrap {
  connections: Connections
  /** Which products have a key configured (server view, before browser probes). */
  theme: ThemeInfo | null
  identity: InspectorIdentity
}

/** One top-level node of the page's Visual Builder composition (section, row or block). */
export interface BlockMarker {
  key: string
  /** Content type of the node, e.g. "OT_HeroBlock" or "BlankSection". */
  type: string
  /** Editor-given display name, falling back to the type. */
  name: string
  index: number
  /** Number of nodes nested directly inside (0 for a plain block). */
  children: number
  /** 'block' = a content item placed on the page; 'section' = a Visual Builder structure (section, row, column). */
  kind?: 'block' | 'section'
  /** The display template an editor picked (its key), if any. */
  template?: string | null
  /** The structure's layout (for example "grid" or "outline"), if the CMS reports one. */
  layout?: string | null
  /** Style choices an editor made on the display template, as the CMS stores them. */
  settings?: { key: string; value: string }[]
  /** The content item behind a block (its key, version and last edit), when there is one. */
  content?: { key: string | null; version: string | null; modified: string | null; status: string | null } | null
  /** Blocks and structures nested inside (flattened, capped), so a section can show what it holds. */
  inside?: BlockInside[]
}

export interface BlockInside {
  name: string
  type: string
  kind: 'block' | 'section'
  template: string | null
  settings: { key: string; value: string }[]
  /** Nesting level below the block (1 = directly inside). */
  depth: number
}

// ── Live: webhooks Optimizely sent to this site (PR 3) ─────────────────────────────────────

/** Which product sent the webhook. */
export type WebhookSource = 'graph' | 'fx' | 'cmp'

/**
 * One webhook the site received, already reduced to display-safe facts. Nothing secret, no
 * headers and no raw payload is ever stored: just what the drawer shows.
 */
export interface WebhookEvent {
  id: string
  /** Epoch ms when the site received it. */
  at: number
  source: WebhookSource
  /** Short plain-language headline, e.g. "Published: Home". */
  title: string
  /** One supporting line, or null. */
  detail: string | null
  /** CMS content key (32 hex, no dashes) when the webhook is about one content item. */
  contentKey: string | null
  locale: string | null
  version: string | null
  /** Public URL path of the content, when Graph could tell us. */
  path: string | null
}

/** What /api/inspector/live returns. */
export interface LiveFeed {
  events: WebhookEvent[]
  /** "kv" = shared across serverless instances; "memory" = only this server instance (dev, or no KV). */
  store: 'kv' | 'memory'
  /** Server time, so the client can ask for "since" without clock skew. */
  now: number
}

/** One row in the Live tab: a webhook, or something this browser did. */
export interface LiveItem {
  id: string
  /** Epoch ms. */
  at: number
  product: 'cms' | 'fx' | 'cmp' | 'odp'
  origin: 'webhook' | 'browser'
  title: string
  detail: string | null
  /** True when the webhook is about the page currently on screen. */
  thisPage: boolean
}

/** Real-time segments this visitor is in, read straight from Data Platform in the browser. */
export type OdpSegmentsState =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'ok'; member: string[]; total: number; at: number }
  | { state: 'err'; reason: 'no-key' | 'auth' | 'network' | 'shape'; at: number }
