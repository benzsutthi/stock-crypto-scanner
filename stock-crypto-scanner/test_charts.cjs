const assert = require('node:assert/strict');
const {
  computeEmaSeries,
  synthesizeCandles,
  niceTicks,
  formatPrice,
  formatAxisPrice,
  formatShortDate,
} = require('./market-charts.js');

// 1. EMA series calculation
const ema3 = computeEmaSeries([10, 12, 14, 16, 18], 3);
assert.equal(ema3.length, 5);
assert.equal(ema3[0], 10);
assert.equal(ema3[1], 11);
assert.equal(ema3[2], 12.5);
assert.ok(ema3[4] > ema3[3] && ema3[4] < 18, 'EMA should smoothly lag rising closes');
assert.deepEqual(computeEmaSeries([], 20), []);

// 2. Synthesized candles vs real OHLC
const synthetic = synthesizeCandles([
  { date: '2026-12-01', close: 100 },
  { date: '2026-12-02', close: 104 },
  { date: '2026-12-03', close: 102 },
]);
assert.equal(synthetic.length, 3);
assert.equal(synthetic[1].isSynthetic, true);
assert.equal(synthetic[1].open, 100);
assert.equal(synthetic[1].close, 104);
assert.ok(synthetic[1].high >= 104 && synthetic[1].low <= 100, 'Synthetic wicks must enclose open/close body');

const realOhlc = synthesizeCandles([
  { date: '2026-12-01', open: 99, high: 105, low: 98, close: 103 },
]);
assert.equal(realOhlc[0].isSynthetic, false);
assert.equal(realOhlc[0].high, 105);
assert.equal(realOhlc[0].low, 98);

// 3. Nice axis ticks & formatting
const ticks = niceTicks(95, 155, 5);
assert.ok(ticks.length >= 3, 'Should generate clean axis ticks');
assert.ok(ticks.every((t, i) => i === 0 || t > ticks[i - 1]), 'Ticks must be strictly increasing');

const flatTicks = niceTicks(100, 100, 5);
assert.ok(flatTicks.length >= 2, 'Flat series should still produce valid ticks');

assert.equal(formatPrice(142.5, 'USD'), '$142.50');
assert.equal(formatPrice(42763.75, 'THB'), '฿42,764');
assert.equal(formatAxisPrice(125000), '125k');
assert.equal(formatShortDate('2026-12-28'), '28 Dec');

console.log('MarketCharts: EMA curves, synthetic/real OHLC candles, nice axis ticks and price/date formatting passed');
