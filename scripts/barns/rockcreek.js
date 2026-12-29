// scripts/barns/rockcreek.js
// Rock Creek Livestock Market — Pine City MN
// Parses PDF market reports linked from their website.
//
// Reports are published at irregular intervals as PDFs.
// URL patterns:
//   Legacy: https://rockcreeklivestockmarket.com/wp-content/uploads/YYYY/MM/YYYY-MM-DD-mr.pdf
//   New:    https://rockcreeklivestockmarket.com/wp-content/uploads/YYYY/MM/Market-Report-*.pdf
//
// Strategy: scrape index page for PDF links, select newest unprocessed,
// download via Puppeteer, extract text with pdf-parse, parse prices.
//
// Date filter phases (controlled by DEV_MODE + history state):
//   Phase 1 (DEV_MODE=true):  2 most recent PDFs — for validation
//   Phase 2 (no history):     All YTD PDFs — catch-up run
//   Phase 3 (history exists): Only PDFs newer than last captured
// ─────────────────────────────────────────────────────────────────────────────

'use strict';

const fs   = require('fs');
const path = require('path');

let pdfParse;
function ensureDeps() {
  if (!pdfParse) pdfParse = require('pdf-parse'); // v1.1.1 — returns async function
}

const { normalizePrice, extractLinePrice } = require('../scrape-barns');

const ROOT       = path.join(__dirname, '..', '..');
const PRICES_DIR = path.join(ROOT, 'data', 'prices');

// ── Configuration ─────────────────────────────────────────────────────────────
const DEV_MODE = false;  // validated — Phase 2/3 active
// Legacy pattern: /wp-content/uploads/YYYY/MM/YYYY-MM-DD-mr.pdf
const PDF_PATTERN_DATED = /\/wp-content\/uploads\/(\d{4})\/(\d{2})\/(\d{4}-\d{2}-\d{2})-mr\.pdf/i;
// New pattern: /wp-content/uploads/YYYY/MM/<anything>.pdf (date NOT in filename)
const PDF_PATTERN_BROAD = /\/wp-content\/uploads\/(\d{4})\/(\d{2})\/[^/"]+\.pdf/i;

// ── PDF link discovery ────────────────────────────────────────────────────────

// Month name/abbr → zero-padded number
const MONTH_MAP = {
  january:'01', february:'02', march:'03', april:'04', may:'05', june:'06',
  july:'07', august:'08', september:'09', october:'10', november:'11', december:'12',
  jan:'01', feb:'02', mar:'03', apr:'04', may:'05', jun:'06',
  jul:'07', aug:'08', sep:'09', oct:'10', nov:'11', dec:'12',
};

// Try to extract a YYYY-MM-DD date from link text or nearby context
function dateFromLinkText(text) {
  if (!text) return null;
  // "April 6th, 2026" / "March 30, 2026" / "Apr 6, 2026"
  const m = text.match(/(\w+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{4})/i);
  if (m) {
    const mon = MONTH_MAP[m[1].toLowerCase()];
    if (mon) return `${m[3]}-${mon}-${String(m[2]).padStart(2, '0')}`;
  }
  // "2026-04-06" already in text
  const iso = text.match(/(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  return null;
}

function discoverPdfs($, id) {
  const pdfs = [];
  const seenUrls = new Set();

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (!href) return;

    // Must be a PDF in wp-content/uploads
    if (!PDF_PATTERN_BROAD.test(href)) return;

    const url = href.startsWith('http')
      ? href
      : `https://rockcreeklivestockmarket.com${href}`;
    if (seenUrls.has(url)) return;
    seenUrls.add(url);

    // Try dated filename first (legacy: YYYY-MM-DD-mr.pdf)
    const dm = href.match(PDF_PATTERN_DATED);
    let date = dm ? dm[3] : null;

    // If no date in filename, try link text / parent text
    if (!date) {
      const linkText = $(el).text();
      date = dateFromLinkText(linkText);
      // Walk up to parent <li> or <div> for context
      if (!date) {
        const parentText = $(el).closest('li, div, td').text();
        date = dateFromLinkText(parentText);
      }
      // Last resort: infer YYYY-MM from upload path, use day 01 as placeholder
      if (!date) {
        const pm = href.match(/\/wp-content\/uploads\/(\d{4})\/(\d{2})\//);
        if (pm) {
          date = `${pm[1]}-${pm[2]}-01`;
          console.log(`[${id}] PDF date estimated from path: ${date} for ${url}`);
        }
      }
    }

    if (!date) return; // skip if we can't determine any date
    pdfs.push({ url, date });
  });

  // Fallback: scan raw HTML for PDF links not in <a> tags
  if (pdfs.length === 0) {
    const htmlStr = $.html ? $.html() : '';
    const re = new RegExp(PDF_PATTERN_BROAD.source, 'gi');
    let match;
    while ((match = re.exec(htmlStr)) !== null) {
      const fullMatch = match[0];
      const url = fullMatch.startsWith('http')
        ? fullMatch
        : `https://rockcreeklivestockmarket.com${fullMatch}`;
      if (seenUrls.has(url)) continue;
      seenUrls.add(url);
      // Try dated filename
      const dm = fullMatch.match(PDF_PATTERN_DATED);
      const date = dm ? dm[3] : null;
      if (date) pdfs.push({ url, date });
    }
    if (pdfs.length > 0) {
      console.log(`[${id}] found ${pdfs.length} PDFs via HTML scan fallback`);
    }
  }

  // Deduplicate by date — prefer dated-filename URLs over estimated dates
  const byDate = new Map();
  for (const p of pdfs) {
    const existing = byDate.get(p.date);
    if (!existing) { byDate.set(p.date, p); continue; }
    // Prefer the URL with date in filename
    if (PDF_PATTERN_DATED.test(p.url) && !PDF_PATTERN_DATED.test(existing.url)) {
      byDate.set(p.date, p);
    }
  }

  return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date)); // newest first
}

