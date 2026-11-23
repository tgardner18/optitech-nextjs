/**
 * "Behind the Page" DXP Inspector: x-ray markers (server).
 *
 * CompositionRenderer puts one of these in front of each top-level block, and one XrayEnd after
 * the last. They render nothing at all unless the inspector gate is open (lib/inspector/gate.ts),
 * so normal visitors get exactly the same HTML as before. When it is open each marker is an empty,
 * hidden span carrying the block's name and type; the client overlay (Xray.tsx) outlines the
 * elements between one marker and the next. Nothing on the page itself is restyled.
 */
import { inspectorEnabled } from '@/lib/inspector/gate'
import { describeNode } from '@/lib/inspector/summary'

export async function XrayMarker({ node, index }: { node: unknown; index: number }) {
  if (!(await inspectorEnabled())) return null
  const b = describeNode(node, index)
  return (
    <span
      hidden
      aria-hidden="true"
      data-dxi-block={b.key}
      data-dxi-ix={index + 1}
      data-dxi-name={b.name}
      data-dxi-type={b.type}
      data-dxi-kids={b.children}
    />
  )
}

export async function XrayEnd() {
  if (!(await inspectorEnabled())) return null
  return <span hidden aria-hidden="true" data-dxi-end="" />
}
