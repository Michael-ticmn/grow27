# Handoff Queue — grow27

Decisions and open items for the next session to pick up.

---

## Completed This Session (v1.184–v1.185)

- [x] CFS towns no longer get each other's prices, the app shows the cash price each buyer posted, and the basis for Jennie-O and POET comes from other elevators' quotes (v1.185).
- [x] Daily Yahoo futures job turned off, because Yahoo's robots.txt disallows every bot. The watchdog and the push tests no longer start it (v1.185).
- [x] Lewiston and Pipestone added, Sleepy Eye back on, steer rows no longer hidden by heifer prices (v1.184).
- [x] Rock Creek parser and history rebuilt, special feeder sales for Central and Lanesboro, Lanesboro bull and cow averages, feeder pick is the newest real sale (2026-12-29Z, no version bump).

### Follow-ups from this session
- [ ] **Lanesboro `staleDays: 14` is temporary.** Remove it from `barns-config.json` once the December 30, 2026 report is in.
- [ ] **The live futures cards still read Yahoo from the visitor's browser.** They need a permitted source. The futures charts stop at 2026-12-28.
- [ ] **CFS history saved before v1.185 can't be trusted** (prices under the wrong towns). It is still in `data/prices/grain/cfs.json`. Decide whether to drop it.
- [ ] **The dairy Charts tab is blank.** `renderDairyCharts()` calls `genLabels()` and `genHistory()`, which don't exist.
- [ ] **Feeder weight estimates are labeled "actual"** when the USDA table can't be loaded.
- [ ] **Rock Creek representative sales** have not parsed since the report layout changed in April 2026.
- [ ] **Not read yet:** Lewiston cow, bull and calf prices (the saved format has no place for them).
- [ ] **Decide:** should a special feeder sale lead a barn's feeder prices for up to two weeks?

## Completed Earlier (v1.181–v1.183)

- [x] Soy margin calculator fixed (v1.183): soy value labels get `sv-` ids instead of colliding `cv-` ids, so `calcSoy()` no longer throws on load. This also turns on, for the first time since v1.53 (2026-03-23), the startup code after `js/app.js:159`: price auto-refresh (5/15 min), weather refresh (30 min) and service worker registration. Closes the top item of the prior PWA review referenced in the UX review item below.

- [x] Relative PWA paths (v1.181): `manifest.json` and `sw.js` no longer hard-code `/grow27/`. Verified in headless Edge at a root origin and under `/grow27/`.
- [x] Removed the unused `azure-pipelines.yml` (v1.182).

## Completed Earlier (v1.178–v1.180)

- [x] Central paused on Actions (v1.180): `skipScrape` in barns-config.json. No fetch and no history writes, but the index row is still built, so the PWA and the staleness check keep seeing Central (alert about 2026-11-24 if nothing new arrives).

- [x] Public site (v1.179): `noopener noreferrer` on all barn directory and drawer report links; client-side Central CORS-proxy fallback removed; `noindex` meta on index.html and generate-icons.html.
- [x] Central Holstein feeder fix (v1.178). An all-N/A Dairy Steers block no longer picks up the Holstein calf "up to" price (2026-11-16 stored 500 instead of N/A).
- [x] Fetch diagnostics (v1.178). `fetchPage()` logs HTTP status, page title, and the text of any page under 10 KB.
- [x] Central backfill on main (`a84ae9c`): 2026-11-11 Wednesday and 2026-11-16 Monday, fetched from a home connection, hogs null. `lastSuccess` now 2026-11-16.
- [x] Central backfill #2 on main (`b11c2e0`, 2026-11-24): 2026-11-18 Wednesday and 2026-11-23 Monday, hogs null. Cleared the staleness failures that started 2026-11-24 01:48Z (3 failed runs); verification dispatch run 45501692212 passed. `lastSuccess` now 2026-11-23, so the next alert is about 2026-12-01. Plain HTTP worked (no browser, honest `grow27-scraper` UA). Main image upscaled 2x before OCR + "up to" normalized to "upto"; every value checked against the report images. Wednesday image had no date line; 2026-11-18 inferred from its Thanksgiving note and the screenshot timestamps.