// ── Date filter — select which PDFs to process ────────────────────────────────

function selectPdfs(pdfs, id) {
  if (DEV_MODE) {
    const selected = pdfs.slice(0, 2);
    console.log(`[${id}] DEV_MODE — selecting ${selected.length} most recent PDFs`);
    selected.forEach(p => console.log(`[${id}]   → ${p.date}`));
    return selected;
  }

  // Check existing history for last captured date
  let lastCaptured = null;
  try {
    const histPath = path.join(PRICES_DIR, `${id}.json`);
    const data = JSON.parse(fs.readFileSync(histPath, 'utf8'));
    const scraped = (data.history || [])
      .filter(e => e.source === 'scraped')
      .sort((a, b) => b.date.localeCompare(a.date));
    if (scraped.length > 0) lastCaptured = scraped[0].date;
  } catch (e) { /* no history file */ }

  if (lastCaptured) {
    // Phase 3: incremental — only PDFs newer than last captured
    const selected = pdfs.filter(p => p.date > lastCaptured);
    console.log(`[${id}] Phase 3 — last captured: ${lastCaptured}, ${selected.length} newer PDFs`);
    selected.forEach(p => console.log(`[${id}]   → ${p.date}`));
    return selected;
  }

  // Phase 2: year-to-date catch-up
  const ytdStart = `${new Date().getFullYear()}-01-01`;
  const selected = pdfs.filter(p => p.date >= ytdStart);
  console.log(`[${id}] Phase 2 — YTD from ${ytdStart}, ${selected.length} PDFs`);
  selected.forEach(p => console.log(`[${id}]   → ${p.date}`));
  return selected;
}

// Entries already on file
function savedHistory(id) {
  try {
    return JSON.parse(fs.readFileSync(path.join(PRICES_DIR, `${id}.json`), 'utf8')).history || [];
  } catch (e) { return []; }
}

