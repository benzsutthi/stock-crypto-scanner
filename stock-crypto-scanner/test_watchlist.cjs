const assert = require('node:assert/strict');
const {
  getAssetKey,
  getScoreTier,
  getExternalLinks,
  getTradingViewSymbol,
  buildSparklinePath,
  buildTrendSummary,
  buildSvgChartModel,
  searchCatalog,
} = require('./watchlist.js');

// 1. Asset key & score tiers
assert.equal(getAssetKey({ market: 'US', symbol: 'NVDA' }), 'US:NVDA');
assert.equal(getScoreTier(75).tier, 'high');
assert.equal(getScoreTier(50).tier, 'strong');
assert.equal(getScoreTier(25).tier, 'mid');
assert.equal(getScoreTier(10).tier, 'low');
assert.equal(getScoreTier(0).tier, 'zero');

// 2. External research links & TradingView symbol mapping
const thLinks = getExternalLinks({ market: 'Thai', symbol: 'PTT', currency: 'THB' });
assert.ok(thLinks.some((l) => l.url.includes('SET%3APTT')));
assert.ok(thLinks.some((l) => l.url.includes('PTT.BK')));
assert.ok(thLinks.some((l) => l.url.includes('set.or.th')));
assert.ok(thLinks.some((l) => l.internal && l.url.includes('average-cost.html')));

const cryptoLinks = getExternalLinks({ market: 'Crypto', symbol: 'BTC', id: 'bitcoin', currency: 'USD' });
assert.ok(cryptoLinks.some((l) => l.url.includes('BINANCE%3ABTCUSDT')));
assert.ok(cryptoLinks.some((l) => l.url.includes('coingecko.com/en/coins/bitcoin')));

assert.equal(getTradingViewSymbol({ market: 'Thai', symbol: 'ptt' }), 'SET:PTT');
assert.equal(getTradingViewSymbol({ market: 'US', symbol: 'nvda' }), 'NVDA');
assert.equal(getTradingViewSymbol({ market: 'Crypto', symbol: 'btc' }), 'BINANCE:BTCUSDT');
assert.equal(getTradingViewSymbol({ market: 'Crypto', symbol: 'USDT' }), 'CRYPTO:USDTUSD');

// 3. Trend summary & sparkline
assert.equal(buildTrendSummary({ price: 110, ema20: 105, ema50: 100 }).tone, 'up');
assert.equal(buildTrendSummary({ price: 90, ema20: 100, ema50: 105 }).tone, 'down');
assert.equal(buildTrendSummary({ price: 102, ema20: 105, ema50: 100 }).tone, 'mid');

const spark = buildSparklinePath([{ close: 10 }, { close: 12 }, { close: 15 }]);
assert.ok(spark && spark.up === true && spark.points.split(' ').length === 3);
assert.equal(buildSparklinePath([{ close: 10 }]), null);

// 4. SVG price chart model
const chart = buildSvgChartModel(
  [
    { date: '2026-10-01', close: 100 },
    { date: '2026-10-02', close: 105 },
    { date: '2026-10-03', close: 110 },
  ],
  { ema20: 104, ema50: 98, high20: 112 }
);
assert.ok(chart);
assert.equal(chart.coords.length, 3);
assert.equal(chart.startDate, '2026-10-01');
assert.equal(chart.endDate, '2026-10-03');
assert.ok(Math.abs(chart.periodChangePct - 10) < 1e-6);
assert.ok(chart.linePath.startsWith('M'));
assert.ok(chart.ema20Y !== null && chart.ema50Y !== null && chart.high20Y !== null);
assert.equal(buildSvgChartModel([{ date: '2026-10-01', close: 100 }]), null);

// 5. Catalog search ranking (exact match first, then score)
const catalog = [
  { market: 'US', symbol: 'NVDA', name: 'NVIDIA', score: 50 },
  { market: 'US', symbol: 'NVAX', name: 'Novavax', score: 80 },
  { market: 'Thai', symbol: 'PTT', name: 'ปตท.', score: 40 },
];
const found = searchCatalog(catalog, 'nvda');
assert.equal(found.length, 1);
assert.equal(found[0].symbol, 'NVDA');
const foundPrefix = searchCatalog(catalog, 'nv');
assert.equal(foundPrefix[0].symbol, 'NVAX');

console.log('Watchlist: tiers, external links, TradingView symbol, sparkline, trend summary, SVG chart model and catalog search passed');
