// scripts/robots-check.js
// Two modes:
//   1. checkAll() — midnight job fetches robots.txt for every source, writes robots-log.json
//   2. isAllowed() — scrapers read the log to decide whether to scrape (no network call)

const fs = require('fs');
const path = require('path');

const LOG_PATH = path.join(__dirname, '..', 'data', 'robots-log.json');

// How this checker introduces itself, and the name it looks for in robots.txt
const BOT = 'grow27-bot';
// RFC 9309: when robots.txt can't be reached, assume everything is disallowed. A known earlier
// answer may stand in for it, but not for ever.
const KEEP_LAST_ANSWER_DAYS = 30;

// ── Fetch robots.txt ────────────────────────────────────────────────────────
// Returns { status, body }. Status 0 means no answer. Follows redirects. One file per site
// and run, however many sources share the site.
// Some sites refuse a named bot (MN Valley Grain) and others refuse a request with no name
// (Ag Partners, CHS), so a refusal gets one more try the other way: we want to see the rules.
const fetched = new Map();
function fetchRobotsTxt(siteUrl) {
  const robotsUrl = new URL('/robots.txt', siteUrl).href;
  if (!fetched.has(robotsUrl)) fetched.set(robotsUrl, (async () => {
    let status = 0;
    for (const headers of [{ 'User-Agent': `Mozilla/5.0 (compatible; ${BOT})` }, {}]) {
      try {
        const r = await fetch(robotsUrl, { headers, signal: AbortSignal.timeout(15000) });
        if (r.ok) return { status: 200, body: await r.text() };
        status = r.status;
        if (![401, 403, 406].includes(status)) break;
      } catch (e) { /* no answer: try once more */ }
      await new Promise(res => setTimeout(res, 2000));
    }
    return { status, body: '' };
  })());
  return fetched.get(robotsUrl);
}