// ── Download a PDF via native HTTPS ───────────────────────────────────────────
// Puppeteer's page.goto() on PDF URLs triggers Chrome's PDF viewer, returning
// the viewer HTML (~500 bytes) instead of the raw PDF.  Use Node's https module
// to get the actual file bytes.

function downloadPdf(browser, url, id) {
  const https = require('https');
  const http  = require('http');
  return new Promise((resolve, reject) => {
    const get = url.startsWith('https') ? https.get : http.get;
    get(url, { timeout: 30000 }, (res) => {
      // Follow redirects
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        console.log(`[${id}] PDF redirect → ${res.headers.location}`);
        return downloadPdf(browser, res.headers.location, id).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        return reject(new Error(`HTTP ${res.statusCode}`));
      }
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        console.log(`[${id}] downloaded PDF — ${buffer.length} bytes`);
        resolve(buffer);
      });
      res.on('error', reject);
    }).on('error', reject);
  });
}

// ── Parse cattle prices from Rock Creek PDF text ──────────────────────────────
//
// Two layouts:
//   Since April 2026: one line per price, in blocks with headings. Special feeder sales
//   (Wednesdays) also get their own report with no slaughter prices.
//   Before that: two columns that pdf-parse mixes together, with prices glued to each other
//   and to the next label (220.00232.50).
//
//   Slaughter: "Day Choice & Prime" and two prices, for beef steers, beef heifers, Holstein steers
//   Feeder:    "NNN-NNN lbs" and two prices, inside the Special Feeder Cattle Sale block only
//   Rep Sales: "Representative Sales: <category>" then rows of
//              Location+Desc+Weight(comma-fmt)+Qty+Price glued together (older layout only)

