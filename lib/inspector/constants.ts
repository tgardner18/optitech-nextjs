/**
 * "Behind the Page" DXP Inspector: gate constants.
 *
 * Edge-safe (no next/headers import) so proxy.ts can share them with the server gate.
 *
 * How the gate works:
 *   1. Visit any page with ?inspect=1 (or ?inspect=open to also open the drawer).
 *      proxy.ts sets a session cookie so the inspector stays on while you click around.
 *   2. ?inspect=0 clears the cookie.
 *   3. proxy.ts strips any incoming INSPECT_HEADER and only sets it itself, so a client
 *      cannot switch the inspector on by sending the header directly.
 *   4. It never runs in CMS draft/preview, and INSPECTOR_DISABLED=1 turns it off entirely.
 */
export const INSPECT_PARAM = 'inspect'
export const INSPECT_COOKIE = 'dxp_inspect'
export const INSPECT_HEADER = 'x-dxp-inspect'
