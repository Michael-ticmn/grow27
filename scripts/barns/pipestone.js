// scripts/barns/pipestone.js
// Pipestone Livestock Auction Market — Pipestone MN
// Two plain-text pages that list the actual lots sold: "7 head....293#.......$618.00 Blk"
//
//   /feeder-cattle          2nd and 4th Thursdays. Beef, beef on dairy and Holstein, by sex.
//   /slaughter-fat-bulls    Tuesdays. Cows, fat cattle and bulls, each with its own date.
//
// Price ranges come from the lots. The barn says they cover most, not all, of the sale.
// ─────────────────────────────────────────────────────────────────────────────

'use strict';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december'];

const LOT_RE = /^(\d{1,3}) ?head[ .…]*(\d{3,4}) ?#[ .…]*\$? ?(\d{2,3}\.\d{2})\b/i;
const emptyRep = () => ({
  finishWeightAvgs: [], feederWeightAvgs: [], bullsWeightAvgs: [], cowsWeightAvgs: [],
  headCount: { finished: 0, feeder: 0, bulls: 0, cows: 0 },
});

function pageLines($) {
  const body = $('body').clone();
  body.find('script, style, noscript, nav, header, footer').remove();
  // In a browser the site adds a shortened second copy of the text, which would count lots twice
  body.find('a[href="#show more content"]').parent().remove();
  body.find('br').replaceWith('\n');
  body.find('p, div, li, tr, h1, h2, h3, h4, h5, h6').append('\n');
  return body.text().split('\n').map(l => l.replace(/[\s\u00a0]+/g, ' ').trim()).filter(Boolean);
}

function findDate(line) {
  const m = line.match(/([A-Z]+) (\d{1,2})(?:st|nd|rd|th)?,? ?(\d{4})/i);
  const month = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
  return month < 0 ? null : `${m[3]}-${String(month + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

function readLot(line, minPrice, maxPrice) {
  const m = line.match(LOT_RE);
  if (!m) return null;
  const lot = { head: parseInt(m[1]), weight: parseInt(m[2]), price: parseFloat(m[3]) };
  return lot.head > 0 && lot.price >= minPrice && lot.price <= maxPrice ? lot : null;
}

// Lots → one row per 100 lbs (and type, and sex for feeders), with the head-weighted average price
function averages(lots, withType) {
  const buckets = new Map();
  for (const { head, weight, price, type, sex } of lots) {
    const from = Math.floor(weight / 100) * 100;
    const key = `${from}|${withType ? type : ''}|${sex || ''}`;
    if (!buckets.has(key)) buckets.set(key, { from, type, sex, sum: 0, head: 0 });
    const b = buckets.get(key);
    b.sum += price * head;
    b.head += head;
  }
  return [...buckets.values()].sort((a, b) => a.from - b.from).map(b => ({
    range: `${b.from}-${b.from + 99} lbs`, ...(withType ? { type: b.type } : {}), ...(b.sex ? { sex: b.sex } : {}),
    avgPrice: parseFloat((b.sum / b.head).toFixed(2)), head: b.head,
  }));
}

const headOf = lots => lots.reduce((n, l) => n + l.head, 0);
const spanOf = lots => (lots.length
  ? { low: Math.min(...lots.map(l => l.price)), high: Math.max(...lots.map(l => l.price)) } : null);

function result(fields) {
  const { reportDate } = fields;
  return {
    slaughter: { beef: null, crossbred: null, holstein: null },
    feeder: { beef: null, crossbred: null, holstein: null, liteTest: false },
    feederWeights: [], liteTestNote: null, repSales: null, hogs: null, source: 'scraped', error: null,
    saleDay: new Date(reportDate + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long' }),
    ...fields,
  };
}

const fail = error => ({ slaughter: null, feeder: null, source: 'fetch_failed', error });

// ── Feeder sale ──────────────────────────────────────────────────────────────

function parseFeeder(lines, start, id) {
  const reportDate = findDate(lines[start]);
  if (!reportDate) return fail('feeder results have no date');

  const lots = [];
  let type = null, sex = null;
  for (const line of lines.slice(start + 1)) {
    if (/^beef results/i.test(line))                { type = 'beef'; sex = null; continue; }
    if (/^beef on dairy (steers|heifers)/i.test(line)) { type = 'crossbred'; sex = /steers/i.test(line) ? 'steers' : 'heifers'; continue; }
    if (/^holstein (steers|heifers)/i.test(line))   { type = 'holstein'; sex = /steers/i.test(line) ? 'steers' : 'heifers'; continue; }
    if (/^steers\b/i.test(line))                    { sex = 'steers'; continue; }
    if (/^heifers\b/i.test(line))                   { sex = 'heifers'; continue; }
    // Priced by the head, or not feeder cattle
    if (/^(baby calves|beef calves|hol calves|cows|pairs|stock cows|bred)\b/i.test(line)) { type = null; sex = null; continue; }
    const lot = readLot(line, 100, 900);
    if (lot && type && sex) lots.push({ ...lot, type, sex });
    else if (/^\d+ ?head\b.*#/i.test(line)) console.warn(`[${id}] feeder SKIP: "${line}"`);
  }
  if (!lots.length) return fail('no feeder lots in the results');

  const rows = new Map();
  for (const lot of lots) {
    const from = Math.floor(lot.weight / 100) * 100;
    const key = `${lot.type}|${lot.sex}|${from}`;
    if (!rows.has(key)) rows.set(key, { from, type: lot.type, sex: lot.sex, lots: [] });
    rows.get(key).lots.push(lot);
  }
  const feederWeights = [...rows.values()].sort((a, b) => a.from - b.from).map(r => {
    const s = spanOf(r.lots);
    return {
      range: `${r.from}–${r.from + 100}#`, low: s.low, price: s.high, types: [r.type],
      label: r.type === 'holstein' && r.sex === 'steers' ? 'hol' : r.sex,
    };
  });
  const of = t => spanOf(lots.filter(l => l.type === t));
  const repSales = emptyRep();
  repSales.feederWeightAvgs = averages(lots, true);
  repSales.headCount.feeder = headOf(lots);
  console.log(`[${id}] feeder ${reportDate}: ${lots.length} lots, ${headOf(lots)} head, ${feederWeights.length} rows`);
  return result({
    reportDate, feederWeights, repSales,
    feeder: { beef: of('beef'), crossbred: of('crossbred'), holstein: of('holstein'), liteTest: false },
  });
}

