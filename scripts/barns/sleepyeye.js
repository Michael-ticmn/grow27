// scripts/barns/sleepyeye.js
// Sleepy Eye Auction Market — Sleepy Eye MN
// Parses market reports from a published Google Sheet embedded via iframe.
//
// The WordPress page embeds a Google Sheets pubhtml via Advanced iFrame plugin.
// Each sheet tab is a sale report named by date (e.g. "March 3, 2026").
// Tab names don't always match the report date inside the sheet.
//
// Strategy:
//   1. Discover all sheet tabs (name + gid) from the pubhtml page
//   2. Skip tabs whose date is already in history with prices. The barn overwrites its few
//      tabs with each new sale, so a gid does NOT identify a report.
//   3. Fetch the CSV of the other tabs, one per second (robots.txt Crawl-delay: 1)
//   4. Return batch entries for all new tabs (like Rock Creek's PDF batch)
//
// CSV layout: a "CATTLE - ..." title, a header row (Descr | Head | Avg_Wt | $ / CWT | $ / Head)
// and one row per lot. Merged cells leave empty columns and a hay table can sit to the right,
// so columns are found from each header row, never by position.
//
// The last word of the description says what was sold (section titles change between reports):
//   Fats, FatHfr, FatStr      slaughter
//   FStr, FHfr, FSt-Hf, FBull feeder steers, heifers, mixed, bulls
//   SLCow, Bull               cow and bull lot averages
//   anything else             skipped (bred cattle, baby calves, stags)
// The first word gives the breed: Hol/BrnSws/Jers = holstein, DairyX = crossbred, else beef.
// ─────────────────────────────────────────────────────────────────────────────

'use strict';

const fs    = require('fs');
const path  = require('path');
const https = require('https');
const http  = require('http');

const DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

const ROOT       = path.join(__dirname, '..', '..');
const PRICES_DIR = path.join(ROOT, 'data', 'prices');

// Google Sheets published spreadsheet base URL
const SHEETS_BASE = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vR21gPJvWlLmM010wpiEW3Q1XSr_Sel4aguwc3oadClksTc8BEoqktTIQIms5MW2XeVpzNsNVOPQyeI/pub';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// ── Sheet tab discovery ─────────────────────────────────────────────────────
// The pubhtml page JS contains tab metadata: name + gid.
// Tab names are dates like "March 3, 2026" or "Dec. 19, 2026".

function discoverSheets(html, id) {
  const tabs = [];
  const re = /name:\s*"([^"]+)"[^}]*?gid:\s*"(\d+)"/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const [, name, gid] = m;
    const dm = name.match(/^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/i);
    const month = dm ? MONTHS.indexOf(dm[1].toLowerCase()) + 1 : 0;
    const tabDate = month ? `${dm[3]}-${String(month).padStart(2, '0')}-${dm[2].padStart(2, '0')}` : null;
    tabs.push({ name, gid, tabDate });
    console.log(`[${id}] sheet tab: "${name}" → gid=${gid}, date=${tabDate}`);
  }
  return tabs;
}

// ── Sale dates already saved ────────────────────────────────────────────────
// Only entries that hold prices count, so a day that failed is tried again.

function capturedDates(id) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(PRICES_DIR, `${id}.json`), 'utf8'));
    const hasPrice = o => Object.values(o || {}).some(v => v && typeof v === 'object');
    return new Set((data.history || [])
      .filter(e => e.source === 'scraped' && (hasPrice(e.slaughter) || hasPrice(e.feeder) || (e.feederWeights || []).length))
      .map(e => e.date));
  } catch (e) { return new Set(); /* no history file */ }
}

// ── What a lot is, from its description ─────────────────────────────────────

const LOT_KINDS = {
  fats: ['finished'], fathfr: ['finished'], fatstr: ['finished'],
  fstr: ['feeder', 'steers'], fhfr: ['feeder', 'heifers'], 'fst-hf': ['feeder', 'mixed'], fbull: ['feeder', 'bulls'],
  slcow: ['cow'], bull: ['bull'],
};

function lotKind(desc) {
  return LOT_KINDS[desc.split(/\s+/).pop().toLowerCase()] || null;
}

function breedFromDesc(desc) {
  if (/^(Hol|BrnSws|Jers)/i.test(desc)) return 'holstein';
  if (/^DairyX/i.test(desc))            return 'crossbred';
  return 'beef';
}

// ── Fetch CSV via HTTPS (follows redirects) ─────────────────────────────────

