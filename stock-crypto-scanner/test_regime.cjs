const assert = require('node:assert/strict');
const {
  classifyRegime,
  computeMarketBreadth,
  computeSectorHeatmap,
  pickTopOpportunities,
} = require('./regime.js');

// 1. Regime classification bands
assert.equal(classifyRegime(15).key, 'extreme-fear');
assert.equal(classifyRegime(35).key, 'bearish');
assert.equal(classifyRegime(50).key, 'neutral');
assert.equal(classifyRegime(68).key, 'bullish');
assert.equal(classifyRegime(85).key, 'overheated');

// 2. Market breadth calculation
const sampleAssets = [
  { market: 'US', symbol: 'NVDA', sector: 'Technology', price: 150, change: 3.5, ema20: 140, ema50: 130, ema200: 120, rsi: 68, relativeStrength20: 8.5, score: 80, accumulationZone: 'fair', accumulationScore: 40, earlyCycle: true },
  { market: 'US', symbol: 'AAPL', sector: 'Technology', price: 210, change: 1.2, ema20: 205, ema50: 200, ema200: 190, rsi: 58, relativeStrength20: 3.0, score: 60, accumulationZone: 'accumulate', accumulationScore: 70, earlyCycle: false },
  { market: 'US', symbol: 'XOM', sector: 'Energy', price: 95, change: -2.1, ema20: 100, ema50: 105, ema200: 110, rsi: 32, relativeStrength20: -5.2, score: 10, accumulationZone: 'deep-value', accumulationScore: 92, earlyCycle: false },
  { market: 'Thai', symbol: 'PTT', sector: 'Energy', price: 32, change: -0.5, ema20: 33, ema50: 34, ema200: 35, rsi: 34, relativeStrength20: -2.0, score: 15, accumulationZone: 'deep-value', accumulationScore: 85, earlyCycle: false },
];

const breadth = computeMarketBreadth(sampleAssets);
assert.equal(breadth.total, 4);
assert.equal(breadth.advancers, 2);
assert.equal(breadth.decliners, 2);
assert.equal(breadth.aboveEma200Pct, 50);
assert.equal(breadth.aboveEma50Pct, 50);
assert.equal(breadth.rsiOversold, 2);
assert.equal(breadth.rsiOverbought, 1);
assert.equal(breadth.earlyCycleCount, 1);
assert.equal(breadth.zones['deep-value'], 2);
assert.ok(breadth.regimeScore >= 40 && breadth.regimeScore <= 60, 'Balanced sample should land near neutral');

// 3. Sector heatmap grouping & sorting
const sectors = computeSectorHeatmap(sampleAssets, { market: 'All', sortBy: 'rs20' });
assert.equal(sectors.length, 2);
assert.equal(sectors[0].sector, 'Technology');
assert.equal(sectors[0].count, 2);
assert.equal(sectors[0].aboveEma50Pct, 100);
assert.equal(sectors[0].topLeaders[0].symbol, 'NVDA');

const usOnly = computeSectorHeatmap(sampleAssets, { market: 'US', sortBy: 'rs20' });
assert.equal(usOnly.find((s) => s.sector === 'Energy').count, 1);

// 4. Top opportunities ranking
const opps = pickTopOpportunities(sampleAssets);
assert.equal(opps.momentum[0].symbol, 'NVDA');
assert.equal(opps.deepValue[0].symbol, 'XOM');

console.log('MarketRegime: regime bands, EMA/AD/RSI breadth, sector heatmap and opportunity ranking passed');
