/**
 * "Behind the Page" DXP Inspector: small shared UI pieces (client-safe, no state).
 */
import type { ReactNode } from 'react'
import type { ProductKey } from '@/lib/inspector/types'
import { Ic, type IconName } from './icons'

export type Product = 'cms' | 'graph' | 'proxy' | 'cmp' | ProductKey

export const PRODUCT_ICON: Record<Product, IconName> = {
  cms: 'cms', graph: 'graph', proxy: 'person', cmp: 'cmp', fx: 'split', web: 'web', odp: 'odp',
}

/** The ThemeManager field that switches each optional product on. */
export const SETUP_FIELD: Record<ProductKey, string> = {
  fx: 'featureExperimentationSdkKey',
  web: 'webExperimentationProjectId',
  odp: 'odpPublicKey',
}

export function Chip({ p, sm, ghost }: { p: Product; sm?: boolean; ghost?: boolean }) {
  return (
    <span className={`pc pc-${p}${sm ? ' sm' : ''}${ghost ? ' ghost' : ''}`}>
      <Ic n={PRODUCT_ICON[p]} />
    </span>
  )
}

export const plain = (s: string | null | undefined) =>
  s ? s.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'n/a'

/** Only let plain colour syntax through into a style attribute. */
export const safeColour = (v: string) => (/^[#a-zA-Z0-9(),.%/\s-]+$/.test(v) ? v : 'transparent')

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * The dashed card shown where a product would be. "Not set up" explains what it would add and
 * which ThemeManager field to fill in; "Unavailable" is for a product that is set up but failed.
 */
export function OffCard({
  p,
  title,
  error,
  field,
  preview,
  children,
}: {
  p: ProductKey
  title: string
  error?: boolean
  field?: string
  /** A dashed sketch of what the product would show here, drawn between the text and the setup hint. */
  preview?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="offcard">
      <div className="top">
        <Chip p={p} ghost />
        <h4>{title}</h4>
        <span className="pill line">{error ? 'Unavailable' : 'Not set up'}</span>
      </div>
      <p>{children}</p>
      {!error && preview}
      {!error && field && (
        <div className="hint">
          <Ic n="plug" />
          <span>
            Add <code className="mono">{field}</code> to the ThemeManager for this site to turn it on.
          </span>
        </div>
      )}
    </div>
  )
}
