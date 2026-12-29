// scripts/scrape-grain.js
// grow27 — grain cash bid scraper (orchestrator)
// Runs via GitHub Actions daily at 7am CT.
// Reads data/grain-config.json, writes data/prices/grain/<id>.json + data/prices/grain/index.json.
//
// Architecture:
//   This file handles the common loop (launch browser, delegate parse, write output).
//   Source-specific parsing lives in scripts/grain/<id>.js — each module exports
//   a parse({ id, config, browser }) function returning the standard result shape.
//   If no source-specific module exists, scripts/grain/_default.js is used.
//
// Deps: puppeteer (JS-rendered pages), cheerio (optional HTML parsing).
// ─────────────────────────────────────────────────────────────────────────────

'use strict';

const fs   = require('fs');
const path = require('path');

// Lazy-require heavy deps — installed in GitHub Actions, not locally
let puppeteer;
function ensureDeps() {
  if (!puppeteer) puppeteer = require('puppeteer');
}

const ROOT        = path.join(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, 'data', 'grain-config.json');
const PRICES_DIR  = path.join(ROOT, 'data', 'prices', 'grain');
const INDEX_PATH  = path.join(PRICES_DIR, 'index.json');

// No history limit — keep all scrape dates (monitor file size as data grows)

// ── Futures price by delivery month, from the elevators' own bids ────────────
// Every elevator that posts a basis also gives its futures price: cash minus basis.
// (Yahoo's futures service used to be read here. Its robots.txt disallows every bot.)

const quotes = { corn: {}, beans: {} }; // { corn: { Jan27: [4.385, ...] } }