## Completed Earlier (v1.177)

- [x] Jennie-O parser fixed (v1.177). farmbucks shortened location names ~2026-10-15 ("Atwater Feed Mill" → "Atwater") and the parser matched 0 of 27 rows, so the 2026-11-02 grain runs failed staleness (17d over 14d). Also fixed an older rowspan bug that kept only 1 bid per location. Live-page test: 27/27 rows, 3 locations. Faribault is no longer on the page; see pending decision 0.
- [x] Grain `staleDays` overrides removed for cfs, agp, jennieo, poet (v1.177). DTN feeds for cfs + agp are back (13 locations each on 2026-11-02); the farmbucks outage behind the 14d override lasted only 2026-06-08 to 2026-06-11. All grain sources back on the 3d default. Closes the CFS + AGP handoff and the old farmbucks-outage decision.

## Completed Earlier (v1.175)

- [x] Staleness override for jennieo + poet set to 14d (v1.175). farmbucks.com stopped serving both bid pages ~2026-06-06 (now "No results", zero tables, server-rendered, confirmed via WebFetch from a non-Actions IP — upstream outage, not a code bug). Stops the daily grain-workflow false-alarm failures. **See pending decision below — re-check ~2026-06-19.**

## Completed Prior Session (v1.173–v1.174)

- [x] Staleness check per-barn threshold override — rockcreek set to 14d, default stays 7d barns / 3d grain (v1.173). Resolved false-alarm workflow failures from Rock Creek's irregular publishing cadence.
- [x] Fixed `push-main.ps1` data-sync detection + checkout guard (v1.174). The line-9 `$hasChanges` bug skipped the data-sync commit and a failed checkout fell through to `git reset --hard`, clobbering the local branch ref during promotion.

## Completed Earlier (v1.169)

- [x] Market status fix — correct state shown when Yahoo fetch fails on mobile (v1.168)
- [x] Watchdog workflow fix — added `permissions: actions: write` for workflow_dispatch (v1.169)

## Pending Handoffs

### [ ] [FROM: Code] Central blocked on GitHub Actions runners — OPEN 2026-11-17T21:10Z
- **Symptom:** since 2026-11-11Z the runner gets the same 4,509-byte page for both Central URLs (no report, no og:image). From a home connection both pages and the parser work. See BUILD_LOG v1.178.
- **Confirmed (v1.178 dry run, 2026-11-17T21:07Z):** HTTP 403 "Attention Required! | Cloudflare / Sorry, you have been blocked. You are unable to access weebly.com". A Weebly platform block of GitHub runners in every Azure region since 2026-11-11 between 17:47Z and 19:21Z; nothing changed on the grow27 side.
- **Next:** move only the Central fetch to a home machine (caddie540, planned in the homeauto session). Actions already skips Central via `skipScrape` (v1.180); the home job must bypass that flag and write only `central.json` (the next Actions run rebuilds index.json from it). No self-hosted runner (the repo is public), and no proxies or stealth plugins. Michael decided not to contact Central.
- **Silent window:** the backfill set `lastSuccess` to 2026-11-16, so the staleness alert stays quiet until about 2026-11-23 even while runners are blocked. The 2026-11-18 Wednesday sale is lost unless fixed or captured from home. Suggested: also alert when a barn records `fetch_failed` on two runs in a row.
  - Update 2026-11-24: the alert fired as predicted; Nov 18 + Nov 23 backfilled (`b11c2e0`). Next alert about 2026-12-01 unless the Nov 25 / Nov 30 sales are captured.
