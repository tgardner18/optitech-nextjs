import { draftMode, headers } from 'next/headers'
import { INSPECT_HEADER } from './constants'

/**
 * True when this request should render the DXP Inspector.
 * Server components only. Always false in CMS draft/preview and when INSPECTOR_DISABLED=1.
 */
export async function inspectorEnabled(): Promise<boolean> {
  if (process.env.INSPECTOR_DISABLED === '1') return false
  try {
    if ((await draftMode()).isEnabled) return false
    return (await headers()).get(INSPECT_HEADER) === '1'
  } catch {
    // Outside a request scope (build, static generation): never on.
    return false
  }
}