// ── Fat cattle, cows and bulls ───────────────────────────────────────────────

// "Fed Beef Cattle $190.00 - $207.75", "Dairy-X .....up to $207.75"
function summaryRange(lines, re) {
  const line = lines.find(l => re.test(l));
  const m = line && line.match(/(?:(\d{2,3}\.\d{2}) ?-|up to) ?\$? ?(\d{2,3}\.\d{2})/i);
  if (!m) return null;
  const low = m[1] ? parseFloat(m[1]) : null, high = parseFloat(m[2]);
  return high < 50 || high > 500 || (low !== null && (low < 50 || low > high)) ? null : { low, high };
}

function parseSlaughter(lines, id) {
  // Three result blocks, each under a heading with its own date
  const heads = lines.map((l, i) => ({ i, kind: (l.match(/^(slaughter cow|fat cattle|bull) results/i) || [])[1] }))
    .filter(h => h.kind);
  const block = kind => {
    const n = heads.findIndex(h => h.kind.toLowerCase() === kind);
    if (n < 0) return { date: null, lines: [] };
    return { date: findDate(lines[heads[n].i]), lines: lines.slice(heads[n].i + 1, heads[n + 1]?.i) };
  };
  const fat = block('fat cattle');
  if (!fat.date) return fail('fat cattle results have no date');

  const finished = [];
  let type = null;
  for (const line of fat.lines) {
    if (/^(steers|heifers)\b/i.test(line))  { type = 'beef'; continue; }
    if (/^dairy[ -]?x/i.test(line))         { type = 'crossbred'; continue; }
    if (/^(dairy|holstein)\b/i.test(line))  { type = 'holstein'; continue; }
    const lot = readLot(line, 50, 500);
    if (lot && type) finished.push({ ...lot, type });
    else if (/^\d+ ?head\b.*#/i.test(line)) console.warn(`[${id}] fat cattle SKIP: "${line}"`);
  }
  // Cows and bulls only count toward this sale when their block has the same date
  const lotsFrom = b => (b.date === fat.date ? b.lines.map(l => readLot(l, 30, 400)).filter(Boolean) : []);
  const cows = lotsFrom(block('slaughter cow')), bulls = lotsFrom(block('bull'));

  const slaughter = {
    beef: summaryRange(fat.lines, /^fed beef/i),
    crossbred: summaryRange(fat.lines, /^dairy[ -]?x/i),
    holstein: summaryRange(fat.lines, /^fed dairy/i),
  };
  if (!Object.values(slaughter).some(Boolean)) return fail('no fat cattle prices in the results');

  const repSales = emptyRep();
  repSales.finishWeightAvgs = averages(finished, true);
  repSales.cowsWeightAvgs = averages(cows, false);
  repSales.bullsWeightAvgs = averages(bulls, false);
  Object.assign(repSales.headCount, { finished: headOf(finished), cows: headOf(cows), bulls: headOf(bulls) });
  console.log(`[${id}] slaughter ${fat.date}: ${JSON.stringify(slaughter)}, head ${JSON.stringify(repSales.headCount)}`);
  return result({ reportDate: fat.date, slaughter, repSales });
}

// ── Main parse function (called by orchestrator) ─────────────────────────────

async function parse({ id, $ }) {
  const lines = pageLines($);
  if (lines.some(l => /^fat cattle results/i.test(l))) return parseSlaughter(lines, id);
  const start = lines.findIndex(l => /^results\b.*\d{4}/i.test(l));
  return start < 0 ? fail('no results on the page') : parseFeeder(lines, start, id);
}

module.exports = { parse };