- **Found during backfill #2 (2026-11-24), inputs for the home job:**
  - Plain HTTP from home returns the real page (200, ~27 KB) with a non-browser UA. Puppeteer/Edge not needed. The backfill used a fetch-backed stand-in for `browser.newPage().goto()`. Script is now `scripts/backfill-central.js` (usage in its header). Run it with `--root=` pointing at a current main checkout: the UserUpdates copy of `central.json` lags main (still `lastSuccess` 2026-11-16 on 2026-11-24).
  - **Parser OCR accuracy (affects Actions history too, not yet checked):** `central.js` OCRs the main image at 1x. On 2026-11-23/18 that misread Wed beef low (205 read as 208), Mon heifer feeders (265 read as 250, 235 read as 230), and dropped two steer feeder brackets (325, 250). At 2x lanczos3 + sharpen the OCR was exact. But the feeder regexes only match `upto`, which exists only because 1x OCR runs the "up to" cell together, so upscaling alone empties the feeders. Fix both together: upscale the main image and accept `up\s*to`.
  - **No date on the report:** the 2026-11-18 Wednesday image has no "Market Report - date" line. The orchestrator would stamp the run date. The home job needs a fallback (e.g. most recent matching sale day on or before the fetch date).
  - **Feeder card stays on 2026-10-26:** after the backfill, index.json still shows Central `feederDate` 2026-10-26 (7 brackets) over 2026-11-23 (6 brackets). Same root cause as the "Barn feeder data: stale index entry" item below.

### [ ] [FROM: Code] UX review: end to end (logical flow, intuitive use, visual appeal) — FIND DONE 2026-10-06T01:03Z, VERIFY NEXT
- **Ask (Michael, 2026-10-05):** review the website end to end for logical flow, intuitive use and visual appeal; identify and classify suggested updates.
- **Everything lives in** `.claude/ux-review-2026-10-05/` (untracked, local only). Start with `RESUME.md` there.
- **Evidence:** live site v1.175 captured 2026-10-05T21:12Z in headless Edge (throwaway profile): 201 phone/desktop screens across all 26 views, visible text per view, automated audits (text under 11px, contrast, tap targets, console and network errors, load time).
- **Find phase (complete):** 9 reviewers (5 areas + 4 lenses) produced 169 raw findings (P1 36, P2 103, P3 30), none verified yet. Expect heavy duplication across the lens reviewers. Saved as JSON in `results/reviewers-completed-batch1.json` and `-batch2.json`, with readable `findings-batch*-UNVERIFIED.md` indexes. Batch 2 first hit the plan session limit and was re-run after the 7:30 PM CT reset.
- **Related review:** a concurrent session's PWA review (code and pipeline focus, items claimed verified) is copied to `results/prior-pwa-review-2026-10-05.md`. Its top item (FIXED in v1.183, drop it from the verify run): `calcSoy()` throws on every load (`js/app.js:159`), so price auto-refresh, weather refresh and service worker registration never run. Re-verified here: `js/markets.js:1301` writes `sv-sale`, which no markup or code creates (the field renderer makes `s-yield` from `markets.js:148` and uses a `cv-` prefix), and the live capture logged that exact null `textContent` error on every load. The verify step merges it with this review's findings.
- **Next:** run `workflow/verify-findings.js` (merge duplicates including the prior review, adversarially verify each finding, second-check every P1), then write the final classified list (P1/P2/P3 × flow/use/visual × type × effort × UserUpdates/dev lane) back into this file.
- **Usage:** the find phase was heavy, about 4.8M subagent tokens in total: 2.6M in a first run that hit the plan limit while a concurrent desktop + PWA review session was also running, then 2.2M for the re-run. Start the verify run at the beginning of a fresh plan window, with no other heavy session running.

### [x] [FROM: Code] Basis + live CBOT pricing architecture — BUILT, THEN REPLACED in v1.185 (queued 2026-03-25)
- The app computed cash = CBOT + basis, but added every basis to the nearby futures, which was up to 38 cents off for December 2027. It now shows the cash price each buyer posted.
- **To bring it back:** it needs live futures for each delivery month from a source that permits it. Yahoo does not.

