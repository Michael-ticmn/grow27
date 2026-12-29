// scripts/grain/cfs.js
// Central Farm Service — cash bid scraper
// Parses the DTN Cashbid widget on cfscoop.com.
// Uses Puppeteer to select each location from the dropdown, then reads corn and beans
// from the site's own reply for that location.
//
// Why the reply and not the page: the site answers in under a second or, at random, in about
// 15 seconds. The old reader waited 3 seconds and read whatever table was showing, so a slow
// answer saved one town's prices under another town's name (found 2026-12-28).
// ─────────────────────────────────────────────────────────────────────────────

'use strict';

const cheerio = require('cheerio');

const SELECT = 'select[id*="dtnCashbidDetailLocation"]';
const REPLY_TIMEOUT_MS = 45000;

// ── Helpers ──────────────────────────────────────────────────────────────────

// Normalize location name to a slug for use as a key
function slugify(name) {
  return name.trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

// Parse a cash or basis string like "4.1550" or "-0.5000"
function parseNumber(str) {
  if (!str) return null;
  const val = parseFloat(str.replace(/[^0-9.\-]/g, ''));
  return isNaN(val) ? null : val;
}

// Read corn and beans from one reply. The reply is HTML inside a JSON string: for each
// commodity, a <table name="commodity-ldp"> with its name, then a table of bids
// (Del, Cash, Month, Basis, Chg, Cbot). Returns null if there is no bid table at all.
function parseReply(body) {
  let html = body;
  try {
    const j = JSON.parse(body);
    if (typeof j === 'string') html = j;
  } catch (e) { /* already plain HTML */ }

  const $ = cheerio.load(html);
  if ($('#dtn-bids, table[summary="Cash Bid Offers"]').length === 0) return null;

  const result = {};
  let commodity = null;
  $('tr').each((_, row) => {
    const cells = $(row).children('td, th');
    const text = i => (i < cells.length ? cells.eq(i).text().trim() : '');

    if ($(row).closest('table').attr('name') === 'commodity-ldp') {
      const name = text(0).toUpperCase();
      // Any other commodity must not fall into the one before it
      commodity = name === 'CORN' ? 'corn' : /^(SOY)?BEANS$/.test(name) ? 'beans' : null;
      if (commodity) result[commodity] = [];
      return;
    }

    // Bid rows start with a delivery month (Mar26)
    if (!commodity || cells.length < 4 || !/^[A-Za-z]{3}\d{2}/.test(text(0))) return;
    const cash = parseNumber(text(1));
    if (cash === null) return;
    result[commodity].push({
      delivery:     text(0),
      cash,
      futuresMonth: text(2) || null,
      basis:        parseNumber(text(3)),
      change:       text(4) || null,
      cbot:         text(5) || null, // futures notation, e.g. "465'4s"
    });
  });
  return result;
}

// Pick a location and return the body of the site's reply for that same location
async function fetchLocation(page, value) {
  const isOurs = req => req.url().includes('/GetFullDetails')
    && new URLSearchParams(req.postData() || '').get('SelectedLocation') === value;
  const [res] = await Promise.all([
    page.waitForResponse(r => isOurs(r.request()), { timeout: REPLY_TIMEOUT_MS }),
    page.select(SELECT, value),
  ]);
  if (!res.ok()) throw new Error(`HTTP ${res.status()}`);
  return res.text();
}

// ── Main Parse Function ─────────────────────────────────────────────────────
// Receives: { id, config, browser }
// Returns:  { locations: { [slug]: { corn: [...], beans: [...] } }, source, error }

async function parse({ id, config, browser }) {
  const url = config.url;
  const configLocations = config.locations || [];
  const locations = {};
  let lastError = null;

  console.log(`[${id}] navigating to ${url}`);
  const page = await browser.newPage();

  try {
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
    // Wait for the DTN widget to render
    await page.waitForSelector(SELECT, { timeout: 15000 });
    console.log(`[${id}] page loaded, DTN widget found`);

    // Extra settle time for widget JS
    await new Promise(r => setTimeout(r, 2000));

    // Get all location options from the dropdown
    const dropdownOptions = await page.evaluate(sel =>
      Array.from(document.querySelector(sel).options).map(opt => ({
        value: opt.value,
        text:  opt.textContent.trim(),
      })), SELECT);

    console.log(`[${id}] dropdown has ${dropdownOptions.length} locations: ${dropdownOptions.map(o => o.text).join(', ')}`);

    // Filter to configured locations (or use all if none specified)
    const targetLocations = configLocations.length > 0
      ? dropdownOptions.filter(opt =>
          configLocations.some(cl => cl.name.toLowerCase() === opt.text.toLowerCase())
        )
      : dropdownOptions;

    console.log(`[${id}] will scrape ${targetLocations.length} locations`);

    const failed = [];
    const readOne = async (loc, isRetry) => {
      const slug = slugify(loc.text);
      const started = Date.now();
      try {
        const parsed = parseReply(await fetchLocation(page, loc.value));
        const secs = ((Date.now() - started) / 1000).toFixed(1);
        if (!parsed) throw new Error('reply has no bid table');

        const corn = parsed.corn || [];
        const beans = parsed.beans || [];
        if (corn.length === 0 && beans.length === 0) {
          console.warn(`[${id}:${slug}] no bids posted (${secs}s)`);
          return;
        }
        locations[slug] = { name: loc.text, ...parsed };
        console.log(`[${id}:${slug}] parsed in ${secs}s — corn: ${corn.length} bids, beans: ${beans.length} bids`);
        for (const [label, bids] of [['corn', corn], ['beans', beans]]) {
          if (bids.length > 0) {
            console.log(`[${id}:${slug}]   ${label} nearby: $${bids[0].cash} basis ${bids[0].basis} (${bids[0].delivery})`);
          }
        }
      } catch (locErr) {
        console.error(`[${id}:${slug}] FAILED${isRetry ? ' again, leaving it out' : ''}: ${locErr.message}`);
        if (isRetry) lastError = `${loc.text}: ${locErr.message}`;
        else failed.push(loc);
      }
    };

    for (const loc of targetLocations) {
      await readOne(loc, false);
      // Three misses in a row at the start means the site is down, so stop asking
      if (failed.length === 3 && Object.keys(locations).length === 0) {
        throw new Error('no reply for the first 3 locations');
      }
    }
    // One more try for each location that didn't answer, then it stays out of today's data
    for (const loc of failed) await readOne(loc, true);
  } catch (err) {
    console.error(`[${id}] PAGE LOAD FAILED: ${err.message}`);
    return { locations: {}, source: 'fetch_failed', error: err.message };
  } finally {
    await page.close();
  }

  const locCount = Object.keys(locations).length;
  console.log(`\n[${id}] scrape complete — ${locCount} locations captured`);

  if (locCount === 0) {
    return { locations, source: 'fetch_failed', error: lastError || 'no locations scraped' };
  }

  return { locations, source: 'scraped', error: lastError };
}

module.exports = { parse, parseReply };
