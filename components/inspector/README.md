# "Behind the page" DXP Inspector

A hidden drawer for demos that tells the story of what Optimizely is doing behind the page you are looking at.

## Turn it on

| Do this | Result |
|---|---|
| Add `?inspect=1` to any URL | Shows the "Behind the page" launcher (bottom left) for this browser session |
| Add `?inspect=open` | Same, and opens the drawer on arrival |
| Press `⌘.` (Ctrl+. on Windows/Linux) or `` ` `` | Open or close the drawer. `Esc` closes it |
| `↑` / `↓` in the tab rail | Move between tabs |
| Press `X` with the drawer open (or use the **X-ray** switch in its header) | X-ray mode on or off: outlines and labels every CMS block on the page. See [X-ray mode](#x-ray-mode) |
| Click the **expand** button in the header | Open the inspector full screen, as a dialog over a dimmed page. Click the dimmed page or the button again to return |
| Drag the drawer's inner edge, or focus it and use `←` / `→` (`Home` resets) | Resize the drawer (520 to 1080px). Double-click the edge to reset |
| Click the **arrow to edge** button in the header | Move the drawer to the other side of the screen. The launcher moves to the opposite corner. Width and side are remembered per browser |
| Add `?inspect=0` | Turns it off again |

It never appears in CMS preview/draft or inside an iframe. Set `INSPECTOR_DISABLED=1` in the environment to remove it from a deployment entirely.

## What it shows

- **Story**: plain-language summary, which products are connected, and how the page came together.
- **CMS**: the page, version, status, linked flag, top-level blocks and theme.
- **Graph**: every Graph call as a waterfall, with variables and the GraphQL. The query opens as an outline: the operation first (indented, with long arguments broken over lines and colour for keywords, variables and types), then the fragments it reuses as a list you open one at a time. **Copy query** copies the whole document.
- **Tests**: one card per experiment, each led by a **decision path**: flag (or page), audience, traffic, variation. Passed steps have a tick, the step that held you back has a cross and says why, and steps not reached are dashed, so you can see at a glance how far a visitor got. Feature Experimentation decisions (flag, variation, rule, audiences, variables, real-time segments, decision log) also get a bucket bar that shows exactly where this visitor landed out of 10,000. Web Experimentation shows its status (loaded, pages matched, active campaigns) and any conversion events as tiles. When an experiment runs on the page but leaves you out, it is listed with the reason (not in the audience, traffic split or holdback) and an "Open in Optimizely" link. For behavioral audiences each rule is a row with what this browser has recorded ("Viewed cms_product_page, in the last 30 days: Not yet"), read from the snippet's own behavior store. That store is loaded when the page loads, so a page visited in another tab only counts after a reload; the tab offers one. If the audience counts visits to pages the snippet does not include (usually because **Trim Unused Pages** is on), those rules read "Can't be recorded" and the tab says how to fix it: **Implementation > Pages > ... > Settings > Override Page Trimming** for each of those pages. Products that are not set up show a dashed sketch of the path they would add.
- **ODP**: how this visit becomes a profile, drawn four ways. A **pipeline** (tracker, identity, events, segments) shows how far the visit got. An **identity graph** puts "You" in the middle with the IDs this browser has (anonymous ID, visitor ID, and any identifiers, masked) as solid nodes and the ones it does not have yet as dashed nodes. A **segment field** draws every real-time audience in the account as a dot and lights the ones this visitor is in ("9 of 1,266"), with the same names as chips below it (hover a chip to find its dot; a dot's place carries no meaning). A **timeline** lists the events this page sent. Submitting a form on the site identifies the visitor (email, name, phone) and sends a `web_form` event, so this tab flips from anonymous to identified (see "Forms and Data Platform" in the root README). Segments are asked of Data Platform directly from the browser with the site's public tracker ID (the one its tracker already uses), so no private key and no Feature Experimentation are needed. It lists every real-time audience in the account, then asks which of them this visitor is in, because Data Platform only reports membership for the names you ask about. Segments update within a couple of minutes of an event; **Check again** re-asks. If the lookup fails the tab says why, and falls back to the segments Feature Experimentation matched (clearly labelled as only the ones this project's audiences use).
- **Live**: webhooks from Optimizely Graph (CMS publishes), Feature Experimentation (datafile changes) and CMP (publishes), mixed with this browser's Data Platform events and conversions, newest first. A publish of the page you are on is marked "This page" with a Reload button. When a webhook arrives with the drawer closed, a toast appears and the launcher shows "1 new".

Products that are not set up on a site (Feature Experimentation, Web Experimentation, Data Platform) show as "Not set up" with the ThemeManager field to fill in. They never raise errors.

## X-ray mode

### What it is

X-ray turns the live page into a labelled map of how it was built in the CMS. Every top-level block in the page's composition gets an outline and a tag showing:

- its **number** (the order it sits in on the page),
- its **display name** as an editor named it in the CMS (for example "Home Hero"),
- its **content type** (for example `OT_HeroBlock`),
- "· N inside" for sections and rows that hold more blocks.

It is the quickest way to show that the page is built from reusable, editor-managed blocks rather than hard-coded, and to point at exactly which block you are talking about. It only draws on top of the page, so nothing on the site moves or changes, and links and buttons still work underneath.

### How to use it

1. Open any page with `?inspect=1` and press `⌘.` (Ctrl+. on Windows/Linux) to open the drawer.
2. Find the **X-ray** switch in the drawer header, next to the dock and close buttons. It shows the number of CMS blocks on the page (hover it for the full description). Click it, or press `X`.
3. **To preview first:** hover the switch (or Tab to it). Every block gets a dashed outline on the page for as long as you stay on it, and nothing is switched on. Click to keep the outlines.
4. Every block is outlined and labelled. Scroll the page and the labels stay in view, even on tall blocks.
5. Close the drawer and x-ray **stays on**, so you get a clean, full-screen view to walk through. An **X-ray on** chip at the bottom of the screen shows it is active.
6. To turn it off, do any one of these: click the switch again (it now reads **X-ray on**), press `X`, press `Esc` (with the drawer closed), or click the ✕ on the chip.

The switch only appears on pages that have CMS blocks to outline. After you click it, the preview stays off until you move away and back, so the dashed outlines never linger once x-ray is off. On narrow screens the switch keeps its title and drops the sentence and the `X` hint.

### Configuration details

Click any x-ray label (or its **i** icon) and a card opens beside it showing how that block or section is configured in the CMS:

- **Kind and type**: a block (content item) or a section (layout structure), and its content type.
- **Template**: the display template an editor picked, in plain words and as its key. Labels also show it, with a count of style choices.
- **Style settings**: each choice an editor made on the template (for example Fill: Glass, Vertical spacing: Medium), as chips. When there are none it says the template defaults apply.
- **Layout and last edit**: for sections the layout type, for blocks when the content item was last edited and its version.
- **Inside**: for sections, every block and styled row or column nested in it, with their templates and style settings.

`Esc` closes the card (a second `Esc` does what it always did). The CMS tab shows the same details: use the arrow at the end of any block row.

To point at one block without outlining the rest:

- Open the **CMS** tab and hover over (or tab to) any block in the list. Only that block is outlined on the page, even with x-ray off.
- Click a block in the list and the page scrolls to it.
- The same tab has an **X-ray the whole page** button, which does what the header switch does.

`X` only does something while the drawer is open or x-ray is already on, so it never takes over the site's own keyboard shortcuts.

**Demo tip:** open the CMS tab and hover down the block list while you talk through the page. Then press `X` and close the drawer to show the whole page broken into blocks.

## How it works

1. `proxy.ts` reads `?inspect` and a session cookie, and sets the `x-dxp-inspect` request header. Any incoming copy of that header is deleted first, so a client cannot switch it on itself.
2. `lib/optimizely.ts` `getClient()` wraps `GraphClient.request()` once (`lib/inspector/instrument.ts`). That single method sits under every SDK helper and the site's own queries, so every Graph call is timed with no change to any caller.
3. A request-scoped collector (`lib/inspector/collector.ts`, one per request via React `cache()`) keeps references and timestamps only. Nothing is serialised unless the gate is open.
4. `app/layout.tsx` mounts `InspectorRoot` inside `<Suspense>`. If the gate is closed it returns `null` immediately. If open, it waits for the page to settle, snapshots, and hands plain data to the client drawer, so it never delays the page itself.
5. The root layout survives client-side navigation, so the drawer calls `router.refresh()` when the route changes to get a fresh snapshot.

### Experiments and Data Platform capture (PR 2)

- Server: `lib/fx/variant-resolver.ts` calls `startFxCapture` (`lib/inspector/fx-capture.ts`) around each decide, with `INCLUDE_REASONS` so the SDK's own decision log is kept. Only runs when the gate is open.
- Bucket bar: `lib/inspector/bucketing.ts` re-computes the SDK's MurmurHash3 bucketing from the datafile so the marker is exact. It is checked against real `decide()` calls in the tests.
- Browser: a small passive recorder (`lib/inspector/probe-script.ts`, injected in `<head>` only when the gate is open) notes `window.zaius` calls, script load results and FX conversion events. It never changes arguments and swallows its own errors. `lib/inspector/probe-read.ts` reads that plus `window.optimizely` and `window.zaius` for the Tests and ODP tabs.
- If an ad blocker stops a script, the tab says so instead of showing empty data. If the Web Experimentation project has no page URL matching this host, the Tests tab says that too.

Pages tell the collector what they served with `recordPage(exp, { variation })` (`app/(site)/page.tsx`, `app/(site)/[...slug]/page.tsx`).

### Real-time segments (ODP tab)

- `lib/inspector/odp-segments.ts` finds the tracker ID and API host from the page's own resource timing (`.../v2/<id>/zaius-min.js`, `https://<host>/v2/zaius.gif`), lists audiences (`{ audiences { edges { node { name } } } }`, cached 10 minutes in `sessionStorage` under a key that holds only the first 6 characters of the ID), then asks `customer(vuid) { audiences(subset: [...]) }` in chunks of 600 names. A failed chunk fails the whole lookup, so a partial list never looks complete.
- `components/inspector/useOdpSegments.ts` runs it only while the drawer is open and the tracker has given the visit an ID.
- Why not Feature Experimentation's `fetchQualifiedSegments`? It sends only the segments its audiences use as `subset`, and skips Data Platform if there are none, so it cannot show the full list. It still appears on the Tests tab, labelled for what it is.
- Only the US host (`api.zaius.com`) has been verified. EU and APAC hosts are read from the tracker's own requests but untested.

