const assert = require('node:assert');
const { calculatePortfolio, calculateRebalancePlan, validateHoldingInput, parseGoogleSheetUrl, parsePortfolioCsv } = require('./portfolio.js');

// 1. Multi-asset allocation with mixed THB & USD currencies
const result = calculatePortfolio(
  [
    { id: '1', symbol: 'PTT', market: 'Thai', currency: 'THB', cost: 30, quantity: 1000 }, // 30,000 THB
    { id: '2', symbol: 'NVDA', market: 'US', currency: 'USD', cost: 100, quantity: 10 }, // 1,000 USD = 35,000 THB
    { id: '3', symbol: 'BTC', market: 'Crypto', currency: 'USD', cost: 50000, quantity: 0.02 }, // 1,000 USD = 35,000 THB
  ],
  {
    baseCurrency: 'THB',
    usdThbRate: 35,
    weightBy: 'value',
    priceMap: {
      'Thai:PTT': { price: 33 }, // 33,000 THB (+10%)
      'US:NVDA': { price: 120 }, // 1,200 USD = 42,000 THB (+20%)
      // BTC has no live price -> falls back to cost 35,000 THB
    },
  }
);

assert.strictEqual(result.items.length, 3);
assert.strictEqual(result.totalCostBase, 100000);
assert.strictEqual(result.totalValueBase, 110000);
assert.strictEqual(result.totalPnlBase, 10000);
assert.strictEqual(result.liveCount, 2);

const totalPct = result.items.reduce((s, i) => s + i.allocationPct, 0);
assert.ok(Math.abs(totalPct - 100) < 1e-6, 'Allocations must sum to 100%');
const nvda = result.items.find((i) => i.symbol === 'NVDA');
assert.ok(Math.abs(nvda.allocationPct - (42000 / 110000) * 100) < 1e-6);
assert.strictEqual(nvda.pnlPct, 20);

// 1b. Asset group breakdown (Crypto, US Stock, TH Stock)
assert.strictEqual(result.groups.length, 3, 'Should show Crypto, US Stock, TH Stock (no Other when empty)');
const gUs = result.groups.find((g) => g.key === 'US');
const gCrypto = result.groups.find((g) => g.key === 'Crypto');
const gThai = result.groups.find((g) => g.key === 'Thai');
assert.strictEqual(gUs.label, 'US Stock');
assert.strictEqual(gCrypto.label, 'Crypto');
assert.strictEqual(gThai.label, 'TH Stock');
assert.ok(Math.abs(gUs.allocationPct - (42000 / 110000) * 100) < 1e-6);
assert.ok(Math.abs(gCrypto.allocationPct - (35000 / 110000) * 100) < 1e-6);
assert.ok(Math.abs(gThai.allocationPct - (33000 / 110000) * 100) < 1e-6);
const groupPctSum = result.groups.reduce((s, g) => s + g.allocationPct, 0);
assert.ok(Math.abs(groupPctSum - 100) < 1e-6, 'Group allocations must sum to 100%');

// 2. Weight by cost mode
const costMode = calculatePortfolio(
  [
    { symbol: 'A', market: 'Thai', currency: 'THB', cost: 10, quantity: 100 },
    { symbol: 'B', market: 'Thai', currency: 'THB', cost: 30, quantity: 100 },
  ],
  { baseCurrency: 'THB', weightBy: 'cost', priceMap: { 'Thai:A': { price: 50 } } }
);
assert.strictEqual(costMode.items.find((i) => i.symbol === 'A').allocationPct, 25);
assert.strictEqual(costMode.items.find((i) => i.symbol === 'B').allocationPct, 75);

// 3. Validation
assert.throws(() => validateHoldingInput({ symbol: '', cost: 10, quantity: 1 }));
assert.throws(() => validateHoldingInput({ symbol: 'PTT', cost: 0, quantity: 10 }));
assert.throws(() => validateHoldingInput({ symbol: 'PTT', cost: 10, quantity: -5 }));

// 4. Google Sheets URL & CSV import
const csvUrl = parseGoogleSheetUrl('https://docs.google.com/spreadsheets/d/SAMPLE_SHEET_ID_123/edit?gid=987654#gid=987654');
assert.strictEqual(
  csvUrl,
  'https://docs.google.com/spreadsheets/d/SAMPLE_SHEET_ID_123/gviz/tq?tqx=out:csv&gid=987654'
);
assert.strictEqual(
  parseGoogleSheetUrl('https://docs.google.com/spreadsheets/d/SAMPLE_SHEET_ID_123/edit?usp=drivesdk'),
  'https://docs.google.com/spreadsheets/d/SAMPLE_SHEET_ID_123/gviz/tq?tqx=out:csv&gid=0'
);

const sampleCsv = [
  'Ticker,Asset Class,Shares/Units,avg invest,Current Price,Current Value THB,Total invest CostTHB',
  'JEPQ US,ETF (US),29.0124110,56.457,54.0300,53280.70,55673.5806',
  'SCB,Stock (TH),,,153.5000,0.00,',
  'BTCTHB,Crypto,0.0546437,5313893.611,2053747.8580,112224.38,290370.8083',
  'ondo,Crypto,1351.769884,21.918,10.6540,14401.76,29627.61',
  'KT-JEPQ,THFund,492.1125,10.000,9.5786,4713.75,4921.13',
  ',,,,,660317.97,1395789.263',
].join('\n');

