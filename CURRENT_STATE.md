# Current State — grow27

**Version:** 1.185
**Branch:** UserUpdates
**Live site:** https://michael-ticmn.github.io/grow27/ (noindex since v1.179)
**Last updated:** 2026-12-29T05:01Z

---

## Architecture

Single-page PWA served via GitHub Pages. No build step — vanilla HTML/CSS/JS. Manifest and service worker paths are relative (v1.181), so the same files work under `/grow27/` and at the root of a domain.

### Frontend
| Module | File | Status |
|--------|------|--------|
| Navigation & utilities | `js/app.js` (176 lines) | Active |
| Markets (grain/cattle/dairy) | `js/markets.js` (~4,300 lines) | Active — posted cash prices, grain charts, delivery month filter, zip+radius filtering with persistent location name, OSM buyer discovery, Request Prices for undiscovered buyers, market status indicator (Intl-based CT detection, all 5 CBOT session windows), Globex electronic session support |
| Barn data loader | `js/data-loader.js` (82 lines) | Active |
| Herd | `js/herd.js` | Placeholder |
| Fields | `js/fields.js` | Placeholder |
| Finance | `js/finance.js` | Placeholder |

### Data Pipeline
| Component | Schedule | Status |
|-----------|----------|--------|
| Barn scraper (Central, Lanesboro, Rock Creek, Sleepy Eye, Pipestone, Lewiston) | Daily 4am + 7am CT | Running on main |
| Grain scraper (CFS, AGP, CHS, Jennie-O, New Vision, Al-Corn, Crystal Valley, POET) | Mon–Fri 4am + 7am CT | Running on main |
| Staleness check | After each scrape | Fails workflow if source stale (default 7d barns, 3d grain/futures; per-source `staleDays` override in config, currently 14d for rockcreek, sleepyeye, pipestone and lewiston, and 14d for lanesboro temporarily over the holidays. Grain overrides removed v1.177) |
| robots.txt check | Daily midnight CT | Checks all sources + watchlist, writes robots-log.json |
| Watchdog | 14:30 UTC Mon–Fri + 19:00 UTC daily | Triggers missed robots, grain and barn runs via workflow_dispatch |
| Futures history | Off since 2026-12-29Z | Workflow disabled on GitHub because it read Yahoo |
| Test scrapers (dry run) | Push to UserUpdates (path-filtered) | Validates parsers without committing |

### Barn Parsers
| Barn | Parser | Status |
|------|--------|--------|
| Central Livestock (Zumbrota) | `scripts/barns/central.js` | OCR + rep sales, Mon + Wed + special feeder Thu. **Paused on Actions (`skipScrape`, v1.180):** Weebly/Cloudflare returns HTTP 403 to GitHub runners since 2026-11-11Z. Index row still built; sales since 2026-11-11 are read from a home connection. Hog values unreliable |
| Lanesboro Sales Commission | `scripts/barns/lanesboro.js` | Active — HTML parser, Wed (slaughter + Top Producers) + Fri (feeder) + special feeder sales |
| Rock Creek (Pine City) | `scripts/barns/rockcreek.js` | Active — PDF parser, Mon + special feeder Wed, batch. Representative sales not parsed since April 2026 |
| Sleepy Eye | `scripts/barns/sleepyeye.js` | Active — Google Sheets CSV, Wed (slaughter) + Sat (feeder), all new tabs each run. Rewritten v1.184 after being skipped since 2026-03-30Z |
| Pipestone | `scripts/barns/pipestone.js` | Active — HTML lot lists, Tue (slaughter) + 2nd and 4th Thu (feeder) |
| Lewiston | `scripts/barns/lewiston.js` | Active — HTML tables, Thu (slaughter + feeder). Cows, bulls and calves not read |
| Blue Earth Stockyard | none | Directory only — no results published online |

### Grain Parsers
| Source | Parser | Locations | Status |
|--------|--------|-----------|--------|
| CFS | `scripts/grain/cfs.js` | 13 | Active — DTN Cashbid widget. Towns were mixed up before the 2026-12-29Z fix, so older history is unreliable |
| MVG | `scripts/grain/mvg.js` | 3 | Not read — robots.txt disallows it |
| AGP | `scripts/grain/agp.js` | 13 | Active |
| CHS | `scripts/grain/chs.js` | 2 | Active |
| Jennie-O | `scripts/grain/jennieo.js` | 3 | Active, cash-only via farmbucks.com (Atwater, Dawson, Perham). Faribault dropped from farmbucks ~2026-10-15Z; still in config in case it returns |
| New Vision | `scripts/grain/newvision.js` | 22 | Active — AgriCharts JSON API, corn+beans, basis+basisMonth stored |
| Al-Corn | `scripts/grain/alcorn.js` | 1 | Active — CIH widget, corn only, Claremont MN |
| POET | `scripts/grain/poet.js` | 3 | Active — cash-only via farmbucks.com, MN locations (Bingham Lake, Lake Crystal, Preston) |
| Crystal Valley | `scripts/grain/crystalvalley.js` | 7 | Active |

### Overlap / Gap Notes (New Vision)
| New Vision Location | Overlap | Status |
|---------------------|---------|--------|
| CHS Fairmont | `chs.js` | CHS is primary |
| CHS Mankato | `chs.js` | CHS is primary |
| AGP Sheldon | `agp.js` | AGP is primary |
| ADM Mankato | none | **Gap — no dedicated ADM parser. New Vision is only source.** |
| POET Ashton | none | New Vision only |
| MNSP Brewster | none | New Vision only |

### CBOT Futures Display
| Source | Usage | Status |
|--------|-------|--------|
| Yahoo Finance (client-side, `ZC=F` etc.) | Real-time price cards — cached batch fetch, 5-min TTL, Globex electronic session support | Active |
| `data/prices/futures-history.json` | Historical charts + seasonal. The daily job read Yahoo and was turned off 2026-12-29Z | Stops at 2026-12-28 |
| Scraped grain data (CFS, AGP, etc.) | Override — `parseCbotNotation()` extracts CBOT from bid data | Active |

### PWA Modules & Tabs
```
MARKETS
├── Grain: prices, buyers, margin calc, calendar, news
├── Cattle: prices, charts, margin calc, news, barns, lockers
└── Dairy: prices, charts, margin calc, plants, news
HERD — teaser (pen view, buys/sales feeds, early access signup)
FIELDS — placeholder
FINANCE — placeholder
ABOUT — data sources, app info
```

### Key Data Files
- `data/barns-config.json` — 6 barns registered (5 active/pending, 1 directory-only)
- `data/grain-config.json` — 9 sources (all active)
- `data/prices/index.json` — latest barn snapshot
- `data/prices/grain/index.json` — latest grain snapshot
- History files: no cap — 5 MB file size warning in scraper logs

### Refresh Intervals (frontend)
- Futures price cards: Yahoo Finance client-side, cached 5 min (prefetched at startup, includes Globex/electronic session data)
- Grain cash prices: the price each buyer posted, read daily by the scraper
- Futures charts + seasonal: `futures-history.json`, loaded once per session (~264KB, stops at 2026-12-28)
- Scraped grain/barn data: loaded once on init from pre-scraped index
- Weather: every 30 min