function parsePdfText(text, id) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  console.log(`[${id}] PDF text: ${lines.length} lines, ${text.length} chars`);
  console.log(`[${id}] PDF text preview:\n${lines.slice(0, 40).join('\n')}\n`);

  const slaughter = { beef: null, crossbred: null, holstein: null };
  const feeder    = { beef: null, crossbred: null, holstein: null, liteTest: false };
  const feederWeights = [];
  const fullText = lines.join('\n');

  // ── Slaughter: "Day Choice & Prime" + two prices ──────────────────────
  // Since April 2026 the label and prices share a line ("Holstein Fat Steers - Day Choice &
  // Prime 165.00 180.00"), so match by label. The older two-column layout splits them, so
  // there the order is all we have: beef steers, beef heifers, Holstein steers.
  const primeRe = /^(.*)Day Choice\s*&\s*Prime\s*(\d+\.\d{2})\s*(\d+\.\d{2})/i;
  const primeHits = lines.map(l => l.match(primeRe)).filter(Boolean)
    .map(m => ({ label: m[1].trim(), low: parseFloat(m[2]), high: parseFloat(m[3]) }));
  console.log(`[${id}] "Day Choice & Prime" matches: ${primeHits.length}`);
  primeHits.forEach((h, i) => {
    const byLabel = /holstein/i.test(h.label) ? 'holstein' : /beef/i.test(h.label) ? 'beef' : null;
    const type = byLabel || (i < 2 ? 'beef' : 'holstein');
    console.log(`[${id}]   [${i}] ${type} (${byLabel ? 'label' : 'position'}) ${h.low} – ${h.high}`);
    if (h.low > h.high) {
      console.warn(`[${id}] slaughter SKIP: ${type} ${h.low} – ${h.high} is reversed, likely a typo in the report`);
      return;
    }
    const s = slaughter[type];
    slaughter[type] = s
      ? { low: Math.min(s.low, h.low), high: Math.max(s.high, h.high) }
      : { low: h.low, high: h.high };
  });
  console.log(`[${id}] slaughter = ${JSON.stringify(slaughter)}`);

  // ── Feeder: "NNN-NNN lbs" + two prices ────────────────────────────────
  // Rock Creek feeder section has three subsections:
  //   Holstein Steers (wide ranges: 400-800, 800-1100)
  //   Beef Steers & Bulls (100-lb increments: 300-400 … 800-900)
  //   Beef Heifers (same weight ranges, lower prices)
  //
  // normalizePrice caps at 500¢ but light calves (300-400#) sell above that,
  // so we use a custom validator allowing up to 900¢ (300-400# steers brought 610 in Feb 2026).
  function normalizeFeederPrice(raw) {
    const cleaned = raw.replace(/,/g, '');
    const v = parseFloat(cleaned);
    if (isNaN(v)) return null;
    if (v >= 100 && v <= 900) return parseFloat(v.toFixed(2));
    // PDF artifact: "3,660.00" → 3660 → /10 = 366 (left-column digit bleed)
    if (v > 900 && v < 10000) {
      const d10 = v / 10;
      if (d10 >= 100 && d10 <= 600) return parseFloat(d10.toFixed(2));
    }
    return null;
  }

  // Weight and prices must be on one line: the report's "Fed Lambs 110-145 lbs" is followed by
  // lamb prices on the next line, which used to be read as beef steers.
  const weightRe = /(?<!\d\.)(\d{3,4})\s*-\s*(\d,\d{3}|\d{3,4})[ \t]*lbs[ \t]*(\d[\d,]*\.\d{2})[ \t]*(\d+\.\d{2})/i;
  const section = feederSection(lines);
  // In the older two-column layout the type and sex have to be inferred: ranges 300+ lbs wide
  // are Holstein, and the second time a beef range appears it is heifers.
  const seenRanges = new Set();
  let heading = null;
  for (const line of section.lines) {
    if (section.hasHeadings) {
      if (/^Holstein Steers/i.test(line))     heading = { types: ['holstein'], label: 'hol' };
      else if (/^Beef Steers/i.test(line))    heading = { types: ['beef'], label: 'steers' };
      else if (/^Beef Heifers/i.test(line))   heading = { types: ['beef'], label: 'heifers' };
    }
    const wm = line.match(weightRe);
    if (!wm) continue;
    const wLow = parseInt(wm[1]), wHigh = parseInt(wm[2].replace(',', ''));
    const pLow  = normalizeFeederPrice(wm[3]);
    const pHigh = normalizeFeederPrice(wm[4]);
    if (wHigh <= wLow || pLow === null || pHigh === null || pLow > pHigh || (section.hasHeadings && !heading)) {
      console.log(`[${id}] feederWeight SKIP: "${line}"`);
      continue;
    }
    const range = `${wLow}–${wHigh}#`;
    let types, label;
    if (section.hasHeadings) {
      ({ types, label } = heading);
    } else {
      const isHolstein = (wHigh - wLow) >= 300;
      types = isHolstein ? ['holstein'] : ['beef'];
      label = isHolstein ? 'hol' : seenRanges.has(range) ? 'heifers' : 'steers';
      seenRanges.add(range);
    }
    feederWeights.push({ range, low: pLow, price: pHigh, types: [...types], label });
    console.log(`[${id}] feederWeight: ${range} → ${pLow}–${pHigh} [${types}, ${label}]`);
  }

  // Set feeder.beef and feeder.holstein from their respective weight classes
  const beefWeights = feederWeights.filter(w => w.types.includes('beef'));
  const holWeights  = feederWeights.filter(w => w.types.includes('holstein'));
  if (beefWeights.length > 0) {
    const prices = beefWeights.map(w => w.price);
    feeder.beef = { low: Math.min(...prices), high: Math.max(...prices) };
    console.log(`[${id}] feeder.beef = ${JSON.stringify(feeder.beef)} (from ${beefWeights.length} weight classes)`);
  }
  if (holWeights.length > 0) {
    const prices = holWeights.map(w => w.price);
    feeder.holstein = { low: Math.min(...prices), high: Math.max(...prices) };
    console.log(`[${id}] feeder.holstein = ${JSON.stringify(feeder.holstein)} (from ${holWeights.length} weight classes)`);
  }

  // ── Representative Sales ──────────────────────────────────────────────
  // Sections: "Representative Sales: Finished Cattle", "Market Cows",
  //           "Market Bulls", "Sheep & Goats", "Hogs"
  // Row format (all glued): Location + Desc + Weight(X,XXX) + Qty + Price(XXX.XX)
  const repSales = parseRepSales(lines, id);

  return { slaughter, feeder, feederWeights, repSales };
}

