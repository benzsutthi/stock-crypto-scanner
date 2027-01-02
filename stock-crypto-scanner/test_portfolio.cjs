const assert = require('node:assert');
const {
  calculatePortfolio,
  calculateRebalancePlan,
  validateHoldingInput,
  parseGoogleSheetUrl,
  parsePortfolioCsv,
  evaluateWebPortfolioAlerts,
  buildSimulatedEquityCurve,
  recordDailyPortfolioHistory,
} = require('./portfolio.js');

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

// 7. Exact THB fidelity, stale snapshot protection, valueThb=0 guard, Crypto (US) & banner header row
const exactCsv = [
  'My Portfolio Report,,,,',
  'Ticker,Asset Class,Shares/Units,avg invest,Current Price,Current Value THB,Total invest CostTHB',
  'JEPQ US,ETF (US),10,50,55,19000,17000',
  'SOL,Crypto (US),10,100,120,0,34000',
  'BONK,Crypto,100,(0.01),0.02,THB 2.00,(1.00)',
].join('\n');
const exactParsed = parsePortfolioCsv(exactCsv);
assert.strictEqual(exactParsed.holdings.length, 2, 'Negative cost row must be skipped');
const solHolding = exactParsed.holdings.find((h) => h.symbol === 'SOL');
assert.strictEqual(solHolding.market, 'Crypto', 'Crypto (US) must stay in Crypto market');
assert.strictEqual(solHolding.currency, 'USD', 'valueThb=0 must not misclassify USD crypto as THB');
const exactCalc = calculatePortfolio(exactParsed.holdings, {
  baseCurrency: 'THB',
  usdThbRate: 34.15,
  priceMap: { 'US:JEPQ': { price: 40, currency: 'USD' } }, // stale snapshot must NOT override sheetPrice 55
});
const jepqExact = exactCalc.items.find((i) => i.symbol === 'JEPQ');
assert.strictEqual(jepqExact.marketPrice, 55, 'Must prefer sheetPrice over snapshot');
assert.strictEqual(jepqExact.priceSource, 'sheet');
assert.strictEqual(jepqExact.costBase, 17000, 'Must use sheetCostThb exactly in THB mode');
assert.strictEqual(jepqExact.valueBase, 19000, 'Must use sheetValueThb exactly in THB mode');

// 8. US-classified rows denominated in THB (e.g. MSTRB) & THB row exact totalCost/pnl fidelity
const thbUsCsv = [
  'Ticker,Asset Class,Shares/Units,avg invest,Current Price,Current Value THB,Total invest CostTHB',
  'MSTRB,Stock (US),13.61228974,6471.935,2256.1588,30711.49,88097.86',
  'BTC(BROOK),Stock (TH),116000,0.369,0.19,22040.00,42763.75',
  'NVDA,Stock (US),10,100,150,51000,34000',
].join('\n');
const thbUsParsed = parsePortfolioCsv(thbUsCsv);
const mstrb = thbUsParsed.holdings.find((h) => h.symbol === 'MSTRB');
assert.strictEqual(mstrb.market, 'US', 'MSTRB should stay in US market group');
assert.strictEqual(mstrb.currency, 'THB', 'MSTRB with THB avg invest must be detected as THB, not USD');
const thbUsCalcThb = calculatePortfolio(thbUsParsed.holdings, { baseCurrency: 'THB', usdThbRate: 34 });
const brookThb = thbUsCalcThb.items.find((i) => i.symbol === 'BTC(BROOK)');
assert.strictEqual(brookThb.totalCost, 42763.75, 'THB row totalCost must match exact sheetCostThb (no rounding drift)');
assert.strictEqual(brookThb.currentValue, 22040.00, 'THB row currentValue must match exact sheetValueThb');
assert.ok(Math.abs(brookThb.pnl - (-20723.75)) < 1e-6, 'THB row PnL must match exact Google Sheet PnL');
const thbUsCalcUsd = calculatePortfolio(thbUsParsed.holdings, { baseCurrency: 'USD', usdThbRate: 34 });
const mstrbUsd = thbUsCalcUsd.items.find((i) => i.symbol === 'MSTRB');
assert.ok(Math.abs(mstrbUsd.valueBase - (30711.49 / 34)) < 1e-4, 'MSTRB must convert THB->USD properly in USD mode');

// 9. Portfolio Intelligence: alerts, simulated 60D equity curve, and daily history log
const signalMap = {
  'US:NVDA': {
    price: 115,
    suggestedStop: 120, // breach!
    score: 70,
    earlyCycle: true,
    accumulationZone: 'fair',
    accumulationScore: 40,
    returnHistory: [
      { date: '2026-12-29', close: 100 },
      { date: '2026-12-30', close: 110 },
      { date: '2026-12-31', close: 120 },
    ],
  },
  'Crypto:BTC': {
    price: 50000,
    suggestedStop: 45000,
    score: 10,
    earlyCycle: false,
    accumulationZone: 'deep-value',
    accumulationScore: 92,
    mayerMultiple: 0.78,
    returnHistory: [
      { date: '2026-12-29', close: 48000 },
      { date: '2026-12-30', close: 49000 },
      { date: '2026-12-31', close: 50000 },
    ],
  },
};
const intelAlerts = evaluateWebPortfolioAlerts(result, signalMap);
assert.ok(intelAlerts.some((a) => a.tone === 'stop' && a.symbol === 'NVDA'), 'Must detect ATR Stop breach');
assert.ok(intelAlerts.some((a) => a.tone === 'breakout' && a.symbol === 'NVDA'), 'Must detect Breakout/Early Cycle');
assert.ok(intelAlerts.some((a) => a.tone === 'dca' && a.symbol === 'BTC'), 'Must detect Deep Value DCA zone');
assert.ok(intelAlerts.some((a) => a.tone === 'conc'), 'Must detect >25% concentration');

const simCurve = buildSimulatedEquityCurve(result, signalMap, 60);
assert.strictEqual(simCurve.length, 3);
assert.strictEqual(simCurve[2].value, Number(result.totalValueBase.toFixed(2)), 'Final point must pin to exact live value');

let hist = recordDailyPortfolioHistory([], '2026-12-30', { totalValueBase: 100000, totalCostBase: 90000 });
hist = recordDailyPortfolioHistory(hist, '2026-12-30', { totalValueBase: 105000, totalCostBase: 90000 });
hist = recordDailyPortfolioHistory(hist, '2026-12-31', { totalValueBase: 110000, totalCostBase: 90000 });
assert.strictEqual(hist.length, 2, 'Daily history must dedup same date');
assert.strictEqual(hist[0].value, 105000);

console.log('Portfolio: multi-currency allocation, group breakdown, live P&L fallback, Google Sheets CSV/URL hardening, exact THB fidelity, US-THB detection, Portfolio Intelligence & Equity Curve, Target % and Smart DCA Rebalancer passed');
