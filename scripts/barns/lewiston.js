// scripts/barns/lewiston.js
// Lewiston Sales, Inc. — Lewiston MN
// One plain HTML page with small tables: fat steers, feeder cattle, cows, bulls and calves.
//
// Cow, bull, calf and Holstein heifer prices are on the page but have no place in the saved
// format yet, so they are not read.
// ─────────────────────────────────────────────────────────────────────────────

'use strict';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december'];

const clean = s => s.replace(/[\s\u00a0]+/g, ' ').trim();

// "174.00 TO 180.00" → {low, high}; "UP TO 1575.00" → {low: null, high}; anything else → null
function priceRange(text, min, max) {
  const m = text.match(/^(?:(\d+\.\d{2})|UP) TO (\d+\.\d{2})$/i);
  if (!m) return null;
  const low = m[1] ? parseFloat(m[1]) : null, high = parseFloat(m[2]);
  if (high < min || high > max || (low !== null && (low < min || low > high))) return null;
  return { low, high };
}

function span(ranges) {
  if (!ranges.length) return null;
  const lows = ranges.map(r => r.low).filter(v => v != null);
  return { low: lows.length ? Math.min(...lows) : null, high: Math.max(...ranges.map(r => r.high)) };
}

async function parse({ id, $ }) {
  const fail = error => ({ slaughter: null, feeder: null, source: 'fetch_failed', error });

  const dm = clean($('body').text()).match(/Sale Date:\s*([A-Z]+) (\d{1,2}),? (\d{4})/i);
  const month = dm ? MONTHS.indexOf(dm[1].toLowerCase()) : -1;
  if (month < 0) return fail('no sale date on the page');
  const reportDate = `${dm[3]}-${String(month + 1).padStart(2, '0')}-${dm[2].padStart(2, '0')}`;

  // Each table: a heading row, then "label | price" rows
  const fat = { beef: [], holstein: [] };
  const feederWeights = [];
  $('table').each((_, table) => {
    const heading = clean($(table).find('th').text()).toUpperCase();
    $(table).find('tbody tr').each((_, tr) => {
      const cells = $(tr).find('td').map((_, td) => clean($(td).text())).get();
      const [label = '', price = ''] = cells;
      if (!price) return;

      const fatType = heading.match(/^(HOLSTEIN|BEEF) FAT STEERS/);
      if (fatType) {
        // Prime and Choice only: Select reads "189.00 AND DOWN"
        const r = priceRange(price, 50, 500);
        if (r) fat[fatType[1].toLowerCase()].push(r);
        return;
      }

      const feeder = heading.match(/^(HOLSTEIN|CROSSBRED|BEEF) FEEDER (STEER|HEIFER)/);
      const wm = label.match(/(\d{3})\s*[-–]\s*(\d{3,4})#/);
      if (!feeder || !wm) return;
      const from = parseInt(wm[1]), to = parseInt(wm[2]);
      const r = priceRange(price, 100, 900);
      if (!r || from >= to) {
        if (/\d/.test(price)) console.warn(`[${id}] SKIP: ${heading} ${label} ${price}`);
        return;
      }
      feederWeights.push({
        range: `${from}–${to}#`, low: r.low, price: r.high,
        types: [feeder[1].toLowerCase()],
        label: feeder[1] === 'HOLSTEIN' ? 'hol' : feeder[2] === 'HEIFER' ? 'heifers' : 'steers',
      });
    });
  });

  const slaughter = { beef: span(fat.beef), crossbred: null, holstein: span(fat.holstein) };
  const ofType = t => span(feederWeights.filter(w => w.types[0] === t).map(w => ({ low: w.low, high: w.price })));
  const feeder = { beef: ofType('beef'), crossbred: ofType('crossbred'), holstein: ofType('holstein'), liteTest: false };
  if (!slaughter.beef && !slaughter.holstein && !feederWeights.length) return fail('no usable prices on the page');

  console.log(`[${id}] ${reportDate}: slaughter ${JSON.stringify(slaughter)}, ${feederWeights.length} feeder rows`);
  return {
    slaughter, feeder, feederWeights, reportDate,
    saleDay: new Date(reportDate + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long' }),
    liteTestNote: null, repSales: null, hogs: null, source: 'scraped', error: null,
  };
}

module.exports = { parse };