// ── Representative Sales parser ─────────────────────────────────────────────

function parseRepSales(lines, id) {
  const sales = { finished: [], cows: [], bulls: [] };

  // Rock Creek's two-column PDF merges "Representative Sales: Market Cows"
  // and "Market Bulls" headers on consecutive lines, then interleaves the data.
  // Same for "Finished Cattle" + "Sheep & Goats".  Rather than tracking sections,
  // we classify each row by its description content.

  let inRepSales = false;

  // Row pattern: everything ends with Weight(comma-fmt) + Qty + Price
  // e.g. "IsleRed/RWF/Tan Steers1,62211232.50"
  //   → weight=1622, qty=11, price=232.50
  const ROW_RE = /^(.+?)(\d{1,2},\d{3})(\d+?)(\d{2,3}\.\d{2})$/;

  for (const line of lines) {
    // Enter rep sales mode on any "Representative Sales:" header
    if (/^Representative Sales:/i.test(line)) {
      inRepSales = true;
      console.log(`[${id}] rep header: "${line}"`);
      continue;
    }

    if (!inRepSales) continue;

    // Skip header/note lines
    if (/^Location|^\*|^\(Sold|^Description/i.test(line)) continue;

    // Try to match a sale row
    const rm = line.match(ROW_RE);
    if (!rm) continue;

    const desc   = rm[1];
    const weight = parseInt(rm[2].replace(/,/, ''));
    const qty    = parseInt(rm[3]);
    const price  = parseFloat(rm[4]);

    // Sanity checks
    if (weight < 400 || weight > 3000) continue;
    if (qty < 1 || qty > 200) continue;
    if (price < 50 || price > 500) continue;

    // Skip non-cattle (sheep, goats, hogs)
    if (/Goat|Lamb|Ewe|Nanny|Billy|Wether|Kid|Sow|Butcher|MKT|Hog/i.test(desc)) continue;

    // Classify by description — cow, bull, or finished (steer/heifer)
    let category;
    if (/Cow/i.test(desc))                    category = 'cows';
    else if (/Bull/i.test(desc) && !/Steer|Heifer/i.test(desc)) category = 'bulls';
    else                                      category = 'finished';

    // Identify cattle type from description
    let cattleType = 'beef';
    if (/Holstein|Hol\b/i.test(desc))                                  cattleType = 'holstein';
    else if (/BWF|RWF|Red & White|Black & White|Tan|Cross/i.test(desc)) cattleType = 'crossbred';

    // Identify sex
    let sex = 'steer';
    if (/Heifer|Hfr/i.test(desc))      sex = 'heifer';
    else if (/Cow/i.test(desc))         sex = 'cow';
    else if (/Bull/i.test(desc))        sex = 'bull';
    else if (/St\/H|Steer.*Heifer/i.test(desc)) sex = 'mixed';

    sales[category].push({ desc: desc.trim(), cattleType, sex, weight, qty, price });
    console.log(`[${id}] rep ${category}: ${qty}hd ${cattleType} ${sex} ${weight}# @ ${price} ("${desc.trim().slice(0, 30)}")`);
  }

  console.log(`[${id}] rep sales — finished: ${sales.finished.length}, cows: ${sales.cows.length}, bulls: ${sales.bulls.length}`);

  // Build weight-class averages (matching central.js output shape)
  const headCount = { finished: 0, feeder: 0, bulls: 0, cows: 0 };

  function buildWeightAvgs(entries, byType) {
    const buckets = {};
    let totalHead = 0;
    for (const s of entries) {
      totalHead += s.qty;
      const bucket = Math.floor(s.weight / 100) * 100;
      const range = `${bucket}-${bucket + 99}`;
      const key = byType ? `${range}|${s.cattleType}` : range;
      if (!buckets[key]) buckets[key] = { range, type: s.cattleType, sum: 0, count: 0 };
      buckets[key].sum += s.price * s.qty;
      buckets[key].count += s.qty;
    }
    const avgs = Object.values(buckets).map(b => ({
      range: b.range + ' lbs',
      ...(byType ? { type: b.type } : {}),
      avgPrice: parseFloat((b.sum / b.count).toFixed(2)),
      head: b.count,
    })).sort((a, b) => parseInt(a.range) - parseInt(b.range));
    return { avgs, totalHead };
  }

  const finish = buildWeightAvgs(sales.finished, true);
  headCount.finished = finish.totalHead;

  const bulls = buildWeightAvgs(sales.bulls, false);
  headCount.bulls = bulls.totalHead;

  const cows = buildWeightAvgs(sales.cows, false);
  headCount.cows = cows.totalHead;

  console.log(`[${id}] rep avgs — finish: ${finish.avgs.length} buckets (${headCount.finished} hd), bulls: ${bulls.avgs.length} (${headCount.bulls} hd), cows: ${cows.avgs.length} (${headCount.cows} hd)`);

  if (headCount.finished === 0 && headCount.bulls === 0 && headCount.cows === 0) {
    return null;
  }

  return {
    finishWeightAvgs: finish.avgs,
    feederWeightAvgs: [],  // Rock Creek PDF doesn't have individual feeder sale lines
    bullsWeightAvgs: bulls.avgs,
    cowsWeightAvgs: cows.avgs,
    headCount,
  };
}

// ── Extract report date from PDF text ────────────────────────────────────────
// For new-format PDFs where the filename has no date, try to find it in the text.
// Rock Creek PDFs typically have a date line like "April 6, 2026" or "04/06/2026".
function extractDateFromPdfText(text) {
  // "April 6, 2026" / "April 6th, 2026"
  const mNamed = text.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i);
  if (mNamed) {
    const mon = MONTH_MAP[mNamed[1].toLowerCase()];
    if (mon) return `${mNamed[3]}-${mon}-${String(mNamed[2]).padStart(2, '0')}`;
  }
  // "04/06/2026" or "4/6/2026"
  const mSlash = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (mSlash) {
    return `${mSlash[3]}-${String(mSlash[1]).padStart(2, '0')}-${String(mSlash[2]).padStart(2, '0')}`;
  }
  // "2026-04-06"
  const mIso = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (mIso) return mIso[1];
  return null;
}