const imported = parsePortfolioCsv(sampleCsv);
assert.strictEqual(imported.holdings.length, 4);
assert.strictEqual(imported.holdings[0].symbol, 'JEPQ');
assert.strictEqual(imported.holdings[0].currency, 'USD');
assert.strictEqual(imported.holdings[1].symbol, 'BTCTHB');
assert.strictEqual(imported.holdings[1].currency, 'THB');
assert.strictEqual(imported.holdings[2].symbol, 'ONDO');
assert.strictEqual(imported.holdings[2].currency, 'THB');
assert.strictEqual(imported.holdings[3].symbol, 'KT-JEPQ');
assert.strictEqual(imported.holdings[3].currency, 'THB');
assert.ok(imported.inferredUsdThbRate > 33 && imported.inferredUsdThbRate < 35);

const sheetCalc = calculatePortfolio(imported.holdings, {
  baseCurrency: 'THB',
  usdThbRate: imported.inferredUsdThbRate,
});
assert.strictEqual(sheetCalc.liveCount, 4);
assert.strictEqual(sheetCalc.groups.length, 4, 'Includes Other / Fund when THFund exists');
assert.strictEqual(sheetCalc.groups.find((g) => g.key === 'Crypto').count, 2);
assert.strictEqual(sheetCalc.groups.find((g) => g.key === 'US').count, 1);
assert.strictEqual(sheetCalc.groups.find((g) => g.key === 'Thai').count, 0);
assert.strictEqual(sheetCalc.groups.find((g) => g.key === 'Other').count, 1);

// 5. Smart DCA & 2-Tier Portfolio Rebalancer + Google Sheets Target %
const targetCsv = [
  'Ticker,Asset Class,Shares/Units,avg invest,Current Price,Target %',
  'PTT,Stock (TH),1000,30,30,20%',
  'NVDA,Stock (US),10,100,100,50%',
  'BTC,Crypto,0.01,50000,50000,30%',
].join('\n');
const parsedTargets = parsePortfolioCsv(targetCsv);
assert.strictEqual(parsedTargets.holdings[0].targetPct, 20);
assert.strictEqual(parsedTargets.holdings[1].targetPct, 50);
assert.strictEqual(parsedTargets.holdings[2].targetPct, 30);

const planBase = calculatePortfolio(parsedTargets.holdings, { baseCurrency: 'THB', usdThbRate: 35 });
const purePlan = calculateRebalancePlan(planBase, {
  budget: 10000,
  mode: 'pure',
  baseCurrency: 'THB',
  usdThbRate: 35,
  groupTargets: { Crypto: 30, US: 50, Thai: 20, Other: 0 },
  driftThreshold: 5,
});
const pureBuySum = purePlan.recommendations.reduce((s, r) => s + r.buyBase, 0);
assert.ok(Math.abs(pureBuySum - 10000) < 1e-4, 'Pure rebalance must allocate 100% of DCA budget');
assert.ok(purePlan.alerts.length > 0, 'Should trigger drift alert when allocation deviates >= 5%');

const smartPlan = calculateRebalancePlan(planBase, {
  budget: 10000,
  mode: 'smart',
  baseCurrency: 'THB',
  usdThbRate: 35,
  groupTargets: { Crypto: 30, US: 50, Thai: 20, Other: 0 },
  zoneMap: {
    'Crypto:BTC': { accumulationZone: 'deep-value', accumulationLabel: 'Deep Value' },
    'US:NVDA': { accumulationZone: 'overheated', accumulationLabel: 'Overheated' },
  },
});
const smartBuySum = smartPlan.recommendations.reduce((s, r) => s + r.buyBase, 0);
assert.ok(Math.abs(smartBuySum - 10000) < 1e-4, 'Smart DCA must allocate 100% of DCA budget');
const btcPure = purePlan.recommendations.find((r) => r.symbol === 'BTC').buyBase;
const btcSmart = smartPlan.recommendations.find((r) => r.symbol === 'BTC').buyBase;
assert.ok(btcSmart > btcPure, 'Smart DCA should allocate more to deep-value BTC than pure rebalance');

// 6. Google Sheets fetch & CSV parsing hardening
assert.strictEqual(
  parseGoogleSheetUrl('https://docs.google.com/spreadsheets/d/e/2PACX-SAMPLE123/pubhtml?gid=555&single=true'),
  'https://docs.google.com/spreadsheets/d/e/2PACX-SAMPLE123/pub?gid=555&single=true&output=csv'
);
assert.strictEqual(
  parseGoogleSheetUrl('https://docs.google.com/spreadsheets/d/e/2PACX-SAMPLE123/pub?output=csv'),
  'https://docs.google.com/spreadsheets/d/e/2PACX-SAMPLE123/pub?output=csv'
);
assert.throws(
  () => parsePortfolioCsv('<!DOCTYPE html><html><body>Sign in</body></html>'),
  /Anyone with the link/
);
const trickyCsv = [
  '\uFEFFTicker,Asset Class,Total invest CostTHB,Shares/Units,avg invest,Market Price',
  'WHART,REIT Trust,10000,1000,10,11',
  'Total,,10000,1000,10,11',
].join('\n');
const tricky = parsePortfolioCsv(trickyCsv);
assert.strictEqual(tricky.holdings.length, 1, 'Should skip Total summary row');
assert.strictEqual(tricky.holdings[0].symbol, 'WHART');
assert.strictEqual(tricky.holdings[0].cost, 10, 'Must prefer avg invest over Total invest CostTHB');
assert.strictEqual(tricky.holdings[0].currency, 'THB', 'Trust must not be misclassified as US/USD');
assert.strictEqual(tricky.holdings[0].sheetPrice, 11, 'Should support Market Price column');

console.log('Portfolio: multi-currency allocation, group breakdown, live P&L fallback, Google Sheets CSV/URL hardening, Target % and Smart DCA Rebalancer passed');