function collectQuotes(locations) {
  for (const locData of Object.values(locations)) {
    for (const commodity of ['corn', 'beans']) {
      for (const bid of locData[commodity] || []) {
        if (bid.cash == null || bid.basis == null || bid.basisNote) continue;
        (quotes[commodity][bid.delivery] ||= []).push(bid.cash - bid.basis);
      }
    }
  }
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// ── Basis calculation for cash-only sources ─────────────────────────────────
// Uses the futures price other elevators quote for the same delivery month. No quote for
// that month means no basis: a price from another contract month would be wrong.

function fillCalculatedBasis(locations) {
  const ts = new Date().toISOString();
  let filled = 0;

  for (const locData of Object.values(locations)) {
    for (const commodity of ['corn', 'beans']) {
      for (const bid of locData[commodity] || []) {
        const found = quotes[commodity][bid.delivery];
        if (bid.cash == null || bid.basis != null || !found) continue;
        bid.basis = parseFloat((bid.cash - median(found)).toFixed(4));
        bid.basisNote = 'calculated ' + ts;
        filled++;
      }
    }
  }

  return filled;
}

// ── Impossible prices ────────────────────────────────────────────────────────
// Sites post typos (corn basis of -28.38) and we have misread pages (corn at $199). Real
// basis has run from -1.15 to +0.70, so these limits are wide on purpose: they stop
// nonsense, not unusual markets.

const LIMITS = {
  corn:  { minCash: 1, maxCash: 15, maxBasis: 3 },
  beans: { minCash: 3, maxCash: 35, maxBasis: 3 },
};

function dropBadBids(id, locations) {
  let dropped = 0;
  for (const [slug, locData] of Object.entries(locations)) {
    for (const [commodity, limit] of Object.entries(LIMITS)) {
      if (!Array.isArray(locData[commodity])) continue;
      locData[commodity] = locData[commodity].filter(bid => {
        const ok = (bid.cash == null || (bid.cash >= limit.minCash && bid.cash <= limit.maxCash))
          && (bid.basis == null || Math.abs(bid.basis) <= limit.maxBasis);
        if (!ok) {
          dropped++;
          console.warn(`[${id}:${slug}] DROPPED impossible ${commodity} bid: ${bid.delivery} cash ${bid.cash} basis ${bid.basis}`);
        }
        return ok;
      });
    }
  }
  return dropped;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function today() {
  return new Date().toISOString().slice(0, 10);
}

// One entry per day, the latest run wins. Except a failed run: it must not erase prices an
// earlier run read the same day.
function addEntry(grainData, entry) {
  const earlier = grainData.history.find(e => e.date === entry.date);
  if (entry.source !== 'scraped' && earlier?.source === 'scraped') {
    console.warn(`[${grainData.id}] this run failed, keeping today's earlier prices`);
    return;
  }
  grainData.history = grainData.history.filter(e => e.date !== entry.date);
  grainData.history.push(entry);
}

// ── Grain parser loader ──────────────────────────────────────────────────────

const GRAIN_DIR = path.join(__dirname, 'grain');

function loadGrainParser(id) {
  const specific = path.join(GRAIN_DIR, `${id}.js`);
  if (fs.existsSync(specific)) {
    console.log(`[${id}] using custom parser: grain/${id}.js`);
    return require(specific);
  }
  console.log(`[${id}] no custom parser found — using grain/_default.js`);
  return require(path.join(GRAIN_DIR, '_default.js'));
}

// ── Load / save helpers ──────────────────────────────────────────────────────

function loadGrainFile(id, name) {
  const p = path.join(PRICES_DIR, `${id}.json`);
  try {
    const data = JSON.parse(fs.readFileSync(p, 'utf8'));
    console.log(`[${id}] loaded ${p} · history length: ${data.history.length}`);
    return data;
  } catch (e) {
    console.warn(`[${id}] could not load ${p} (${e.message}) — starting fresh`);
    return { id, name, lastUpdated: today(), lastSuccess: null, history: [] };
  }
}

function saveGrainFile(data) {
  const p = path.join(PRICES_DIR, `${data.id}.json`);
  try {
    fs.writeFileSync(p, JSON.stringify(data, null, 2) + '\n');
    console.log(`[${data.id}] wrote ${p} · history length: ${data.history.length}`);
  } catch (e) {
    console.error(`[${data.id}] WRITE FAILED: ${p} — ${e.message}`);
    throw e;
  }
}

// ── Trend helper ─────────────────────────────────────────────────────────────
// Compares most recent nearby corn cash price to the previous day's

function calcTrend(history, commodity = 'corn') {
  const good = [...history]
    .reverse()
    .filter(e => e.source === 'scraped' && e.locations && Object.keys(e.locations).length > 0);
  if (good.length < 2) return null;

  // Find first location with data in both entries
  for (const locKey of Object.keys(good[0].locations)) {
    const cur  = good[0].locations[locKey]?.[commodity]?.[0]?.cash;
    const prev = good[1].locations[locKey]?.[commodity]?.[0]?.cash;
    if (cur != null && prev != null) {
      const diff = cur - prev;
      if (diff >  0.005) return 'up';
      if (diff < -0.005) return 'down';
      return 'flat';
    }
  }
  return null;
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function run() {
  const todayStr = today();
  console.log(`\n=== grow27 grain scraper · ${todayStr} ===`);
  console.log(`ROOT: ${ROOT}`);
  console.log(`CONFIG: ${CONFIG_PATH}`);
  console.log(`PRICES_DIR: ${PRICES_DIR}\n`);

  // Ensure output directory exists
  if (!fs.existsSync(PRICES_DIR)) {
    fs.mkdirSync(PRICES_DIR, { recursive: true });
    console.log(`Created ${PRICES_DIR}`);
  }

  const grainConfig = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  console.log(`Loaded config · ${grainConfig.length} sources\n`);

  const indexOut = [];

  for (const config of grainConfig) {
    const { id, name } = config;

    if (config.disabled) {
      console.log(`\n════ ${id} (${name}) ════ SKIPPED — ${config.disabledReason || 'disabled'}`);
      continue;
    }

    console.log(`\n════ ${id} (${name}) ════`);

    // Check last known robots.txt result (no network call — set by midnight job)
    const { isAllowed } = require('./robots-check');
    if (!isAllowed(id)) {
      console.log(`[${id}] SKIPPED — blocked by robots.txt`);
      continue;
    }

    const grainData = loadGrainFile(id, name);
    const parser = loadGrainParser(id);

    let browser;
    try {
      ensureDeps();
      console.log(`[${id}] launching Puppeteer...`);
      browser = await puppeteer.launch({
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
      });

      const result = await parser.parse({ id, config, browser });

      const locs = result.locations ?? {};
      dropBadBids(id, locs);
      // Fill calculated basis for sources that only provide cash prices. It relies on the
      // sources read before them, so cash-only sources stay below CFS and Ag Partners in the config.
      collectQuotes(locs);
      const basisFilled = fillCalculatedBasis(locs);
      if (basisFilled > 0) console.log(`[${id}] filled calculated basis on ${basisFilled} bids`);

      const entry = {
        date:      todayStr,
        scrapedAt: new Date().toISOString(),
        locations: locs,
        source:    result.source ?? 'scraped',
      };
      if (result.error) entry.error = result.error;
      if (result.source === 'scraped') grainData.lastSuccess = todayStr;

      const locCount = Object.keys(entry.locations).length;
      const firstLoc = locCount > 0 ? Object.keys(entry.locations)[0] : 'none';
      console.log(`[${id}] entry: ${locCount} locations scraped (first: ${firstLoc})`);

      addEntry(grainData, entry);

    } catch (err) {
      console.error(`[${id}] SCRAPE FAILED: ${err.message}`);
      const entry = {
        date:      todayStr,
        locations: {},
        source:    'fetch_failed',
        error:     err.message,
      };
      addEntry(grainData, entry);
    } finally {
      if (browser) await browser.close();
    }

    grainData.lastUpdated = todayStr;
    saveGrainFile(grainData);

    indexOut.push(buildIndexRow(grainData, config));
  }

  fs.writeFileSync(INDEX_PATH, JSON.stringify(indexOut, null, 2) + '\n');
  console.log('\n=== grain index.json updated ===');

  // ── File size warning ───────────────────────────────────────────────────
  checkFileSizes(PRICES_DIR, 5);
}

// ── File size monitor ────────────────────────────────────────────────────────

function checkFileSizes(dir, thresholdMB) {
  const threshold = thresholdMB * 1024 * 1024;
  let warned = false;
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json')) continue;
    const fp = path.join(dir, file);
    const stat = fs.statSync(fp);
    const sizeMB = (stat.size / (1024 * 1024)).toFixed(2);
    if (stat.size > threshold) {
      console.warn(`⚠ SIZE WARNING: ${file} is ${sizeMB} MB (threshold: ${thresholdMB} MB)`);
      warned = true;
    }
  }
  if (!warned) console.log(`File sizes OK (all under ${thresholdMB} MB)`);
}

// ── Build index row from history ─────────────────────────────────────────────

function buildIndexRow(grainData, config) {
  const recent = [...grainData.history]
    .reverse()
    .find(e => e.source === 'scraped' && Object.keys(e.locations).length > 0);

  return {
    id:          config.id,
    name:        config.name,
    url:         config.url,
    lastSuccess: grainData.lastSuccess,
    date:        recent?.date ?? null,
    scrapedAt:   recent?.scrapedAt ?? null,
    locations:   recent?.locations ?? {},
    trend:       calcTrend(grainData.history),
    source:      recent?.source ?? 'pending',
  };
}

// ── Run if executed directly ─────────────────────────────────────────────────

if (require.main === module) {
  run().catch(err => {
    console.error('Fatal:', err);
    process.exit(1);
  });
}

module.exports = { addEntry, collectQuotes, fillCalculatedBasis, dropBadBids };