// ── Feeder table ─────────────────────────────────────────────────────────────
// Every report reprints the last special feeder sale, with that sale's own date, until the
// next one. Returns the lines to search for feeder prices.

function feederSection(lines) {
  // Since April 2026: its own block, "Special Feeder Cattle Sale" down to "Bred Cattle"
  const start = lines.findIndex(l => /^Special Feeder Cattle Sale/i.test(l));
  if (start >= 0) {
    const rest = lines.slice(start + 1);
    const end = rest.findIndex(l => /^(Bred Cattle|Cow\/Calf|Discounts|Representative)/i.test(l));
    return { lines: end < 0 ? rest : rest.slice(0, end), hasHeadings: true };
  }
  // Older layout: a right-hand column mixed in with the finished cattle prices
  if (lines.some(l => /Special Feeder Cattle Sale/i.test(l))) {
    const end = lines.findIndex(l => /^Representative Sales:/i.test(l));
    return { lines: end < 0 ? lines : lines.slice(0, end), hasHeadings: false };
  }
  return { lines: [], hasHeadings: false };  // this report has no feeder table
}

// The feeder table's own sale date, or null if it doesn't show one.
function feederSaleDate(lines, reportDate) {
  const start = lines.findIndex(l => /^Special Feeder Cattle Sale/i.test(l));
  // "Rock Creek Livestock Market   12/16/2026" is the line above the heading
  const above = start > 0 ? extractDateFromPdfText(lines[start - 1]) : null;
  if (above) return above;
  // "Feeder Cattle From December 17th" has no year: use the latest one that isn't after the report
  const m = lines.join('\n').match(/Feeder Cattle\s*From\s+([A-Za-z]+)\s+(\d{1,2})/i);
  const mon = m && MONTH_MAP[m[1].toLowerCase()];
  if (!mon) return null;
  const year = parseInt(reportDate.slice(0, 4));
  const day = `${mon}-${m[2].padStart(2, '0')}`;
  return `${year}-${day}` <= reportDate ? `${year}-${day}` : `${year - 1}-${day}`;
}

