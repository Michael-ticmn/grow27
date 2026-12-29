# Build Log — grow27

Chronological record of what was built, when, and why.

---

## v1.185 (2026-12-29T05:01Z)

### CFS Towns, Cash Prices, Basis for Cash-Only Buyers, robots.txt

- **CFS (`scripts/grain/cfs.js`):** the reader took prices from the page before the site had answered for the town it picked, so towns got each other's prices. On Dec 28, 2026 seven of 13 towns were wrong, including St. James, Kenyon and Northfield, which the app shows. It now waits for the site's own reply for that town. CFS history saved before this fix can't be trusted.
- **Cash prices (`js/markets.js`):** the cash table, best-price line and cattle corn card now show the price each buyer posted. They used to add the basis to the nearby futures, which was up to 38 cents off for December 2027. A bid without a basis no longer keeps the previous month's basis, and a delivery month change applies to every buyer.
- **Basis for Jennie-O and POET (`scripts/scrape-grain.js`):** worked out from what other elevators quote for the same delivery month, blank when nobody does. It used one contract for every month and read it from Yahoo, whose robots.txt disallows every bot.
- **Impossible bids** (such as -$28.38 corn) are dropped, and a failed later run no longer replaces the morning's good prices.
- **robots.txt checker:** a refused or unreachable robots.txt keeps the last real answer for 30 days, then blocks. It used to count as permission. Minnesota Valley Grain stays blocked. Also checks the second address some readers use.
- **About page:** Minnesota Valley Grain is "Not read", Jennie-O has 3 towns.

- **Daily futures job turned off:** `Scrape Futures History` read Yahoo. The workflow is disabled on GitHub and the watchdog and the push tests no longer start it. `futures-history.json` stops at Dec 28, 2026, so the futures charts do too.

**Still open:** the live futures cards still read Yahoo from the visitor's browser.

---

## v1.184 (2026-12-29T04:15Z)

### Lewiston and Pipestone Added, Sleepy Eye Back, Hidden Steer Rows Fixed

