const assert = require('node:assert/strict');
const {
  getAssetKey,
  getScoreTier,
  getExternalLinks,
  getTradingViewSymbol,
  buildSparklinePath,
  buildTrendSummary,
  buildSvgChartModel,
  buildAccumulationGauge,
  buildFundamentalSnapshot,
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

// 6. Phase 3: Accumulation Zone Gauge & Fundamental Snapshot
const gauge = buildAccumulationGauge({
  accumulationScore: 82,
  accumulationZone: 'deep-value',
  range52wPos: 0.25,
  ema200: 150,
  ema200Distance: -18.5,
  mayerMultiple: 0.815,
  high52w: 200,
  low52w: 100,
  high52wDistance: -37.5,
});
assert.ok(gauge);
assert.equal(gauge.zone, 'deep-value');
assert.equal(gauge.markerPct, 82);
assert.equal(gauge.range52wPct, 25);
assert.ok(gauge.guidance.includes('1.35×'));
assert.equal(buildAccumulationGauge({}), null);

const stockFund = buildFundamentalSnapshot({
  market: 'US',
  currency: 'USD',
  trailingPE: 18.5,
  forwardPE: 15.2,
  dividendYield: 3.45,
  roe: 22.4,
  marketCap: 250000000000,
  sector: 'Technology',
});
assert.equal(stockFund.kind, 'stock');
assert.equal(stockFund.hasData, true);
assert.equal(stockFund.items.find((i) => i.label === 'Dividend Yield').highlight, true);
assert.equal(stockFund.items.find((i) => i.label === 'ROE').highlight, true);

const cryptoFund = buildFundamentalSnapshot({
  market: 'Crypto',
  mayerMultiple: 0.92,
  ema200: 70000,
  ema200Distance: -8.0,
  weeklyRsi: 41.2,
  high52w: 100000,
  high52wDistance: -35.0,
  rank: 1,
  avgTurnover20: 25000000000,
});
assert.equal(cryptoFund.kind, 'crypto');
assert.equal(cryptoFund.items.find((i) => i.label === 'Mayer Multiple').highlight, true);

console.log('Watchlist: tiers, external links, TradingView symbol, sparkline, trend summary, SVG chart, accumulation gauge, fundamentals and catalog search passed');