### [ ] [FROM: Code] Price history by location — QUEUED 2026-03-30
- **Task:** Add history-by-location views to the PWA so users can see price trends over time per elevator/barn
- **Context:** History limits removed from both scrapers. Data accumulating in `data/prices/grain/<id>.json` and `data/prices/<id>.json`. File sizes monitored at 5 MB threshold.
- **Decision needed:** UI design — chart per location? table view? Which locations/sources first?

---

## Pending Decisions

### 0. Jennie-O Faribault no longer on farmbucks (since ~2026-10-15Z)
- **Status:** farmbucks' Jennie-O MN page now lists only Atwater, Dawson, Perham. `Faribault Mill` stays in `grain-config.json` so it resumes automatically if it returns; it does not affect staleness (that is per source).
- **PWA effect:** the curated `jennyo` buyer (Faribault, `js/markets.js` GRAIN_SCRAPE_MAP) maps to `faribault-mill`, so after v1.177's first good run that card shows its static "call for daily bids" state instead of 2026-10-16 prices.
- **Decision:** (a) leave as is, (b) remove Faribault from config, or (c) find another Faribault source (the AgHost portal is robots-blocked per `scripts/robots-check.js`).

### 1. Hog data display — DEFERRED
- Central parser captures hog data (market hogs, sows, boars) from Wednesday reports. Stored but not displayed. Future build when needed.
- **The stored values are wrong (found 2026-11-17Z).** Checked against the 2026-11-11 report: `marketHogs` null (report: colored 230-290# $55.00 to $65.00, white $40.00 to $52.00), `sows` = the Holstein slaughter range ($185.00 to $195.00, report: $40.00 to $43.00), `boars` = the market cow high ($119.00, report: up to $20.00 / $20.00 to $22.00). The same pattern appears every Wednesday back to at least 2026-10-14. Fix the parser and null or re-derive hog history before displaying hogs.

### 2. Remaining barn parsers — DONE in v1.184
- Pipestone and Lewiston are read. Blue Earth publishes no results online and stays directory only.

### 3. Herd / Fields / Finance modules
- Herd: interactive teaser with pen view preview, recent buys/sales, early access signup. Static demo data only.
- Fields and Finance: placeholder stubs. Decision needed on content and priority.

### 4. ADM Mankato — no dedicated parser
- New Vision covers ADM Mankato as secondary source. No dedicated ADM scraper. Flagged for future.

### 5. Barn scraper runtime — MONITORING
- Runs ~5.5 min total. Sequential Puppeteer + OCR is the bottleneck. Parallelizing could bring to ~1.5 min. Monitoring baseline.

---

## Known Issues

### MVG and Sleepy Eye missing from production indexes (found 2026-10-05T21:12Z, mostly resolved 2026-12-29Z)
- **Resolved:** Sleepy Eye was blocked by a bug in our robots.txt checker and has been read again since v1.184. MVG really is disallowed; the About page says "Not read" since v1.185.
- **Still open:** the staleness check only looks at sources present in index.json (see "Why no alert fired" below).
- origin/main `data/prices/grain/index.json` has no `mvg` entry and `data/prices/index.json` has no `sleepyeye` entry (checked at the 2026-10-05T19:00Z/19:10Z data commits). Both are configured in `data/*-config.json`, and the About page lists both as Active (MVG "3 locations").
- Sleepy Eye has had no new data for six months: origin/main `data/prices/sleepyeye.json` was last written 2026-03-30T12:14Z and its newest sale is 2026-03-25. The cattle trend modal still opens for Sleepy Eye and plots the Mar 11 and Mar 25 sales as an "Increasing" trend (screenshot `cattle-trend-modal-01.png` in the UX review evidence).
- **Why no alert fired:** `scripts/check-staleness.js:61` loops over the entries present in index.json; the config file is read only for `staleDays` overrides (lines 51-59). A configured source that disappears from the index entirely is never checked. Suggested fix: also iterate the config ids and flag any active (non-`pending`, non-`directory`) source missing from the index.
- **Root cause:** robots.txt. origin/main `data/robots-log.json` marks both `mvg` and `sleepyeye` `"allowed": false, "reason": "disallowed by robots.txt"` (checked 2026-10-05T14:14Z), so the scrapers correctly skip them, and they then vanish silently. The concurrent PWA review (`C:\tmp\g27t\reviews\pwa-review-2026-10-05.md`, item 5) reports MVG `Disallow: /markets/` and docs.google.com `Disallow: /` since 2026-03-31 (that date is not re-verified here).
- **Decided:** follow robots.txt always (Michael, 2026-12-28).

### Barn feeder data: stale index entry (FIXED 2026-12-29Z) and suspect Central Holstein history (found 2026-11-17Z)
- **Fixed:** the feeder pick is now the newest sale with at least half as many weight brackets as the fullest sale in the last 30 days. The next bullet describes the old rule.
- `buildIndexRow()` (`scripts/scrape-barns.js`) picks each barn's feeder entry as the one with the most weight brackets in all history, date only as a tie-break. Current `feederDate`: central 2026-10-26, lanesboro 2026-10-09, rockcreek 2026-08-31. The PWA labels it with that date and an age badge, but a newer sale only replaces it if it has at least as many brackets. Suggested: limit candidates to a recent window.
- Central Monday `feeder.holstein` history before v1.178 (2026-08 to 2026-11-09: 320, 390, 230, 300, 255, 380, 245, 500, 420, 265, 110) may hold calf prices from the bug fixed in v1.178. Not verified against the old reports.
- OCR misses some feeder "up to" values (2026-11-16: 3 of 4 misread, e.g. 350.00 read as "53000"), so `feederWeights` is often incomplete. Captured values checked so far are correct.

### Commit messages v1.54–v1.64
- Placeholder messages from PS1 bug. Fixed in v1.65, historical messages lost.

---

## Completed (condensed)

- Rock Creek barn parser — PDF-based, batch YTD — v1.66–v1.82 (2026-03-24)
- Jennie-O parser rewrite — farmbucks.com, cash-only — v1.83–v1.85 (2026-03-24)
- New Vision parser — AgriCharts JSON, 22 locations — v1.87–v1.101 (2026-03-25)
- Lanesboro parser — HTML, Wed slaughter + Fri feeder — v1.106–v1.114 (2026-03-25)
- Yahoo Finance migration — replaced Stooq, cached batch fetch — v1.115 (2026-03-25)
- Cattle charts overhaul — 5yr history, Futures/Auction toggle, seasonal — v1.116 (2026-03-25)
- Al-Corn grain parser — CIH widget, corn only — v1.117–v1.121 (2026-03-26)
- POET parser — farmbucks.com, 3 MN locations — v1.151–v1.154 (2026-03-30)
- Calculated basis for cash-only sources — v1.156–v1.157 (2026-03-30)
- Logo-first grain buyer table — logos, sort bar, links — v1.160 (2026-03-30)
- Grain Charts tab — CBOT futures + buyer basis charts — v1.164 (2026-03-31)
- About page rewrite, page loader, est. badges, CBOT labels — v1.125–v1.126 (2026-03-26)
- CBOT futures scraper — resolved via Yahoo client-side fetch (2026-03-25)
- UI polish — button tabs, location bar, Yahoo Globex fix — v1.165 (2026-03-31)
- Mobile fixes, market status rewrite, location name persist — v1.166 (2026-03-31)
- Delivery month filter, OSM discovery, Request Prices — v1.167 (2026-03-31)
- Market status Yahoo fetch fix — v1.168 (2026-04-02)