- **Lewiston (`scripts/barns/lewiston.js`):** new barn. Reads the fat steer and feeder tables on its weekly prices page. Cow, bull and calf prices are not read, because the saved format has no place for them.
- **Pipestone (`scripts/barns/pipestone.js`):** was directory only. Reads the lots on its feeder page (2nd and 4th Thursdays) and its slaughter page (Tuesdays). In a browser the pages hold a second, shortened copy of the text, which the reader drops so lots aren't counted twice. Phone and address corrected from the barn's own site.
- **Sleepy Eye (`scripts/barns/sleepyeye.js`):** rewritten. Tabs are now named "Dec. 19, 2026", columns differ between tabs, and the barn reuses its tabs, so a tab id no longer marks a report as captured. Each price is checked against the sheet's own dollars per head. Unread redirect replies used to keep the scraper from exiting. The reader waits a second between requests (the site's Crawl-delay) and stops on HTTP 403 or 429. The sheet keeps only four sales, so late March through November 2026 is missing.
- **robots.txt checker (`scripts/robots-check.js`):** now follows RFC 9309 (stacked user-agent lines, wildcards, longest rule wins) and checks every report address of a barn. The old version let the last `Disallow: /` win, which wrongly kept Sleepy Eye out from March 30, 2026.
- **App:** a higher heifer price no longer replaces the steer row for the same weight (Rock Creek's 600-700# steers were missing). Heifer and bull rows no longer set the headline feeder price or appear in the lot averages. In the sale calendar "2nd & 4th" applies only to the day it names.
- **Staleness:** `staleDays` 14 for Sleepy Eye, Pipestone and Lewiston.

---

## Special feeder sales added, no version bump (2026-12-29T03:52Z)

### Central Thursday and Lanesboro Special Feeder Sales; Lanesboro Bull and Cow Averages Fixed

- **Central Thursday special feeder sale (`scripts/barns/central.js`):** new reader for the picture on the Thursday page, with its sample lots. Each picture is read at two sizes and only prices that match both times are kept. Central is still fetched from a home connection.
- **Lanesboro special feeder sale (`scripts/barns/lanesboro.js`):** new reader for its own page, saved as "<weekday> Special" so it can't overwrite a regular Friday sale on the same date. The sale date is taken only from the "Head Sold" line, because the page is full of upcoming dates.
- **Lanesboro Wednesday "Top Producers":** animals were sorted into fat cattle, cows and bulls by price and weight. On Dec 16, 2026 that counted 19 bulls when the page had 4. They are now sorted by the page's own section tabs. Averages saved before this date keep the old error, because the original pages were not kept.

---

## Barn data fixes, no version bump (2026-12-29T03:30Z)

### Rock Creek Parser and History Rebuilt; Feeder Pick Is Now the Newest Real Sale

- **Rock Creek parser (`scripts/barns/rockcreek.js`):** "Fed Lambs 110-145 lbs" was stored as beef steers; reprinted special feeder tables were saved under the new report's date; the heading date overrode the filename, so Sep 28, Nov 16 and Dec 7, 2026 were saved over the week before; "800-1,000lbs" rows, the Jun 1 Holstein slaughter line and feeder prices over 600 were dropped. All fixed. Reversed ranges (Oct 19 Holstein, "800-100lbs") are typos in the reports and are skipped.
- **Rock Creek history (`data/prices/rockcreek.json`, main only):** entries from Dec 17, 2025 on were rebuilt from the barn's PDFs. The barn has removed its Nov 16, 2026 PDF, so that sale's prices came from our own saved copy.
- **Feeder pick (`buildIndexRow`):** the newest feeder sale with at least half as many weight brackets as the fullest sale in the last 30 days. It used to be the fullest sale, which could outrank a newer one.
- **Earlier the same week:** the feeder pick was limited to 30 days, Lanesboro's Friday parser accepts a "CWT" suffix, and Lanesboro has a temporary `staleDays` of 14 over the holidays.

**Still open:** Rock Creek representative sales have not parsed since the barn changed its report layout in April 2026.

---

## v1.183 (2026-11-29T19:45Z)

### Soy Margin Calculator Fixed; Startup Code After `calcSoy()` Runs Again

Broken since v1.53 (2026-03-23), when the margin calculator fields moved from hard-coded markup to `renderCalcFields()`.

- **Cause 1, colliding ids:** for grain calculators the renderer named each value label `'cv-' + id` with the `c-`/`s-` prefix stripped, so corn and soy both created `cv-yield`, `cv-seed`, `cv-fert`, `cv-chem`, `cv-land`, `cv-mach`, `cv-sale` and `cv-acres`. `getElementById` returns corn's, so moving a soy slider rewrote the corn label (soy sale to $12.00 changed corn's displayed sale price from $4.30 to $12.00; corn's math was unaffected).
- **Cause 2, missing element:** `calcSoy()` writes `sv-sale`, which no longer existed after v1.53, so it threw `Cannot set properties of null` every time it ran. The soy results never left "—".
- **Knock-on:** the throw happens at `js/app.js:159` during startup, so nothing after it ran: price auto-refresh (5 min open/online, 15 min closed), weather refresh (30 min) and `navigator.serviceWorker.register('sw.js')`. The `calc()` and `calcDairy()` calls at load were skipped too (their other callers were not checked).
- **Fix (`js/markets.js` `renderCalcFields()`, 3 places):** the value label id is now `id.replace(/^([cs])-/, '$1v-')`, so corn keeps `cv-*` and soy gets `sv-*`, which is what `calcSoy()` already expects. No other code referenced the soy `cv-*` ids.

Verified in headless Edge (raw CDP) before and after: before, 8 duplicate ids, soy results "—", two page errors, no SW. After: no duplicate ids, soy shows $470.00/ac cost and $9.40/bu break-even on load, moving the soy sale price updates the soy verdict and leaves the corn label alone, no page errors, SW activated.

**Behavior change for users:** with the page open, futures prices now refresh on their own and the service worker caches the app for offline use, neither of which has happened since March.

---

## v1.182 (2026-11-29T04:00Z)

### Removed Unused `azure-pipelines.yml`

The pipeline file added in v1.181 was never used and is deleted. The `sw.js` comment about relative paths no longer names specific hosts. No app behavior change.

---

## v1.181 (2026-11-29T03:10Z)

### Relative PWA Paths

The manifest and service worker hard-coded `/grow27/`, so they only worked under that path. They are now relative, so the same files work under `/grow27/` (GitHub Pages) and at the root of a domain.

- `manifest.json`: `start_url` and the four shortcuts changed from `/grow27/...` to `./...`, and `scope: "./"` added. On github.io they resolve to the same URLs as before, so installed PWAs keep their identity.
- `sw.js`: every PRECACHE entry is relative (`./`, `./css/style.css`, ...). They resolve against the SW script URL.
- This version also added an `azure-pipelines.yml`; it was never used and was removed in v1.182.

Verified in headless Edge (raw CDP) against a copy of the runtime files served at a root origin and under `/grow27/`: the SW installed and precached all 12 entries at both, the manifest resolved `start_url` and `scope` correctly at both, and there were no same-origin 4xx/5xx responses. Michael checked the page on Live Server at the root.

**Still true after this change:** the app never registers the SW on either host. `calcSoy()` throws at `js/app.js:159`, before the `register('sw.js')` call at line 174 (see the UX review item in HANDOFF_QUEUE). The test above registered it by hand.

---

## v1.180 (2026-11-17T22:15Z)

### Barn Scraper: `skipScrape` Flag, Central Paused on GitHub Actions

Central has returned HTTP 403 (Weebly/Cloudflare block) to every Actions run since 2026-11-11, so each run only added two `fetch_failed` entries to `central.json`. The fetch-failure path also deletes any same-day entry for that sale day before writing, which would wipe data written by a home-connection fetch on the same UTC day.

- `data/barns-config.json`: `central` gets `"skipScrape"`, set to the reason string. Delete the line to resume fetching on Actions.
- `scripts/scrape-barns.js` `run()`: a barn with `skipScrape` is not fetched and its history file is not written, but `buildIndexRow()` still runs, so the PWA keeps showing it and `check-staleness.js` keeps watching it. (The robots.txt skip path `continue`s before the index row and drops the barn from index.json, which is why it was not reused.) With `lastSuccess` 2026-11-16, the staleness alert fires about 2026-11-24 if nothing new arrives.
- Local test in a temp worktree with a stub browser: Central logged `SKIPPED — skipScrape`, `central.json` stayed byte-identical, its rebuilt index row equaled production's, and the staleness check passed.

A home-connection Central job (caddie540) must bypass this flag.

---

## v1.179 (2026-11-17T21:50Z)

### Public Site: No-Referrer on Barn Links, Client-Side Central Fallback Removed, noindex

Three changes to the public Pages site, requested by Michael.

- **Barn outbound links send no referrer.** `rel="noopener noreferrer"` on every barn directory link (`buildBarnDirectory()` extra links: barn websites, DVAuction, LMA, Facebook) and on every barn's drawer "view report" link. Done per link, not with a site-wide `<meta name="referrer">`, because the site calls Nominatim (`js/app.js` reverse geocode) and Overpass from the browser, and Nominatim's usage policy asks browser apps to identify themselves with a Referer. Directions (Google Maps), grain buyer, locker, and dairy plant links are unchanged.
- **Removed `loadCentralLivestockData()`** (the client-side Central scraper through corsproxy.io, allorigins, codetabs), its call in `js/app.js`, and the wrapper in `js/data-loader.js` that re-assigned it. It only ran when index.json lacked Central rep sales, and it parsed `<td>` text, so it could not read the current image-only reports anyway. The barn table is rendered by `data-loader.js` and `loadScrapedBarnData()`, so nothing else changes. The proxy hosts remain in `markets.js` for the Yahoo Finance futures cards and two USDA AMS reports, which do not touch Central.
- **`<meta name="robots" content="noindex">`** on `index.html` and `generate-icons.html`. `/grow27/robots.txt` sits below the host root, so crawlers ignore it. JSON under `/data/` stays crawlable (Pages cannot send X-Robots-Tag), but the same files are public in the GitHub repo either way.

Verified in headless Edge against the live v1.177 site as a baseline: noindex present, Central row still renders from index.json, `loadCentralLivestockData` undefined, all 9 directory links and the drawer link carry `noopener noreferrer`, 0 requests to centrallivestock.com, and console/page errors match the baseline (the existing null `textContent` pageerror plus Yahoo CORS failures).

---

## v1.178 (2026-11-17T21:10Z)

### Central Blocked on Actions Runners: Fetch Diagnostics, Holstein Feeder Fix, Nov 11 + Nov 16 Backfill

**Scrape Auction Barn Prices** failed three runs (2026-11-17T02:15Z manual, 19:00Z, 20:36Z) on the staleness check: `central` last success 2026-11-09, 8 days. Every run since 2026-11-11 recorded `fetch_failed` for both sale days ("no og:image meta tag found"), and the job stayed green until the 7-day limit ran out.

Not a parser or site-layout break. On the Actions runner both Central URLs return the same 4,509-byte page with no report. From a home connection both return HTTP 200, ~32 KB, the correct titles, and the unchanged `central.js` parses both. No scraper code or dependency changes since well before 2026-11-09. The site is Weebly behind Cloudflare (`__cf_bm` Bot Management cookie). Leading hypothesis: Cloudflare challenges data-center IPs. Not yet confirmed. The robots.txt check's HTTP 406 for Central predates the break (also on 2026-11-05 and 2026-11-08), so it is unrelated.

Changes:
- `scripts/scrape-barns.js` `fetchPage()`: logs HTTP status and page title, plus the first 400 characters of text for any page under 10 KB, so the next block page identifies itself in the log.
- `scripts/barns/central.js`: the feeder block now ends at Cow/Calf Pairs, Bred Beef Cows, Hol Fresh, Open Heifers, Springers, or Calves. Before, an all-N/A Dairy Steers block kept reading into Calves and stored the Holstein calf "up to" price as `feeder.holstein` (2026-11-16: 500 instead of N/A). Verified locally against the live 2026-11-16 and 2026-11-11 reports: Holstein feeder now null, every other field unchanged.
- Data backfill, committed straight to main as `a84ae9c` (UserUpdates cannot carry it because `push-main.ps1` overwrites `data/prices/` from main): `central.json` entries for 2026-11-11 Wednesday and 2026-11-16 Monday, fetched from a home connection in headless Edge and parsed with the fixed `central.js`. `hogs` set to null on purpose. `lastSuccess` 2026-11-09 to 2026-11-16, so the staleness alert will not fire again before about 2026-11-23 even if runners stay blocked.

Found, not fixed (see HANDOFF_QUEUE.md): Central hog values are wrong on every Wednesday since at least 2026-10-14; past Monday `feeder.holstein` values are suspect; the index feeder entry is the one with the most weight brackets in all history, not the latest.

---

## v1.177 (2026-11-02T22:45Z)

### Jennie-O Parser Fix (farmbucks renamed locations) + Grain Staleness Overrides Removed

**Scrape Grain Cash Bids** failed both runs on 2026-11-02 (19:51Z, 21:28Z) on the staleness check: `jennieo` last success 2026-10-16, 17 days, over its 14d override. The scrape itself ran and committed data for all other sources.

Not an outage. The farmbucks page still serves 27 corn rows (POET on the same site scraped 26 bids that day), but the parser matched 0 of them:
- **Names changed ~2026-10-15.** The page now shows "Atwater", "Dawson", "Perham" plus a "Compare prices" link, and the parser required the page text to contain the full config name ("Atwater Feed Mill"). **Faribault is no longer listed** on the page.
- **Older bug, found along the way:** the location cell uses `rowspan`, so continuation rows have 2 cells, and the parser skipped every row under 3 cells. Even on good days it stored only the first delivery month per location (4 bids total instead of 27).

Changes:
- `scripts/grain/jennieo.js`: reads continuation rows, takes the name from the cell's `.gpl-bold` span, and matches page and config names in either direction. Config names and slugs are unchanged, so history and the PWA's coordinate and buyer mappings still line up. Verified against the live page in headless Edge: 27/27 rows, 3 locations (Atwater 8 bids, Dawson 7, Perham 12).
- `data/grain-config.json`: removed `staleDays` from `cfs`, `agp` (7d temp, DTN feeds back: 13 locations each on 2026-11-02) and `jennieo`, `poet` (14d, set for a farmbucks outage that lasted 2026-06-08 to 2026-06-11). All grain sources are back on the 3d default. The 14d leash is why this break, which started 2026-10-19, only alerted on 2026-11-02.
- PWA effect: the curated Jennie-O (Faribault) buyer maps to `faribault-mill`, which will drop out of the index on the first good run, so that card returns to "call for daily bids" instead of showing 2026-10-16 prices.

---

## v1.176 (2026-10-07T01:45Z)

### Staleness Check: Temporary 7-Day Override for CFS & Ag Partners (DTN feeds empty)

**Scrape Grain Cash Bids** failed every run from 2026-10-05T20:18Z on the grain staleness check: `cfs` and `agp` last succeeded 2026-10-02T17:36Z. The 2026-10-05T18:55Z run passed only because the data was still under 3 days old; it also captured 0 locations for both.

Upstream, not a parser bug. Verified from a local machine (not an Actions IP) in headless Edge: AGP's DTN API `api.dtn.com/markets/sites/e0172401/cash-bids` returns 200 with `[]`, and CFS's proxy `POST cfscoop.com/DtnCashbidWidget/GetFullDetails` returns an empty string for every location while the dropdown still lists all 13. The other 7 grain sources scrape normally.

- `data/grain-config.json`: added `"staleDays": 7` to `cfs` and `agp`. The check fails when age > limit, so alerts resume on the first run of 2026-10-10Z if still dark, capping the silent data loss at about one week.
- Remove the override once resolved. See HANDOFF_QUEUE.md.

---

## v1.175 (2026-06-10T14:00Z)

### Staleness Check — Per-Source Override for Jennie-O & POET (farmbucks outage)

**Scrape Grain Cash Bids** workflow failed every run from 2026-06-09 on the grain staleness check: `jennieo` and `poet` both had `lastSuccess` 2026-06-05, exceeding the flat 3-day grain threshold.

Investigation confirmed this is an **upstream outage, not a code bug**. Both farmbucks.com pages (`/grain-prices/jennie-o/minnesota`, `/grain-prices/poet`) stopped serving bid data around 2026-06-06 — they now return *"No results — Please try again later"* with zero `<table>` elements. The pages are server-rendered (fbx.js is 4.5KB of UI helpers, no XHR data fetch), and Anthropic WebFetch (a different IP than GitHub Actions) sees the same empty state — so it is **not** Actions-IP bot-blocking. Every other grain source scraped fine in the same run.

- `data/grain-config.json` — added `"staleDays": 14` to the `jennieo` and `poet` entries (same mechanism as rockcreek's barn override, v1.173). Stops the daily false-alarm failures while keeping the parsers and config intact, so both sources resume automatically if farmbucks restores data.
- **Caveat:** this silences the alarm only — it does not restore data. Jennie-O (Atwater, Dawson, Faribault, Perham) and the 3 MN POET plants (Bingham Lake, Lake Crystal, Preston) will keep showing their 2026-06-05 last-good values until farmbucks serves again. `newvision`'s `poet-ashton` is Ashton **IA** — a different plant — so it does not cover the MN POET locations.
- If still dark past ~14 days, the alert re-fires — revisit then (mark directory, remove, or find an alternate source). See HANDOFF_QUEUE.md.

---

## v1.174 (2026-05-29T19:00Z)

### Fix push-main.ps1 — Skipped Data-Sync Commit & Missing Checkout Guard

While promoting v1.173, `push-main.ps1` left the local repo half-reset (recovered, no data lost). Two bugs fixed:
- **Line 9** `$hasChanges = git diff --staged --quiet; $LASTEXITCODE -ne 0` assigned git's empty stdout to `$hasChanges` (always falsy) and only *printed* the exit-code test. The "sync latest scraped data from main" commit was therefore skipped, leaving uncommitted staged files. Split into two statements so `$hasChanges` captures `--quiet`'s exit code (1 = staged changes present).
- **After `git checkout main`** — added an exit guard. Previously a failed checkout (caused by the leftover uncommitted files) fell straight through to `git reset --hard origin/main`, which clobbered the local `UserUpdates` branch ref. Now aborts back to UserUpdates before any reset.

---

## v1.173 (2026-05-29T18:00Z)

### Staleness Check — Per-Barn Threshold Override

**Scrape Auction Barn Prices** workflow failed daily on the staleness check: rockcreek's `lastSuccess` (2026-05-20) exceeded the flat 7-day barns threshold. Investigation confirmed this was a **false alarm** — the scraper is healthy and had Rock Creek's latest report (05-20); the barn simply hadn't published since (irregular publisher, skipped Memorial Day week).

- `data/barns-config.json` — added `"staleDays": 14` to the rockcreek entry
- `scripts/check-staleness.js` — reads optional per-source `staleDays` from the config file (barns-config.json / grain-config.json), overriding the default threshold (7d barns, 3d grain/futures). Default stays sharp for regular barns; only flagged sources get a longer leash. Read from config (not index.json) so it applies without a re-scrape. Error output annotates the per-source limit.
- Rejected GitHub's AI suggestions: "debug the scraper" (nothing broken) and `continue-on-error: true` (would blind the check for *all* barns).

---

## v1.169 (2026-04-05T12:00Z)

### Watchdog Workflow Fix — Permissions for workflow_dispatch

**Watchdog workflow** failed daily with `403 Resource not accessible by integration` when trying to trigger missed scraper runs:
- Added `permissions: actions: write` to `watchdog.yml` — the default `GITHUB_TOKEN` lacked write access to dispatch other workflows
- Watchdog can now successfully trigger `workflow_dispatch` on barns, grain, futures, and robots-check workflows

---

## v1.168 (2026-04-02T15:13Z)

### Market Status Fix — Yahoo Fetch Failure on Mobile

**Market status indicator** showed incorrect state when Yahoo Finance fetch failed on mobile:
- Fixed `cbotMarketState()` to return correct market status even when Yahoo data is unavailable
- Prevents mobile users from seeing stale or wrong market state after a failed fetch

---

## v1.167 (2026-03-31T04:30Z)

### Delivery Month Filter, OSM Discovery, Request Prices

**Delivery month dropdown** — added a delivery month selector to the cash prices table:
- Dropdown defaults to current month, populated from all scraped bid delivery periods (Mar26–Oct27+)
- Switching months re-overlays bids from the full bid array stored on each elevator
- Buyers without a bid for the selected month show "Next: [month]" (only future months, not past)
- Non-standard delivery values normalized: "Cash"/"Spot" → current month, range formats like "Oct-Nov26" → first month ("Oct26")
- Full bid arrays (`_cornBids`, `_beanBids`) now stored on each elevator during scrape overlay

**OSM elevator discovery improvements:**
- Fixed `applyZip()` to call `discoverElevators()` — zip code changes now trigger new OSM searches
- Expanded Overpass keyword list: added `bunge`, `adm`, `cargill`, `gavilon`, `scoular`, `mill`, `terminal`, `storage`, `growmark`, `landus`, `badger`, `country visions`, `united cooperative`
- Removed unnamed silo discovery — anonymous `man_made=silo` nodes without names/contact are not actionable
- Removed hardcoded 'MN' state fallback for discovered elevators
- Single Overpass query (named facilities only) instead of parallel named+silo queries
- `filterElevatorsByRadius()` called after discovery to update status count

**Request Prices for discovered buyers:**
- Discovered elevators without scraped data show "Request Prices" button instead of estimated prices
- mailto link pre-fills facility name, location, and coordinates to Michael@ticmn.com
- Directory cards show same button with "no price data yet" note
- `submissions.md` updated with Price Requests tracking table

---

## v1.166 (2026-03-31T04:00Z)

### Mobile Fixes, Market Status Rewrite, CLAUDE.md Updates

**Location name layout fix** — location name (`#location-status`) was inside `loc-row-top` with `margin-left:auto`, causing it to be obscured by the Radius row below on narrow screens:
- Moved `#location-status` out of `loc-row-top` to its own row between input row and radius row in the `loc-bar` column layout
- Removed `margin-left:auto`, added `.loc-status:empty{display:none}` to collapse gap when empty

**Buyers dropdown mobile overflow fix** — the multi-select checklist was expanding past the right viewport edge on mobile:
- Changed `left:0` → `right:0` so dropdown anchors from the right edge of the Buyers button
- Added `max-width:calc(100vw - 24px)` to hard-cap width within viewport
- Reduced `min-width` from 250px to 220px to match grain basis dropdown

**Market status logic rewrite** — `cbotMarketState()` was reporting "Markets closed" during active Globex evening sessions:
- Root cause: old `toLocaleString` → `new Date()` round-trip for CT timezone conversion is unreliable on some mobile browsers (returns `Invalid Date`, all comparisons become `NaN`, falls through to `'closed'`)
- Replaced with `Intl.DateTimeFormat.formatToParts()` — standards-compliant, no string parsing
- Now models all 5 CBOT session windows explicitly: day session (8:30a–1:20p), evening/overnight (7p–7:45a), maintenance (7:45a–8:30a), daily break (1:20p–7p), weekend (Fri 1:20p–Sun 7p)
- Friday correctly has no evening Globex session after day close
- Sunday correctly opens Globex at 7 PM only

**Location name not appearing fix** — `updateLocationStatus()` was overwriting the city name with just a buyer count every time `filterElevatorsByRadius()` ran:
- Added `userLocName` variable to persist the resolved city name across filter updates
- `updateLocationStatus()` now displays both count and name (e.g., "3 buyers within 50 mi · St. James, MN")
- Fixed in all paths: zip entry, geolocation, default location, and `initLocation()` in app.js

**CLAUDE.md updates** — added `## Browser Usage` and `## Billing & API Usage` sections

---

## v1.165 (2026-03-31T02:00Z)

### UI Polish — Button Tabs, Location Bar, Yahoo Globex Fix

**Tab selectors restyled** — both subtabs (Grain/Cattle/Dairy) and inner tabs (Prices/Buyers/Charts…) redesigned as rounded bordered buttons:
- Subtabs: `border-radius:6px`, `--bg2` fill, gold border + glow on active, emoji icons (🌾 Grain, 🐂 Cattle, 🥛 Dairy), content-width (not full-span)
- Inner tabs: smaller pill-style buttons (`border-radius:5px`), gap spacing between items
- Mobile responsive: horizontal scroll with adjusted padding at 768px and 375px breakpoints

**Location bar restructured** — split into two rows for better mobile alignment:
- Top row: Location label + zip input + Go + "Use My Location" button + location name display
- Bottom row: Radius dropdown + Buyers dropdown
- Geo button: gold-tinted background with crosshair SVG icon + "Use My Location" label (was invisible `⌖` character)
- Location name: shown in bold gold after geolocation or zip lookup (calls `getCityName()` reverse geocode)
- `initLocation()` now displays city name on startup, or "SOUTHERN MN (DEFAULT)" if denied

**Yahoo Finance Globex fix** — electronic session prices were not updating after 7 PM CT:
- Added cache-buster (`&_t=` per-minute timestamp) to prevent CORS proxies from returning stale responses
- Changed API params from `interval=1d` to `interval=1m&includePrePost=true` to capture Globex/electronic session data
- Reduced cache TTL from 10 min to 5 min
- Adaptive refresh: 5 min polling when markets open/online, 15 min when closed (was fixed 15 min)
- Added console logging per ticker (`[yahoo] ZC=F price=456.25 ts=6:20 PM`) for diagnostics

---

## v1.164 (2026-03-31T06:00Z)

### Grain Charts, Location Filtering, Market Status, robots.txt Compliance

**Grain Charts tab** — new Charts tab under Grain with:
- CBOT futures historical chart (corn/soybeans toggle, 7D–5Y range)
- Local buyer basis chart with per-location lines and end-of-line labels
- Location checkbox dropdown (sorted by distance) with Select All / Clear All
- Syncs with buyer selections on Prices tab

**Location & Radius filtering** — replaced Area 1/2 region selector with:
- Zip code input + GPS button for precise location
- Radius dropdown (25/50/75/100/150 mi / All)
- Buyer checkbox dropdown with distance-sorted list
- Cash table filters to checked buyers within radius

**Market status indicator** — replaced misleading "Live data" label with:
- `Markets open` (green pulsing dot) — CBOT day session 8:30a–1:20p CT
- `Markets online` (gold pulsing dot) — Globex electronic session
- `Markets closed` (gray static dot) — daily break + weekends
- Shows actual Yahoo data timestamp ("last check 12:19 PM"), not wall clock

**No fallback basis** — all buyer `cornBasis`/`soyBasis` set to `null`. Prices only display when scraper provides real data. Removed fallback restore logic.

**Website URLs** — added `url` property to all 12 Region A elevators + CV Hope (Region B). Jennie-O updated to AgHost portal URL.

**robots.txt compliance** — new `scripts/robots-check.js` utility:
- Midnight workflow (`check-robots.yml`) fetches robots.txt for all sources daily
- Scrapers read `robots-log.json` (no network call) — skip if blocked
- Watchlist tracks sources that block us (DTN, CME, AgHost) for future unblock detection
- Al-Corn logo background fixed to white

**Watchdog workflow** — new `watchdog.yml` monitors all scheduled workflows:
- Triggers `workflow_dispatch` if a scraper missed its daily run
- Covers grain, barns, futures, and robots-check workflows
- Prevents silent data gaps from GitHub Actions cron skips

**Coordinates for all scraped locations** — added lat/lon for ~45 unmapped grain locations (CFS, NVC, AgP, CHS, Jennie-O) so all locations show distance in charts.

---

## v1.163 (2026-03-31T04:00Z)

### Live Cash Prices — Basis + CBOT Calculation
- **`js/markets.js` — `elevCashPrice()` + `buildCashTable()`** — cash prices now computed as `live CBOT futures + basis` instead of showing static scraped cash values. Prices update every 15 min with Yahoo CBOT feed. Basis remains static (scraped daily).
- **`js/markets.js` — scrape overlay** — when scraper returns empty array for a crop at a location, fallback basis is nulled out (no phantom prices). Pre-init clears fallback basis for all mapped elevators so stale estimates don't flash before scrape loads. Fallback restored on fetch failure.
- **`js/markets.js` — `cornBasisCalculated` / `soyBasisCalculated` flags** — set during overlay when `basisNote` starts with "calculated" (POET, Jennie-O). Distinguishes source-published basis from back-calculated basis.
- **`js/markets.js` — badge system rewrite** — three tiers: green `basis Mar 30 10:07 AM` (scraped from source), amber `basis calc. Mar 30 10:07 AM` (back-calculated from cash), gray `basis est. Mar 30 10:55 AM` (fallback estimate + CBOT time). Tooltips explain: "price updates live with CBOT".
- **`js/markets.js` — `updateGrainInsight()`** — insight strip now uses computed cash (CBOT + basis) for selected buyer and best-price calculations.
- **`js/markets.js` — null safety** — added guards for `cornBasis.toFixed()`, `onElevChange()`, and directory builder when basis is null.
- **`css/style.css`** — added `.barn-src-calc` badge class (amber/corn color) for calculated-basis indicators.

---

## v1.160–v1.162 (2026-03-30T23:00Z)

### Logo-First Grain Buyer Table Redesign
- 8 buyer logos, `BUYER_LOGOS` map, `buyerLogoHtml()` with initials fallback
- `buildCashTable()` rewrite: logo tile + location/buyer + corn/soy cash + basis sublabel + distance + links
- Sort bar: Distance (default), Corn ↓, Soy ↓. About page + How To updated.

---

## v1.151–v1.158 (2026-03-30T16:00Z)

### POET Grain Parser — Farmbucks Rewrite + Markets Wiring
- `scripts/grain/poet.js` rewritten for farmbucks.com. 3 MN locations (Bingham Lake, Lake Crystal, Preston). Corn only.
- Calculated basis for cash-only sources: scraper fetches CBOT at start, computes `basis = cash - CBOT` for POET/Jennie-O.
- History limits removed (grain was 30 days, now unlimited). 5 MB file size warnings added.

---

## v1.150 (2026-03-27T22:00Z)

### #27Herd Teaser — Herd Tab Overhaul
- Full interactive teaser: pen view preview, incoming card, recent buys/sales feeds, early access signup
- Mobile responsive with 500px breakpoint

---

## v1.143–v1.148 (2026-03-27T17:00Z)

### Service Worker + CI Fixes
- SW: Yahoo/CORS proxy domains added to network-only list (were serving stale cached data on mobile PWA)
- `push-main.ps1`: added `git reset --hard origin/main` before merge to handle scraper commits on main
- npm caching: `package.json` + `package-lock.json` added, workflows switched to `npm ci` with `cache: 'npm'`

---

## v1.128–v1.140 (2026-03-27)

### Infrastructure & Parsers
- **Scraper workflow migration** — all 3 workflows run on `main` and commit directly. `push-main.ps1` auto-syncs `data/prices/`. New `test-scrapers.yml` dry-run. Staleness alerts. Upgraded to `actions/checkout@v4`.
- **Sleepy Eye parser fixes** — feeder entry selection picks most brackets, split repSales by category, CBOT timestamp docs.
- **Blue Earth Stockyard** — directory-only entry. About page status colors fixed.

---

## v1.116–v1.126 (2026-03-25 → 2026-03-26)

### Cattle Charts Overhaul (v1.116)
- Real 5-year CME historical data via server-side scraper (`scrape-futures-history.js`), replacing random-walk charts
- Futures/Auction toggle: 4 CME charts + seasonal panel vs multi-barn overlay with insights + sale calendar
- Expanded range buttons (7D–5Y), cattle type discounts applied to charts, real seasonal pattern from 5yr monthly data

### Grain Parsers (v1.117–v1.125)
- **Al-Corn** — CIH widget parser, corn only, Claremont MN, 13 delivery months with basis/futures stored
- **POET** — built for Gradable, blocked by WAF, shelved (later rewritten for farmbucks.com in v1.151)
- **Est. badges** — non-scraped buyers show muted `est.` tag, basis hidden for estimated rows

### Frontend Polish (v1.126)
- About page brand-voice rewrite, page loader overhaul (360px logo, 7s animation, rotating taglines)

### Yahoo Finance Migration (v1.115)
- Replaced Stooq with Yahoo v8 chart API. Cached batch fetch, 200ms stagger, exchange timestamps. 8 tickers.

---

## v1.32–v1.114 (2026-03-22 → 2026-03-25)

### Barn Parsers
- **Central** (v1.32–v1.37) — OCR pipeline: Tesseract.js + sharp, adaptive crop, HOCR column detection, rep sales
- **Rock Creek** (v1.66–v1.82) — PDF parser: `pdf-parse@1.1.1`, two-column regex, three-phase date filter, batch processing
- **Lanesboro** (v1.106–v1.114) — HTML parser: Webflow `<h5>` sequences, Wed slaughter + Fri feeder, Top Producers rep sales

### Grain Parsers
- **CFS** — DTN Cashbid widget, 13 locations
- **MVG** — dynamic widget, Barchart fallback
- **AGP** — dynamic widget, 13 locations
- **CHS** — discovery parser, stacked locations
- **Jennie-O** (v1.83) — rewritten from aghostportal to farmbucks.com, cash-only, 4 MN locations
- **New Vision** (v1.87–v1.101) — AgriCharts JSON API, 22 locations, basis+basisMonth stored

### PWA Frontend (v1.38–v1.101)
- Full markets module: grain/cattle/dairy prices, margin calculators, directories, weather
- Dynamic CBOT labels, scraped CBOT fallback, green/gray/contract badges, canvas charts
- Geolocation sorting, mobile responsive, service worker

### CI/CD (v1.54–v1.65)
- Scraper workflows (barns + grain), PS1 push scripts, npm caching