// ── Parse robots.txt ────────────────────────────────────────────────────────
// Follows RFC 9309: several "User-agent" lines in a row share one set of rules, "*" and "$"
// work inside paths, and the longest matching rule wins (allow wins a tie). Rules that name our
// bot replace the "*" rules.
function isDisallowed(robotsTxt, urlPath) {
  const groups = new Map([['*', []], [BOT, []]]);
  let agents = [], inAgents = false, named = false;
  for (const raw of robotsTxt.split('\n')) {
    const m = raw.replace(/#.*/, '').match(/^\s*(user-agent|allow|disallow)\s*:\s*(.*?)\s*$/i);
    if (!m) continue;
    const key = m[1].toLowerCase(), value = m[2];
    if (key === 'user-agent') {
      if (!inAgents) agents = [];
      agents.push(value.toLowerCase());
      if (value.toLowerCase() === BOT) named = true;
      inAgents = true;
    } else {
      inAgents = false;
      for (const agent of agents) {
        if (value) groups.get(agent)?.push({ allow: key === 'allow', path: value });
      }
    }
  }
  const rules = groups.get(named ? BOT : '*');

  let best = null;
  for (const rule of rules) {
    const end = rule.path.endsWith('$');
    const pattern = (end ? rule.path.slice(0, -1) : rule.path)
      .split('*').map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    if (!new RegExp('^' + pattern + (end ? '$' : '')).test(urlPath)) continue;
    if (!best || rule.path.length > best.path.length
      || (rule.path.length === best.path.length && rule.allow)) best = rule;
  }
  return best !== null && !best.allow;
}

// ── Log I/O ─────────────────────────────────────────────────────────────────
function loadLog() {
  try { return JSON.parse(fs.readFileSync(LOG_PATH, 'utf-8')); }
  catch { return {}; }
}

function saveLog(log) {
  fs.writeFileSync(LOG_PATH, JSON.stringify(log, null, 2) + '\n');
}

// ── Mode 1: Midnight check — fetch robots.txt for a single source ────────
// Returns allowed: true, false, or null when the site did not show us its rules.
async function checkOne(sourceId, scrapeUrl) {
  const u = new URL(scrapeUrl);
  const { status, body } = await fetchRobotsTxt(scrapeUrl);
  let allowed, reason;

  if (status === 404 || status === 410) {
    allowed = true;
    reason = `no robots.txt (${status})`;
  } else if (status !== 200) {
    // RFC 9309 would let us read on after a refusal (403). We don't: rules we were not
    // shown are not the same as no rules.
    allowed = null;
    reason = status ? `robots.txt HTTP ${status}` : 'robots.txt unreachable';
  } else {
    allowed = !isDisallowed(body, u.pathname + u.search);
    reason = allowed ? 'allowed by robots.txt' : 'disallowed by robots.txt';
  }
  if (!allowed) reason += ` (${u.host})`;

  const icon = allowed === null ? '?' : allowed ? '✓' : '✗';
  console.log(`[robots] ${icon} ${sourceId}: ${reason}`);
  return { allowed, reason };
}

// No answer today: keep the last real answer while it is recent, otherwise treat as disallowed.
function withLastAnswer(result, previous, now) {
  const checkedAt = now.toISOString();
  if (result.allowed !== null) return { ...result, checkedAt, confirmedAt: checkedAt };

  // Entries from before confirmedAt existed count as confirmed only if they got an answer
  const confirmedAt = previous?.confirmedAt
    || (previous && !/unreachable|check error|HTTP/.test(previous.reason) ? previous.checkedAt : null);
  const recent = confirmedAt && now - new Date(confirmedAt) < KEEP_LAST_ANSWER_DAYS * 86400000;
  return {
    allowed: Boolean(recent && previous.allowed),
    reason: recent
      ? `${result.reason}, keeping the answer from ${confirmedAt.slice(0, 10)}`
      : `${result.reason}, no recent answer to go by`,
    checkedAt,
    ...(confirmedAt && { confirmedAt }),
  };
}

// Check all sources and write robots-log.json
async function checkAll(sources) {
  const log = loadLog();

  for (const src of sources) {
    if (!src.url) continue;
    // A source can read several pages or sites: one disallowed address blocks the source
    let result;
    for (const url of src.urls || [src.url]) {
      const one = await checkOne(src.id, url);
      if (!result || !one.allowed) result = one;
      if (one.allowed === false) break;
    }
    result = withLastAnswer(result, log[src.id], new Date());
    log[src.id] = {
      url: src.url,
      active: src.active !== false,
      ...result,
    };
    if (src.note) log[src.id].note = src.note;
  }

  saveLog(log);
  console.log(`[robots] log saved — ${Object.keys(log).length} sources checked`);
  return log;
}

// ── Mode 2: Scraper reads last known result (no network call) ────────────
function isAllowed(sourceId) {
  const log = loadLog();
  const entry = log[sourceId];

  if (!entry) {
    console.log(`[robots] ✗ ${sourceId}: never checked — run "node scripts/robots-check.js" first`);
    return false;
  }

  if (!entry.allowed) {
    console.log(`[robots] ✗ ${sourceId}: blocked since ${entry.checkedAt} — ${entry.reason}`);
    return false;
  }

  console.log(`[robots] ✓ ${sourceId}: allowed (checked ${entry.checkedAt})`);
  return true;
}

// ── Watchlist: sources we tried that blocked us ─────────────────────────────
// These are checked daily even though we don't actively scrape them.
// If they ever unblock, the log will show allowed and we can add a parser.
const WATCHLIST = [
  { id: 'dtn-cashbids',        url: 'https://www.dtnpf.com/agriculture/web/ag/grains/local-grain-prices', note: 'DTN Progressive Farmer — local cash bids widget used by many elevators' },
  { id: 'cmegroup-corn',       url: 'https://www.cmegroup.com/markets/agriculture/grains/corn.html', note: 'CME Group — official CBOT corn futures' },
  { id: 'cmegroup-soybeans',   url: 'https://www.cmegroup.com/markets/agriculture/oilseeds/soybean.html', note: 'CME Group — official CBOT soybean futures' },
  { id: 'aghost-jennieo',      url: 'https://jennieo.aghostportal.com/index.cfm?show=11&mid=3&theLocation=4&layout=1046', note: 'Jennie-O AgHost portal — direct bid page, robots.txt blocks scrapers' },
];

// ── CLI: node robots-check.js  (runs checkAll for all configured sources) ─
if (require.main === module) {
  (async () => {
    const grainConfig = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'grain-config.json'), 'utf-8'));
    const barnsConfig = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'barns-config.json'), 'utf-8'));

    const sources = [];

    // Active sources
    for (const g of grainConfig) {
      if (g.disabled) continue;
      if (g.url) sources.push({ id: g.id, url: g.url, urls: [g.url, ...(g.alsoReads || [])], active: true });
    }
    for (const b of barnsConfig) {
      const urls = b.reports?.map(r => r.url) || (b.reportUrl ? [b.reportUrl] : []);
      if (urls.length) sources.push({ id: b.id, url: urls[0], urls, active: true });
    }

    // Futures history (scripts/scrape-futures-history.js)
    sources.push({ id: 'futures', url: 'https://query2.finance.yahoo.com/v8/finance/chart/ZC=F', active: true });

    // Watchlist (previously blocked or attempted)
    for (const w of WATCHLIST) {
      sources.push({ id: w.id, url: w.url, active: false, note: w.note });
    }

    const log = await checkAll(sources);

    // Report any watchlist changes
    for (const w of WATCHLIST) {
      const entry = log[w.id];
      if (entry && entry.allowed) {
        console.log(`\n🔔 WATCHLIST ALERT: ${w.id} is now ALLOWED — ${w.note}`);
      }
    }
  })();
}

module.exports = { checkAll, isAllowed, isDisallowed, withLastAnswer };