function fetchCsv(url, id, maxRedirects = 3) {
  return new Promise((resolve, reject) => {
    const get = url.startsWith('https') ? https.get : http.get;
    const req = get(url, { timeout: 30000 }, (res) => {
      // An unread response keeps its connection open, and then the scraper never exits
      if (res.statusCode !== 200) res.resume();
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        if (maxRedirects <= 0) return reject(new Error('too many redirects'));
        return fetchCsv(res.headers.location, id, maxRedirects - 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        console.log(`[${id}] CSV fetched — ${text.length} chars`);
        resolve(text);
      });
      res.on('error', reject);
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timed out')));
  });
}

// ── Parse CSV text ──────────────────────────────────────────────────────────

function parseCsvLine(line) {
  const fields = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

// ── Parse one sheet's CSV into a result entry ───────────────────────────────

function parseCsvData(csvText, id, tab) {
  const rows = csvText.split('\n').map(parseCsvLine);
  console.log(`[${id}] parsed ${rows.length} CSV rows for tab "${tab.name}"`);

  // Extract report date (M/D/YYYY in first few rows)
  let reportDate = null;
  for (const row of rows.slice(0, 5)) {
    const text = row.join(' ');
    const dm = text.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (dm) {
      const mm = dm[1].padStart(2, '0');
      const dd = dm[2].padStart(2, '0');
      reportDate = `${dm[3]}-${mm}-${dd}`;
      console.log(`[${id}] report date: ${reportDate} (tab name: "${tab.name}")`);
      break;
    }
  }

  // Walk rows; each section's header row says which columns hold what
  const lots = { finished: [], feeder: [], cow: [], bull: [] };
  const skipped = {};
  const num = v => (/^\$?[\d,]+(\.\d+)?$/.test(v || '') ? parseFloat(v.replace(/[$,]/g, '')) : null);
  let col = null;

  for (const fields of rows) {
    const descr = fields.findIndex(f => /^Descr/i.test(f));
    if (descr >= 0) {
      const find = re => fields.findIndex(f => re.test(f));
      col = { desc: descr, head: find(/^Head$/i), wt: find(/^Avg/i), cwt: find(/CWT/i), each: find(/\$\s*\/\s*Head/i) };
      if (col.head < 0 || col.wt < 0 || col.cwt < 0) col = null;
      continue;
    }
    if (!col) continue;

    const desc = fields[col.desc] || '';
    const head = num(fields[col.head]), avgWt = num(fields[col.wt]), priceCwt = num(fields[col.cwt]);
    if (!desc || head == null || avgWt == null || priceCwt == null) continue;

    const kind = lotKind(desc);
    if (!kind) { const k = desc.split(/\s+/).pop(); skipped[k] = (skipped[k] || 0) + 1; continue; }

    // The sheet also gives dollars per head, so a mistyped price or weight shows up
    const each = num(fields[col.each]);
    const maxPrice = kind[0] === 'feeder' ? 900 : 500;
    if (head < 1 || head > 500 || avgWt < 100 || avgWt > 3000 || priceCwt < 30 || priceCwt > maxPrice
        || (each && Math.abs(priceCwt * avgWt / 100 - each) > each * 0.03)) {
      console.warn(`[${id}] SKIP: ${desc} | ${head}hd | ${avgWt}# | $${priceCwt}/cwt | $${each}/head`);
      continue;
    }
    lots[kind[0]].push({ desc, head, avgWt, priceCwt, breed: breedFromDesc(desc), sex: kind[1] });
  }
  console.log(`[${id}] lots: ${Object.entries(lots).map(([k, v]) => `${v.length} ${k}`).join(', ')}; not read: ${JSON.stringify(skipped)}`);

  // Price ranges per breed (feeder bulls sell differently, so they are left out of the range)
  const span = list => (list.length
    ? { low: Math.min(...list.map(l => l.priceCwt)), high: Math.max(...list.map(l => l.priceCwt)) } : null);
  const byBreed = list => Object.fromEntries(['beef', 'crossbred', 'holstein'].map(b => [b, span(list.filter(l => l.breed === b))]));
  const slaughter = byBreed(lots.finished);
  const feeder = { ...byBreed(lots.feeder.filter(l => l.sex !== 'bulls')), liteTest: false };

  // Feeder rows: one per 100 lbs, breed and sex
  const buckets = new Map();
  for (const l of lots.feeder) {
    const from = Math.floor(l.avgWt / 100) * 100;
    const key = `${from}|${l.breed}|${l.sex}`;
    if (!buckets.has(key)) buckets.set(key, { from, breed: l.breed, sex: l.sex, lots: [] });
    buckets.get(key).lots.push(l);
  }
  const feederWeights = [...buckets.values()].sort((a, b) => a.from - b.from).map(b => {
    const s = span(b.lots);
    return {
      range: `${b.from}–${b.from + 99}#`, low: s.low, price: s.high, types: [b.breed],
      label: b.breed === 'holstein' && b.sex === 'steers' ? 'hol' : b.sex,
    };
  });

  const repSales = buildRepSales(lots);
  const hasSlaughter = Object.values(slaughter).some(Boolean);
  const hasFeeder = feederWeights.length > 0;

  let saleDay = null;
  if (reportDate) {
    const d = new Date(reportDate + 'T12:00:00');
    saleDay = DAYS[d.getDay()];
  }

  console.log(`[${id}] ✓ tab "${tab.name}" → date=${reportDate}, day=${saleDay}, slaughter=${hasSlaughter}, feeder=${hasFeeder}`);

  return {
    slaughter: hasSlaughter ? slaughter : null,
    feeder: hasFeeder ? feeder : null,
    feederWeights,
    reportDate,
    saleDay,
    liteTestNote: null,
    repSales,
    hogs: null,
    sheetGid: tab.gid,
    source: (hasSlaughter || hasFeeder) ? 'scraped' : 'fetch_failed',
    error: (!hasSlaughter && !hasFeeder) ? 'no prices found in CSV data' : null,
  };
}

// ── Lot averages by weight ──────────────────────────────────────────────────

function buildRepSales(lots) {
  const averages = (list, keys) => {
    const buckets = new Map();
    for (const l of list) {
      const from = Math.floor(l.avgWt / 100) * 100;
      const key = [from, ...keys.map(k => l[k])].join('|');
      if (!buckets.has(key)) buckets.set(key, { from, lot: l, sum: 0, head: 0 });
      const b = buckets.get(key);
      b.sum += l.priceCwt * l.head;
      b.head += l.head;
    }
    return [...buckets.values()].sort((a, b) => a.from - b.from).map(b => ({
      range: `${b.from}-${b.from + 99} lbs`,
      ...(keys.includes('breed') ? { type: b.lot.breed } : {}),
      ...(keys.includes('sex') ? { sex: b.lot.sex } : {}),
      avgPrice: parseFloat((b.sum / b.head).toFixed(2)), head: b.head,
    }));
  };
  const headOf = list => list.reduce((n, l) => n + l.head, 0);
  if (!Object.values(lots).some(l => l.length)) return null;
  return {
    finishWeightAvgs: averages(lots.finished, ['breed']),
    feederWeightAvgs: averages(lots.feeder, ['breed', 'sex']),
    bullsWeightAvgs: averages(lots.bull, []),
    cowsWeightAvgs: averages(lots.cow, []),
    headCount: { finished: headOf(lots.finished), feeder: headOf(lots.feeder), bulls: headOf(lots.bull), cows: headOf(lots.cow) },
  };
}

// ── Main parse function ─────────────────────────────────────────────────────

const daysApart = (a, b) => Math.abs(new Date(a) - new Date(b)) / 86400000;

async function parse({ id, html }) {
  let tabs = discoverSheets(html || '', id);
  if (!tabs.length) {
    console.log(`[${id}] no sheet tabs discovered — using the sheet's first tab`);
    tabs = [{ name: 'default', gid: null, tabDate: null }];
  }

  const captured = capturedDates(id);
  const selected = tabs.filter(t => !captured.has(t.tabDate))
    .sort((a, b) => (a.tabDate || '').localeCompare(b.tabDate || '')); // oldest first
  console.log(`[${id}] ${selected.length} of ${tabs.length} tabs to read`);

  const entries = [], problems = [];
  for (const tab of selected) {
    await sleep(1100); // docs.google.com robots.txt: Crawl-delay: 1
    let result;
    try {
      result = parseCsvData(await fetchCsv(`${SHEETS_BASE}?output=csv${tab.gid ? `&gid=${tab.gid}` : ''}`, id), id, tab);
    } catch (err) {
      problems.push(`${tab.name}: ${err.message}`);
      if (/HTTP (403|429)/.test(err.message)) break; // asked to stop, so stop
      continue;
    }
    const date = result.reportDate;
    if (result.source !== 'scraped') problems.push(`${tab.name}: ${result.error}`);
    else if (!date) problems.push(`${tab.name}: no report date`);
    else if (daysApart(date, tab.tabDate || new Date()) > (tab.tabDate ? 10 : 60)) problems.push(`${tab.name}: report is dated ${date}`);
    else if (captured.has(date)) console.log(`[${id}] tab "${tab.name}" — ${date} already in history`);
    else { captured.add(date); entries.push(result); }
  }
  for (const p of problems) console.warn(`[${id}] tab not saved — ${p}`);

  if (!entries.length) {
    if (problems.length) return { slaughter: null, feeder: null, source: 'fetch_failed', error: problems.join('; ') };
    console.log(`[${id}] nothing new`);
    return { slaughter: null, feeder: null, reportDate: [...captured].sort().pop(), source: 'scraped', error: null };
  }

  // Newest as the main result; older entries in _batchEntries for the orchestrator
  entries.sort((a, b) => a.reportDate.localeCompare(b.reportDate));
  const newest = entries.pop();
  newest._batchEntries = entries;
  return newest;
}

module.exports = { parse };