### Webhooks and Live (PR 3)

- `POST /api/graph-webhook` receives Graph webhooks (checked against `x-api-key` = `OPTIMIZELY_GRAPH_CALLBACK_APIKEY`). It answers straight away and looks up the page name, type and URL from Graph inside `after()`.
- `app/api/fx-refresh` and `app/api/cmp-publish` also record a summary with `after(() => recordWebhook(...))`. Their existing behaviour is unchanged.
- `lib/inspector/webhook-store.ts` keeps the last 40 summaries (7-day TTL) in a Redis list `dxi:webhooks` over REST (`KV_REST_API_URL`/`KV_REST_API_TOKEN` or `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN`). Without those it uses memory, which is fine locally but not shared across serverless instances. Only short summaries are stored: no payloads, no secrets.
- `GET /api/inspector/live?since=<ms>` returns the feed. It only answers when the inspector cookie is set. The drawer polls it every few seconds (`useLiveFeed.ts`), and stops while the tab is hidden.
- Register the Graph webhook once per deployment:
  `node --env-file=.env.local scripts/inspector/register-graph-webhook.mjs https://<site>/api/graph-webhook` (`--list` and `--remove` also work). It is idempotent.

### X-ray markers

When the gate is open, `lib/CompositionRenderer.tsx` adds an empty, hidden `<XrayMarker>` before each top-level node and an `<XrayEnd>` after it (`components/inspector/XrayMarker.tsx`). They take up no space, so the layout does not move (the tests compare page height and block positions with and without them). `components/inspector/Xray.tsx` measures the content between each pair and draws boxes in its own fixed layer (`.dxi-xray`, `pointer-events: none`). The site's own markup and styles are never touched. With the gate closed nothing is rendered.

## Notes

- Styles are scoped under `.dxi` and keyframes are prefixed `dxi-`. The drawer uses Optimizely brand fonts and colours on purpose rather than the site theme (fonts: `public/inspector-fonts`).
- "cache on" means the SDK asked for the Next.js/Graph cache, not that the response was a cache hit (the SDK does not expose that).
- Unknown values show "n/a". Nothing is invented.
- Tests: `tests/inspector.test.ts` (`yarn test`).