// ── Report date ──────────────────────────────────────────────────────────────
// The barn sometimes leaves last week's date in the heading (the Sep 28 and Dec 7, 2026 reports)
// or misnames the file (Oct 5, 2026), so take the date most of the report agrees on. On a tie,
// the filename wins.

function resolveReportDate(pdf, text, id) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const votes = [];
  const estimated = !PDF_PATTERN_DATED.test(pdf.url) && pdf.date.endsWith('-01');
  if (!estimated) votes.push(['file', pdf.date]);

  const feeder = lines.findIndex(l => /^Special Feeder Cattle Sale/i.test(l));
  const rep = lines.findIndex(l => /Representative Report/i.test(l));
  // Heading: above the feeder block, or the whole top of a report that is only a feeder sale
  const heading = lines.slice(0, feeder > 1 ? feeder - 1 : rep > 0 ? rep : 5).join('\n');
  const headingDate = extractDateFromPdfText(heading);
  if (headingDate) votes.push(['heading', headingDate]);
  else if (feeder > 0) {
    const d = extractDateFromPdfText(lines[feeder - 1]);
    if (d) votes.push(['feeder sale', d]);
  }
  if (rep >= 0) {
    const d = extractDateFromPdfText(lines.slice(Math.max(0, rep - 1), rep + 2).join('\n'));
    if (d) votes.push(['sales list', d]);
  }
  if (votes.length === 0) return pdf.date;

  const count = d => votes.filter(v => v[1] === d).length;
  const best = votes.reduce((a, b) => (count(b[1]) > count(a[1]) ? b : a))[1];
  if (votes.some(v => v[1] !== best)) {
    console.log(`[${id}] report dates disagree (${votes.map(v => v.join(' ')).join(', ')}) → ${best}`);
  }
  return best;
}

// ── Main parse function (called by orchestrator) ──────────────────────────────

async function parse({ id, browser, html, $ }) {
  ensureDeps();

  // 1. Discover PDF links on the index page
  const allPdfs = discoverPdfs($, id);
  console.log(`[${id}] discovered ${allPdfs.length} PDF links`);
  allPdfs.slice(0, 10).forEach(p => console.log(`[${id}]   ${p.date}: ${p.url}`));

  if (allPdfs.length === 0) {
    console.error(`[${id}] no PDF links found on index page`);
    return {
      slaughter: null, feeder: null,
      source: 'fetch_failed',
      error: 'no PDF links matching pattern found on index page',
    };
  }

  // 2. Select PDFs by date-filter phase
  const selected = selectPdfs(allPdfs, id);
  if (selected.length === 0) {
    console.log(`[${id}] no new PDFs to process — all caught up`);
    return {
      slaughter: null, feeder: null,
      reportDate: allPdfs[0].date,
      source: 'scraped',
      error: null,
    };
  }

  // 3. Process ALL selected PDFs (oldest first for chronological history)
  const DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const batchEntries = [];
  const history = savedHistory(id);
  const feederDates = new Set(history.filter(e => e.feederWeights && e.feederWeights.length).map(e => e.date));

  for (const pdf of [...selected].reverse()) {  // oldest first
    console.log(`\n[${id}] ▸ processing PDF: ${pdf.date} — ${pdf.url}`);

    let pdfBuffer;
    try {
      pdfBuffer = await downloadPdf(browser, pdf.url, id);
    } catch (dlErr) {
      console.error(`[${id}] PDF ${pdf.date} download failed: ${dlErr.message}`);
      continue;
    }

    let pdfData;
    try {
      pdfData = await pdfParse(pdfBuffer);
      console.log(`[${id}] PDF parsed — ${pdfData.numpages} pages, ${pdfData.text.length} chars`);
    } catch (parseErr) {
      console.error(`[${id}] PDF ${pdf.date} parse failed: ${parseErr.message}`);
      continue;
    }

    const parsed = parsePdfText(pdfData.text, id);
    const { slaughter, repSales } = parsed;
    const reportDate = resolveReportDate(pdf, pdfData.text, id);
    const saleDayOf = d => DAYS[new Date(d + 'T12:00:00').getDay()];
    const noFeeder = () => ({ beef: null, crossbred: null, holstein: null, liteTest: false });

    // Save the feeder table under its own sale date. A Monday report that reprints an earlier
    // feeder sale only adds it if that sale isn't already on file.
    let { feeder, feederWeights } = parsed;
    if (feederWeights.length > 0) {
      const pdfLines = pdfData.text.split('\n').map(l => l.trim()).filter(Boolean);
      const soldOn = feederSaleDate(pdfLines, reportDate);
      if (soldOn !== reportDate) {
        if (!soldOn) {
          console.warn(`[${id}] feeder table in ${reportDate} has no sale date, skipped`);
        } else if (feederDates.has(soldOn)) {
          console.log(`[${id}] feeder table in ${reportDate} is a reprint of ${soldOn}, already on file`);
        } else {
          console.log(`[${id}] feeder table in ${reportDate} is from ${soldOn}, saved under that date`);
          feederDates.add(soldOn);
          // Add to that day's entry if there is one, so its slaughter prices are kept
          const sameDay = batchEntries.find(e => e.reportDate === soldOn);
          const saved = history.find(e => e.date === soldOn && e.saleDay === saleDayOf(soldOn) && e.source === 'scraped');
          if (sameDay) {
            Object.assign(sameDay, { feeder, feederWeights });
          } else {
            batchEntries.push({
              slaughter: saved?.slaughter ?? { beef: null, crossbred: null, holstein: null },
              feeder, feederWeights,
              reportDate: soldOn, saleDay: saleDayOf(soldOn),
              liteTestNote: null, repSales: saved?.repSales ?? null, hogs: null, source: 'scraped', error: null,
            });
          }
        }
        feeder = noFeeder();
        feederWeights = [];
      } else {
        feederDates.add(reportDate);
      }
    }

    const hasSlaughter = Object.values(slaughter).some(v => v !== null);
    const hasFeeder    = feeder.beef !== null || feeder.holstein !== null;
    console.log(`[${id}] ${reportDate} — hasSlaughter=${hasSlaughter}, hasFeeder=${hasFeeder}, hasRepSales=${repSales != null}`);

    if (!hasSlaughter && !hasFeeder) {
      console.error(`[${id}] ✗ no prices from ${reportDate}`);
      continue;
    }

    batchEntries.push({
      slaughter, feeder, feederWeights,
      reportDate,
      saleDay: saleDayOf(reportDate),
      liteTestNote: null,
      repSales,
      hogs: null,
      source: 'scraped',
      error: null,
    });
  }

  if (batchEntries.length === 0) {
    return {
      slaughter: null, feeder: null,
      reportDate: selected[0].date,
      source: 'fetch_failed',
      error: 'all PDFs failed to parse',
    };
  }

  console.log(`[${id}] batch complete — ${batchEntries.length} entries`);

  // Return newest as main result; older entries in _batchEntries for orchestrator
  const newest = batchEntries[batchEntries.length - 1];
  newest._batchEntries = batchEntries.slice(0, -1);
  return newest;
}

module.exports = { parse };
