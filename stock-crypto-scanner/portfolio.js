const PORTFOLIO_COLORS = [
  '#a8f05f', '#60a5fa', '#f59e0b', '#c084fc', '#34d399',
  '#f472b6', '#38bdf8', '#fb7185', '#facc15', '#a78bfa'
];

const GROUP_META = {
  Crypto: { key: 'Crypto', label: 'Crypto', color: '#f59e0b' },
  US: { key: 'US', label: 'US Stock', color: '#60a5fa' },
  Thai: { key: 'Thai', label: 'TH Stock', color: '#a8f05f' },
  Other: { key: 'Other', label: 'Other / Fund', color: '#c084fc' },
};

function toBaseCurrency(amount, currency, baseCurrency, usdThbRate) {
  const rate = Number.isFinite(usdThbRate) && usdThbRate > 0 ? usdThbRate : 34.5;
  const normalized = currency === 'USDT' ? 'USD' : currency;
  if (normalized === baseCurrency) return amount;
  if (normalized === 'USD' && baseCurrency === 'THB') return amount * rate;
  if (normalized === 'THB' && baseCurrency === 'USD') return amount / rate;
  return amount;
}

function validateHoldingInput({ symbol, cost, quantity }) {
  const cleanSymbol = String(symbol || '').trim().toUpperCase();
  if (!cleanSymbol) throw new Error('กรุณาระบุชื่อสินทรัพย์หรือ Ticker');
  if (!Number.isFinite(cost) || cost <= 0) throw new Error('ต้นทุนต่อหน่วยต้องมากกว่า 0');
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('จำนวนหุ้น/เหรียญต้องมากกว่า 0');
  return cleanSymbol;
}

function calculatePortfolio(holdings, options = {}) {
  const baseCurrency = options.baseCurrency === 'USD' ? 'USD' : 'THB';
  const usdThbRate = Number.isFinite(options.usdThbRate) && options.usdThbRate > 0 ? options.usdThbRate : 34.5;
  const priceMap = options.priceMap || {};
  const weightBy = options.weightBy === 'cost' ? 'cost' : 'value';

  const items = holdings.map((h, idx) => {
    const symbol = String(h.symbol || '').trim().toUpperCase();
    const market = h.market || 'Other';
    const currency = h.currency || (market === 'Thai' ? 'THB' : 'USD');
    const cost = Number(h.cost);
    const quantity = Number(h.quantity);
    if (!symbol || !Number.isFinite(cost) || cost <= 0 || !Number.isFinite(quantity) || quantity <= 0) {
      return null;
    }

    const key = `${market}:${symbol}`;
    const quote = priceMap[key] ?? priceMap[symbol] ?? null;
    const quoteMatchesCurrency = quote && (!quote.currency || quote.currency === currency || (quote.currency === 'USD' && currency === 'USDT'));
    const liveFromSnapshot = quoteMatchesCurrency && Number.isFinite(quote.price) && quote.price > 0 ? quote.price : null;
    const sheetPrice = Number.isFinite(Number(h.sheetPrice)) && Number(h.sheetPrice) > 0 ? Number(h.sheetPrice) : null;
    const sheetCostThb = Number.isFinite(Number(h.sheetCostThb)) && Number(h.sheetCostThb) > 0 ? Number(h.sheetCostThb) : null;
    const sheetValueThb = Number.isFinite(Number(h.sheetValueThb)) && Number(h.sheetValueThb) > 0 ? Number(h.sheetValueThb) : null;

    // Prefer the sheet's own Current Price / Current Value THB so Web matches Google Sheets & LINE;
    // fall back to MarketScope snapshot price only when the sheet does not provide a price.
    const useSheetPrice = sheetPrice !== null;
    const marketPrice = useSheetPrice ? sheetPrice : liveFromSnapshot;
    const hasLivePrice = marketPrice !== null || (baseCurrency === 'THB' && sheetValueThb !== null);
    const priceSource = useSheetPrice || (baseCurrency === 'THB' && sheetValueThb !== null)
      ? 'sheet'
      : liveFromSnapshot !== null
        ? 'snapshot'
        : 'cost';

    const totalCost = currency === 'THB' && sheetCostThb !== null
      ? sheetCostThb
      : cost * quantity;
    const currentValue = currency === 'THB' && sheetValueThb !== null && (useSheetPrice || marketPrice === null)
      ? sheetValueThb
      : (marketPrice !== null ? marketPrice * quantity : totalCost);
    const costBase = baseCurrency === 'THB' && sheetCostThb !== null
      ? sheetCostThb
      : toBaseCurrency(totalCost, currency, baseCurrency, usdThbRate);
    const valueBase = baseCurrency === 'THB' && sheetValueThb !== null && (useSheetPrice || marketPrice === null)
      ? sheetValueThb
      : toBaseCurrency(currentValue, currency, baseCurrency, usdThbRate);
    const pnlBase = hasLivePrice ? valueBase - costBase : 0;
    const pnl = hasLivePrice ? currentValue - totalCost : 0;
    const pnlPct = hasLivePrice
      ? (baseCurrency === 'THB' && sheetCostThb !== null && sheetValueThb !== null && costBase > 0
        ? (pnlBase / costBase) * 100
        : (totalCost > 0 ? (pnl / totalCost) * 100 : null))
      : null;

    return {
      id: h.id || `${key}-${idx}`,
      symbol,
      name: h.name || quote?.name || symbol,
      market,
      currency,
      cost,
      quantity,
      totalCost,
      marketPrice,
      hasLivePrice,
      priceSource,
      currentValue,
      pnl,
      pnlPct,
      costBase,
      valueBase,
      pnlBase,
      targetPct: Number.isFinite(Number(h.targetPct)) && h.targetPct !== null && h.targetPct !== '' ? Number(h.targetPct) : null,
      color: PORTFOLIO_COLORS[idx % PORTFOLIO_COLORS.length],
    };
  }).filter(Boolean);

  const totalCostBase = items.reduce((sum, item) => sum + item.costBase, 0);
  const totalValueBase = items.reduce((sum, item) => sum + item.valueBase, 0);
  const totalPnlBase = items.reduce((sum, item) => sum + item.pnlBase, 0);
  const totalPnlPct = totalCostBase > 0 ? (totalPnlBase / totalCostBase) * 100 : 0;
  const weightDenominator = weightBy === 'cost' ? totalCostBase : totalValueBase;

  const enriched = items.map((item) => {
    const numerator = weightBy === 'cost' ? item.costBase : item.valueBase;
    const allocationPct = weightDenominator > 0 ? (numerator / weightDenominator) * 100 : 0;
    return { ...item, allocationPct };
  }).sort((a, b) => b.allocationPct - a.allocationPct);

  const groupBuckets = {
    Crypto: { ...GROUP_META.Crypto, count: 0, costBase: 0, valueBase: 0, pnlBase: 0, allocationPct: 0, liveCount: 0 },
    US: { ...GROUP_META.US, count: 0, costBase: 0, valueBase: 0, pnlBase: 0, allocationPct: 0, liveCount: 0 },
    Thai: { ...GROUP_META.Thai, count: 0, costBase: 0, valueBase: 0, pnlBase: 0, allocationPct: 0, liveCount: 0 },
    Other: { ...GROUP_META.Other, count: 0, costBase: 0, valueBase: 0, pnlBase: 0, allocationPct: 0, liveCount: 0 },
  };

  for (const item of enriched) {
    const bucket = groupBuckets[item.market] || groupBuckets.Other;
    bucket.count += 1;
    bucket.costBase += item.costBase;
    bucket.valueBase += item.valueBase;
    bucket.pnlBase += item.pnlBase;
    bucket.allocationPct += item.allocationPct;
    if (item.hasLivePrice) bucket.liveCount += 1;
  }

  const groups = ['Crypto', 'US', 'Thai', 'Other']
    .map((k) => {
      const g = groupBuckets[k];
      return {
        ...g,
        pnlPct: g.costBase > 0 && g.liveCount > 0 ? (g.pnlBase / g.costBase) * 100 : null,
      };
    })
    .filter((g) => g.key !== 'Other' || g.count > 0)
    .sort((a, b) => b.allocationPct - a.allocationPct);

  return {
    baseCurrency,
    usdThbRate,
    weightBy,
    items: enriched,
    groups,
    totalCostBase,
    totalValueBase,
    totalPnlBase,
    totalPnlPct,
    liveCount: enriched.filter((i) => i.hasLivePrice).length,
  };
}

function parseGoogleSheetUrl(inputUrl) {
  const raw = String(inputUrl || '').trim();
  if (!raw) throw new Error('ลิงก์ Google Sheets ไม่ถูกต้อง');
  // Support "Publish to web" URLs (/spreadsheets/d/e/2PACX-.../pub...)
  const pubMatch = raw.match(/\/spreadsheets\/d\/e\/([a-zA-Z0-9-_]+)/);
  if (pubMatch) {
    const gidMatch = raw.match(/[?#&]gid=(\d+)/);
    const gidPart = gidMatch ? `gid=${gidMatch[1]}&single=true&` : '';
    return `https://docs.google.com/spreadsheets/d/e/${pubMatch[1]}/pub?${gidPart}output=csv`;
  }
  const idMatch = raw.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (!idMatch) throw new Error('ลิงก์ Google Sheets ไม่ถูกต้อง');
  const gidMatch = raw.match(/[?#&]gid=(\d+)/);
  const gid = gidMatch ? gidMatch[1] : '0';
  return `https://docs.google.com/spreadsheets/d/${idMatch[1]}/gviz/tq?tqx=out:csv&gid=${gid}`;
}

function parseCsvRows(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length) {
    row.push(field.trim());
    if (row.some((c) => c !== '')) rows.push(row);
  }
  return rows;
}

function parseNum(val) {
  if (val === undefined || val === null || val === '') return NaN;
  let text = String(val).trim();
  if (!text) return NaN;
  const neg = text.startsWith('(') && text.endsWith(')');
  if (neg) text = text.slice(1, -1);
  const cleaned = text.replace(/(US\$|USDT|USD|THB|บาท|[,$\s฿%])/gi, '');
  if (!cleaned) return NaN;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return NaN;
  return neg && n !== 0 ? -Math.abs(n) : n;
}

function findHeaderIndex(headers, matchers) {
  for (const fn of matchers) {
    const idx = headers.findIndex(fn);
    if (idx !== -1) return idx;
  }
  return -1;
}

const SUMMARY_ROW_RE = /^(total|subtotal|grand\s*total|sum|รวม|ยอดรวม|สรุป)$/i;

function parsePortfolioCsv(csvText) {
  const trimmed = String(csvText || '').replace(/^\uFEFF/, '').trimStart();
  if (/^<!doctype\s+html|^<html/i.test(trimmed)) {
    throw new Error('Google Sheets ส่งหน้าเว็บ/หน้า Login กลับมา (กรุณาเปิดแชร์แบบ Anyone with the link)');
  }
  const rows = parseCsvRows(trimmed);
  if (rows.length < 2) throw new Error('ไม่พบข้อมูลใน Google Sheets');

  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(5, rows.length); i++) {
    const cand = rows[i].map((h) => h.trim().toLowerCase());
    const hasTicker = findHeaderIndex(cand, [(h) => h === 'ticker' || h === 'symbol', (h) => h.includes('ticker') || h.includes('symbol')]) !== -1;
    const hasQty = findHeaderIndex(cand, [(h) => h.includes('shares') || h.includes('units'), (h) => h.includes('qty') || h.includes('quantity')]) !== -1;
    if (hasTicker && hasQty) {
      headerRowIdx = i;
      break;
    }
  }

  const headers = rows[headerRowIdx].map((h) => h.trim().toLowerCase());
  const idx = {
    ticker: findHeaderIndex(headers, [(h) => h === 'ticker' || h === 'symbol', (h) => h.includes('ticker') || h.includes('symbol')]),
    assetClass: findHeaderIndex(headers, [(h) => h.includes('asset class'), (h) => h.includes('market') || h.includes('category')]),
    qty: findHeaderIndex(headers, [(h) => h.includes('shares') || h.includes('units'), (h) => h.includes('qty') || h.includes('quantity')]),
    cost: findHeaderIndex(headers, [
      (h) => h.includes('avg invest') || h.includes('avg cost') || h.includes('average cost') || h.includes('cost/unit'),
      (h) => h.includes('cost') && !h.includes('total') && !h.includes('costthb'),
    ]),
    price: findHeaderIndex(headers, [(h) => h.includes('current price'), (h) => h.includes('market price') || h.includes('last price'), (h) => h === 'price']),
    valueThb: findHeaderIndex(headers, [(h) => h.includes('current value thb'), (h) => h.includes('value thb')]),
    costThb: findHeaderIndex(headers, [(h) => h.includes('total invest costthb') || h.includes('costthb'), (h) => h.includes('total cost') && h.includes('thb')]),
    targetPct: findHeaderIndex(headers, [(h) => h.includes('target')]),
  };
  if (idx.ticker === -1 || idx.qty === -1 || idx.cost === -1) {
    throw new Error('ไม่พบคอลัมน์ Ticker, Shares/Units หรือ avg invest ในชีต');
  }

  const parsed = [];
  const inferredRates = [];

  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const cols = rows[r];
    const rawTicker = (cols[idx.ticker] || '').trim();
    if (!rawTicker || SUMMARY_ROW_RE.test(rawTicker)) continue;

    const quantity = parseNum(cols[idx.qty]);
    const cost = parseNum(cols[idx.cost]);
    if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(cost) || cost <= 0) continue;

    const assetClass = idx.assetClass >= 0 ? (cols[idx.assetClass] || '').trim() : '';
    const sheetPrice = idx.price >= 0 ? parseNum(cols[idx.price]) : NaN;
    const valueThb = idx.valueThb >= 0 ? parseNum(cols[idx.valueThb]) : NaN;
    const costThb = idx.costThb >= 0 ? parseNum(cols[idx.costThb]) : NaN;
    const rawTarget = idx.targetPct >= 0 ? parseNum(cols[idx.targetPct]) : NaN;
    const targetPct = Number.isFinite(rawTarget) && rawTarget >= 0 && rawTarget <= 100 ? rawTarget : null;

    let market = 'Other';
    let currency = 'THB';
    let symbol = rawTicker.toUpperCase();

    if (/crypto/i.test(assetClass)) {
      market = 'Crypto';
      if (symbol.endsWith('THB') && symbol.length > 3) {
        currency = 'THB';
      } else if (/\b(usd|usdt|us)\b/i.test(assetClass)) {
        currency = 'USD';
      } else if (Number.isFinite(valueThb) && valueThb > 0 && Number.isFinite(sheetPrice) && sheetPrice > 0) {
        const ratio = valueThb / (quantity * sheetPrice);
        currency = ratio > 15 ? 'USD' : 'THB';
      } else if (Number.isFinite(costThb) && costThb > 0) {
        const ratio = costThb / (quantity * cost);
        currency = ratio > 15 ? 'USD' : 'THB';
      }
    } else if (/\bus\b/i.test(assetClass) || /\s+US$/i.test(rawTicker)) {
      market = 'US';
      currency = 'USD';
      symbol = symbol.replace(/\s+US$/i, '').trim();
      // Detect US-classified rows whose avg invest / Current Price are actually entered in THB (e.g. MSTRB)
      if (Number.isFinite(costThb) && costThb > 0) {
        const ratio = costThb / (quantity * cost);
        if (ratio >= 0.5 && ratio <= 2.0) currency = 'THB';
      } else if (Number.isFinite(valueThb) && valueThb > 0 && Number.isFinite(sheetPrice) && sheetPrice > 0) {
        const ratio = valueThb / (quantity * sheetPrice);
        if (ratio >= 0.5 && ratio <= 2.0) currency = 'THB';
      }
    } else if (/\bth\b|thai|thfund/i.test(assetClass)) {
      market = /fund/i.test(assetClass) ? 'Other' : 'Thai';
      currency = 'THB';
    }

    if (currency === 'USD' && Number.isFinite(costThb) && costThb > 0) {
      const rate = costThb / (quantity * cost);
      if (rate > 20 && rate < 60) inferredRates.push(rate);
    }

    parsed.push({
      id: `gs-${r}-${symbol}`,
      symbol,
      name: assetClass ? `${rawTicker} · ${assetClass}` : rawTicker,
      market,
      currency,
      cost,
      quantity,
      sheetPrice: Number.isFinite(sheetPrice) && sheetPrice > 0 ? sheetPrice : null,
      sheetCostThb: Number.isFinite(costThb) && costThb > 0 ? costThb : null,
      sheetValueThb: Number.isFinite(valueThb) && valueThb > 0 ? valueThb : null,
      targetPct,
    });
  }

  const usdThbRate = inferredRates.length
    ? Number((inferredRates.reduce((a, b) => a + b, 0) / inferredRates.length).toFixed(2))
    : null;

  return { holdings: parsed, inferredUsdThbRate: usdThbRate };
}

const DCA_ZONE_MULTIPLIER = {
  'deep-value': 1.35,
  accumulate: 1.15,
  fair: 1.0,
  overheated: 0.6,
};

function calculateRebalancePlan(portfolioResult, options = {}) {
  const items = portfolioResult?.items || [];
  const groups = portfolioResult?.groups || [];
  const totalValueBase = Number(portfolioResult?.totalValueBase) || 0;
  const budget = Math.max(0, Number(options.budget) || 0);
  const mode = options.mode === 'pure' ? 'pure' : 'smart';
  const driftThreshold = Number.isFinite(options.driftThreshold) ? options.driftThreshold : 5;
  const baseCurrency = options.baseCurrency === 'USD' ? 'USD' : 'THB';
  const usdThbRate = Number.isFinite(options.usdThbRate) && options.usdThbRate > 0 ? options.usdThbRate : 34.5;
  const groupTargets = options.groupTargets || {};
  const assetTargets = options.assetTargets || {};
  const zoneMap = options.zoneMap || {};

  const groupPlans = groups.map((g) => {
    const rawTarget = Number(groupTargets[g.key]);
    const targetPct = Number.isFinite(rawTarget) && rawTarget >= 0 ? rawTarget : 0;
    const driftPct = g.allocationPct - targetPct;
    const status = Math.abs(driftPct) >= driftThreshold ? (driftPct > 0 ? 'over' : 'under') : 'ok';
    return { ...g, targetPct, driftPct, status };
  });

  const groupItemCounts = {};
  for (const item of items) {
    const k = groupPlans.some((g) => g.key === item.market) ? item.market : 'Other';
    groupItemCounts[k] = (groupItemCounts[k] || 0) + 1;
  }

  const projectedTotal = totalValueBase + budget;
  const rows = items.map((item) => {
    const key = `${item.market}:${item.symbol}`;
    const normSym = item.market === 'Crypto' && item.symbol.endsWith('THB') && item.symbol.length > 3
      ? item.symbol.slice(0, -3)
      : item.symbol;
    const zoneInfo = zoneMap[key] || zoneMap[`${item.market}:${normSym}`] || zoneMap[normSym] || null;
    const explicit = Number(assetTargets[key]);
    const sheetTarget = Number(item.targetPct);
    const gKey = groupPlans.some((g) => g.key === item.market) ? item.market : 'Other';
    const gTarget = Number(groupTargets[gKey]);
    let effectiveTargetPct = 0;
    let targetSource = 'group-equal';
    if (Number.isFinite(explicit) && explicit >= 0 && assetTargets[key] !== '' && assetTargets[key] !== undefined && assetTargets[key] !== null) {
      effectiveTargetPct = explicit;
      targetSource = 'custom';
    } else if (Number.isFinite(sheetTarget) && sheetTarget >= 0 && item.targetPct !== null && item.targetPct !== undefined) {
      effectiveTargetPct = sheetTarget;
      targetSource = 'sheet';
    } else if (Number.isFinite(gTarget) && gTarget > 0 && groupItemCounts[gKey] > 0) {
      effectiveTargetPct = gTarget / groupItemCounts[gKey];
      targetSource = 'group-equal';
    }

    const driftPct = item.allocationPct - effectiveTargetPct;
    const status = Math.abs(driftPct) >= driftThreshold ? (driftPct > 0 ? 'over' : 'under') : 'ok';
    const targetValueAfter = projectedTotal * (effectiveTargetPct / 100);
    const gapBase = Math.max(0, targetValueAfter - item.valueBase);
    const zone = zoneInfo?.accumulationZone || null;
    const multiplier = mode === 'smart' && zone ? (DCA_ZONE_MULTIPLIER[zone] || 1.0) : 1.0;

    return {
      ...item,
      key,
      effectiveTargetPct,
      targetSource,
      driftPct,
      status,
      gapBase,
      zone,
      zoneLabel: zoneInfo?.accumulationLabel || null,
      mayerMultiple: zoneInfo?.mayerMultiple ?? null,
      multiplier,
      weight: gapBase * multiplier,
    };
  });

  let weightSum = rows.reduce((s, r) => s + r.weight, 0);
  const fallbackByTarget = weightSum <= 0 && budget > 0;
  if (fallbackByTarget) {
    for (const r of rows) {
      r.weight = r.effectiveTargetPct * r.multiplier;
    }
    weightSum = rows.reduce((s, r) => s + r.weight, 0);
  }

  const recommendations = rows.map((r) => {
    const buyBase = budget > 0 && weightSum > 0 ? (budget * r.weight) / weightSum : 0;
    const buyNative = toBaseCurrency(buyBase, baseCurrency, r.currency, usdThbRate);
    const unitPrice = r.marketPrice || r.cost;
    const buyUnits = unitPrice > 0 && buyNative > 0 ? buyNative / unitPrice : 0;
    const newAllocPct = projectedTotal > 0 ? ((r.valueBase + buyBase) / projectedTotal) * 100 : 0;
    return {
      ...r,
      buyBase,
      buyNative,
      buyUnits,
      newAllocPct,
    };
  }).sort((a, b) => b.buyBase - a.buyBase || a.driftPct - b.driftPct);

  const alerts = [
    ...groupPlans.filter((g) => g.status !== 'ok').map((g) => ({
      scope: 'group',
      label: g.label,
      actualPct: g.allocationPct,
      targetPct: g.targetPct,
      driftPct: g.driftPct,
      status: g.status,
    })),
    ...recommendations.filter((r) => r.status !== 'ok' && r.effectiveTargetPct > 0).map((r) => ({
      scope: 'asset',
      label: r.symbol,
      actualPct: r.allocationPct,
      targetPct: r.effectiveTargetPct,
      driftPct: r.driftPct,
      status: r.status,
    })),
  ];

  return {
    budget,
    mode,
    groupTargetSum: groupPlans.reduce((s, g) => s + g.targetPct, 0),
    groupPlans,
    recommendations,
    alerts,
  };
}

function evaluateWebPortfolioAlerts(portfolioResult, assetSignalMap = {}) {
  const items = portfolioResult?.items || [];
  const alerts = [];
  const seen = new Set();

  for (const item of items) {
    const rawSym = String(item.symbol || '').trim().toUpperCase();
    const normSym = item.market === 'Crypto' && rawSym.endsWith('THB') && rawSym.length > 3
      ? rawSym.slice(0, -3)
      : rawSym;
    const wlHref = `watchlist.html?asset=${encodeURIComponent(`${item.market}:${normSym}`)}`;
    const sig = assetSignalMap[`${item.market}:${normSym}`]
      || assetSignalMap[`${item.market}:${rawSym}`]
      || assetSignalMap[normSym]
      || assetSignalMap[rawSym]
      || null;

    if (sig) {
      const price = Number(sig.price);
      const stop = Number(sig.suggestedStop);
      if (Number.isFinite(price) && price > 0 && Number.isFinite(stop) && stop > 0 && price < stop) {
        const key = `stop:${rawSym}`;
        if (!seen.has(key)) {
          seen.add(key);
          alerts.push({
            priority: 1,
            tone: 'stop',
            symbol: rawSym,
            wlHref,
            title: `🚨 ${rawSym} หลุดแนว ATR Stop`,
            detail: `ราคาตลาด ${price.toFixed(2)} < Stop ${stop.toFixed(2)} · ควรทบทวนความเสี่ยง`,
          });
        }
      }

      const score = Number(sig.score) || 0;
      if (sig.earlyCycle || score >= 65) {
        const key = `brk:${rawSym}`;
        if (!seen.has(key)) {
          seen.add(key);
          alerts.push({
            priority: 3,
            tone: 'breakout',
            symbol: rawSym,
            wlHref,
            title: `⚡ ${rawSym} สัญญาณ Breakout / ต้นรอบ`,
            detail: `Momentum Score ${Math.round(score)}${sig.earlyCycle ? ' · Early Cycle' : ''}`,
          });
        }
      }

      const dcaScore = Number(sig.accumulationScore) || 0;
      if (sig.accumulationZone === 'deep-value' && dcaScore >= 75) {
        const key = `dca:${rawSym}`;
        if (!seen.has(key)) {
          seen.add(key);
          const mm = Number.isFinite(Number(sig.mayerMultiple)) ? ` · Mayer ${Number(sig.mayerMultiple).toFixed(2)}×` : '';
          alerts.push({
            priority: 4,
            tone: 'dca',
            symbol: rawSym,
            wlHref,
            title: `🌱 ${rawSym} เข้าโซน DCA เข้มข้น`,
            detail: `DCA Score ${Math.round(dcaScore)}${mm} · เหมาะทยอยสะสม`,
          });
        }
      }
    }

    if (Number(item.allocationPct) >= 25) {
      const key = `conc:${rawSym}`;
      if (!seen.has(key)) {
        seen.add(key);
        alerts.push({
          priority: 2,
          tone: 'conc',
          symbol: rawSym,
          wlHref,
          title: `⚖️ ${rawSym} กระจุกตัวสูง (${item.allocationPct.toFixed(1)}%)`,
          detail: 'น้ำหนักเกิน 25% ของพอร์ต · พิจารณา Rebalance ลดความเสี่ยง',
        });
      }
    }
  }

  return alerts.sort((a, b) => a.priority - b.priority || a.symbol.localeCompare(b.symbol));
}

function buildSimulatedEquityCurve(portfolioResult, assetSignalMap = {}, maxDays = 60) {
  const items = portfolioResult?.items || [];
  if (!items.length || !(portfolioResult?.totalValueBase > 0)) return [];

  const dateSet = new Set();
  const itemSeries = items.map((item) => {
    const rawSym = String(item.symbol || '').trim().toUpperCase();
    const normSym = item.market === 'Crypto' && rawSym.endsWith('THB') && rawSym.length > 3
      ? rawSym.slice(0, -3)
      : rawSym;
    const sig = assetSignalMap[`${item.market}:${normSym}`]
      || assetSignalMap[`${item.market}:${rawSym}`]
      || assetSignalMap[normSym]
      || assetSignalMap[rawSym]
      || null;
    const hist = Array.isArray(sig?.returnHistory)
      ? sig.returnHistory.filter((p) => p?.date && Number.isFinite(Number(p.close)) && Number(p.close) > 0)
      : [];
    const byDate = new Map();
    for (const pt of hist) {
      byDate.set(pt.date, Number(pt.close));
      dateSet.add(pt.date);
    }
    const lastClose = hist.length ? Number(hist[hist.length - 1].close) : null;
    return { item, byDate, lastClose };
  });

  const sortedDates = [...dateSet].sort().slice(-maxDays);
  if (sortedDates.length < 2) return [];

  // Carry forward last known close for each asset across union of trading dates (US/TH/Crypto)
  const lastSeen = new Array(itemSeries.length).fill(null);
  const points = sortedDates.map((date) => {
    let totalVal = 0;
    for (let i = 0; i < itemSeries.length; i++) {
      const { item, byDate, lastClose } = itemSeries[i];
      if (byDate.has(date)) lastSeen[i] = byDate.get(date);
      const refClose = lastSeen[i];
      if (refClose && lastClose && lastClose > 0) {
        totalVal += item.valueBase * (refClose / lastClose);
      } else {
        totalVal += item.valueBase;
      }
    }
    return {
      date,
      value: Number(totalVal.toFixed(2)),
      cost: Number((portfolioResult.totalCostBase || 0).toFixed(2)),
    };
  });

  // Pin final point to exact live portfolio value
  if (points.length) {
    points[points.length - 1].value = Number(portfolioResult.totalValueBase.toFixed(2));
  }
  return points;
}

function recordDailyPortfolioHistory(existingHistory, dateStr, portfolioResult) {
  const list = Array.isArray(existingHistory)
    ? existingHistory.filter((r) => r && r.date && Number.isFinite(Number(r.value)) && Number(r.value) > 0)
    : [];
  if (!dateStr || !(portfolioResult?.totalValueBase > 0)) return list;
  const filtered = list.filter((r) => r.date !== dateStr);
  filtered.push({
    date: dateStr,
    value: Number(portfolioResult.totalValueBase.toFixed(2)),
    cost: Number((portfolioResult.totalCostBase || 0).toFixed(2)),
  });
  filtered.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return filtered.slice(-365);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    calculatePortfolio,
    calculateRebalancePlan,
    validateHoldingInput,
    toBaseCurrency,
    parseGoogleSheetUrl,
    parseCsvRows,
    parsePortfolioCsv,
    evaluateWebPortfolioAlerts,
    buildSimulatedEquityCurve,
    recordDailyPortfolioHistory,
  };
}

if (typeof document !== 'undefined') {
  const STORAGE_KEY = 'ms-portfolio-holdings';
  const SETTINGS_KEY = 'ms-portfolio-settings';
  const SHEET_URL_KEY = 'ms-portfolio-gsheet-url';
  const SHEET_AUTO_KEY = 'ms-portfolio-gsheet-auto';
  const HISTORY_KEY = 'ms-portfolio-history';
  const loadJson = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
  const saveJson = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

  let holdings = loadJson(STORAGE_KEY, []);
  let settings = loadJson(SETTINGS_KEY, { baseCurrency: 'THB', usdThbRate: 34.5, weightBy: 'value', privacyMode: false });
  let sheetConfig = loadJson(SHEET_AUTO_KEY, { enabled: true, intervalMs: 300000 });
  let portfolioHistory = loadJson(HISTORY_KEY, []);
  let priceMap = {};
  let assetSignalMap = {};
  let liveFxLoaded = false;
  let activeGroupFilter = 'ALL';
  let equityMode = 'sim';

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtMoney = (n, currency = 'THB') => {
    if (!Number.isFinite(n)) return '—';
    if (settings.privacyMode) return currency === 'THB' ? '฿••••••' : '$••••••';
    const cur = currency === 'USDT' ? 'USD' : currency;
    try {
      const formatted = new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: cur,
        minimumFractionDigits: Math.abs(n) > 0 && Math.abs(n) < 1 ? 4 : 2,
        maximumFractionDigits: Math.abs(n) > 0 && Math.abs(n) < 1 ? 6 : 2,
      }).format(n);
      return currency === 'USDT' ? `${formatted.replace('$', '')} USDT` : formatted;
    } catch {
      return `${n.toLocaleString('en-US', { maximumFractionDigits: 4 })} ${currency}`;
    }
  };
  const fmtQty = (n) => (settings.privacyMode ? '••••' : new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 }).format(n));

  function renderPortfolio() {
    const result = calculatePortfolio(holdings, { ...settings, priceMap });
    const base = result.baseCurrency;

    document.querySelector('#sum-cost').textContent = fmtMoney(result.totalCostBase, base);
    document.querySelector('#sum-value').textContent = fmtMoney(result.totalValueBase, base);
    const pnlEl = document.querySelector('#sum-pnl');
    const pnlPctEl = document.querySelector('#sum-pnl-pct');
    if (result.liveCount > 0) {
      const sign = result.totalPnlBase >= 0 ? '+' : '';
      pnlEl.textContent = `${sign}${fmtMoney(result.totalPnlBase, base)}`;
      pnlEl.className = result.totalPnlBase >= 0 ? 'pnl-up' : 'pnl-down';
      pnlPctEl.textContent = `${sign}${result.totalPnlPct.toFixed(2)}% เทียบต้นทุนรวม`;
      pnlPctEl.className = `sub-metric ${result.totalPnlBase >= 0 ? 'pnl-up' : 'pnl-down'}`;
    } else {
      pnlEl.textContent = '—';
      pnlEl.className = '';
      pnlPctEl.textContent = result.items.length ? 'ใช้ต้นทุนคำนวณสัดส่วน' : 'ยังไม่มีรายการ';
      pnlPctEl.className = 'sub-metric';
    }
    document.querySelector('#sum-count').textContent = `${result.items.length} รายการ`;
    document.querySelector('#sum-live').textContent = result.items.length
      ? `มีราคาตลาดล่าสุด ${result.liveCount}/${result.items.length} รายการ`
      : 'ซิงก์ข้อมูลจาก Google Sheets เพื่อเริ่มต้น';

    const groupBar = document.querySelector('#group-allocation-bar');
    const groupGrid = document.querySelector('#group-allocation-grid');
    if (groupBar && groupGrid) {
      if (result.items.length) {
        groupBar.innerHTML = result.groups
          .filter((g) => g.allocationPct > 0)
          .map((g) => `<div class="allocation-segment" style="width:${g.allocationPct.toFixed(2)}%;background:${g.color}" title="${esc(g.label)}: ${g.allocationPct.toFixed(2)}%"></div>`)
          .join('');
        groupGrid.innerHTML = result.groups.map((g) => {
          const isActive = activeGroupFilter === g.key;
          const pnlHtml = g.pnlPct !== null
            ? `<span class="group-pnl ${g.pnlBase >= 0 ? 'pnl-up' : 'pnl-down'}">${g.pnlPct >= 0 ? '+' : ''}${g.pnlPct.toFixed(2)}%</span>`
            : '<span class="group-pnl signal-empty">—</span>';
          return `<button type="button" class="group-card${isActive ? ' active' : ''}" data-group="${esc(g.key)}" aria-pressed="${isActive}">
            <div class="group-card-top">
              <span class="group-name"><i class="legend-dot" style="background:${g.color}"></i>${esc(g.label)}</span>
              <span class="group-count">${g.count} รายการ</span>
            </div>
            <div class="group-pct">${g.allocationPct.toFixed(2)}%</div>
            <div class="pct-bar-track"><div class="pct-bar-fill" style="width:${Math.min(100, g.allocationPct).toFixed(2)}%;background:${g.color}"></div></div>
            <div class="group-card-bottom">
              <span class="group-val">${fmtMoney(g.valueBase, base)}</span>
              ${pnlHtml}
            </div>
          </button>`;
        }).join('');
        groupGrid.querySelectorAll('.group-card').forEach((btn) => {
          btn.addEventListener('click', () => {
            const key = btn.getAttribute('data-group');
            activeGroupFilter = activeGroupFilter === key ? 'ALL' : key;
            renderPortfolio();
          });
        });
      } else {
        groupBar.innerHTML = '';
        groupGrid.innerHTML = '<small class="sub-metric">ซิงก์ข้อมูลจาก Google Sheets เพื่อแสดงสัดส่วน % แยกกลุ่ม Crypto, US Stock, TH Stock</small>';
      }
    }

    const filterPills = document.querySelector('#group-filter-pills');
    if (filterPills) {
      if (result.items.length) {
        const pills = [
          { key: 'ALL', label: `ทั้งหมด (${result.items.length})` },
          ...result.groups.map((g) => ({ key: g.key, label: `${g.label} ${g.allocationPct.toFixed(1)}%` })),
        ];
        filterPills.innerHTML = pills.map((p) =>
          `<button type="button" class="group-pill${activeGroupFilter === p.key ? ' active' : ''}" data-group="${esc(p.key)}">${esc(p.label)}</button>`
        ).join('');
        filterPills.querySelectorAll('.group-pill').forEach((btn) => {
          btn.addEventListener('click', () => {
            activeGroupFilter = btn.getAttribute('data-group');
            renderPortfolio();
          });
        });
      } else {
        filterPills.innerHTML = '';
      }
    }

    const bar = document.querySelector('#allocation-bar');
    const legend = document.querySelector('#allocation-legend');
    if (result.items.length) {
      bar.innerHTML = result.items.map((item) =>
        `<div class="allocation-segment" style="width:${item.allocationPct.toFixed(2)}%;background:${item.color}" title="${esc(item.symbol)}: ${item.allocationPct.toFixed(2)}%"></div>`
      ).join('');
      legend.innerHTML = result.items.map((item) =>
        `<span class="legend-item"><i class="legend-dot" style="background:${item.color}"></i><b>${esc(item.symbol)}</b> ${item.allocationPct.toFixed(2)}%</span>`
      ).join('');
    } else {
      bar.innerHTML = '';
      legend.innerHTML = '<small class="sub-metric">ซิงก์สินทรัพย์จาก Google Sheets เพื่อแสดงกราฟสัดส่วน %</small>';
    }

    const tbody = document.querySelector('#portfolio-rows');
    if (!result.items.length) {
      tbody.innerHTML = '<tr><td colspan="9" class="loading-row">ยังไม่มีรายการในพอร์ต · วางลิงก์ Google Sheets ด้านบนแล้วกดซิงก์ได้เลย</td></tr>';
      return;
    }

    const visibleItems = activeGroupFilter === 'ALL'
      ? result.items
      : result.items.filter((item) => (GROUP_META[item.market] ? item.market : 'Other') === activeGroupFilter);

    if (!visibleItems.length) {
      tbody.innerHTML = '<tr><td colspan="9" class="loading-row">ไม่มีรายการในกลุ่มสินทรัพย์นี้</td></tr>';
      return;
    }

    tbody.innerHTML = visibleItems.map((item) => {
      const marketLabel = item.market === 'Thai' ? 'TH Stock' : item.market === 'US' ? 'US Stock' : item.market === 'Crypto' ? 'Crypto' : 'Other';
      const pnlText = item.hasLivePrice
        ? `<span class="${item.pnl >= 0 ? 'pnl-up' : 'pnl-down'}">${item.pnl >= 0 ? '+' : ''}${fmtMoney(item.pnl, item.currency)}<br><small>${item.pnlPct >= 0 ? '+' : ''}${item.pnlPct.toFixed(2)}%</small></span>`
        : '<span class="signal-empty">—</span>';
      const sourceLabel = item.priceSource === 'sheet' ? 'ราคาชีต' : item.priceSource === 'snapshot' ? 'ราคาตลาด' : 'ใช้ต้นทุน';
      const liveText = item.hasLivePrice
        ? `${item.marketPrice !== null ? fmtMoney(item.marketPrice, item.currency) : fmtMoney(item.valueBase, base)}<br><small class="signal-empty">${sourceLabel}</small>`
        : '<span class="signal-empty">ใช้ต้นทุน</span>';
      const wlSym = item.market === 'Crypto' && item.symbol.endsWith('THB') && item.symbol.length > 3
        ? item.symbol.slice(0, -3)
        : item.symbol;
      const wlHref = `watchlist.html?asset=${encodeURIComponent(`${item.market}:${wlSym}`)}`;
      return `<tr>
        <td><a class="asset-name port-sym-link" href="${wlHref}" title="เปิดกราฟและสัญญาณเชิงลึกใน Watchlist">${esc(item.symbol)} ↗</a><small class="signal-empty">${esc(item.name !== item.symbol ? item.name : '')}</small></td>
        <td><span class="market-badge ${esc(item.market.toLowerCase())}">${marketLabel}</span></td>
        <td class="align-right">${fmtQty(item.quantity)}</td>
        <td class="align-right">${fmtMoney(item.cost, item.currency)}</td>
        <td class="align-right">${fmtMoney(item.totalCost, item.currency)}</td>
        <td class="align-right">${liveText}</td>
        <td class="align-right">${fmtMoney(item.currentValue, item.currency)}</td>
        <td class="align-right">${pnlText}</td>
        <td class="align-right pct-cell"><b>${item.allocationPct.toFixed(2)}%</b><div class="pct-bar-track"><div class="pct-bar-fill" style="width:${Math.min(100, item.allocationPct).toFixed(2)}%;background:${item.color}"></div></div></td>
      </tr>`;
    }).join('');

    renderDcaPlanner(result);
    renderPortfolioIntelligence(result);
  }

  function renderPortfolioIntelligence(result) {
    const alertsHost = document.querySelector('#port-alerts-list');
    const alertsCount = document.querySelector('#port-alerts-count');
    const chartHost = document.querySelector('#port-equity-chart');

    if (result.items.length && result.totalValueBase > 0 && settings.baseCurrency === 'THB') {
      const todayBkk = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
      portfolioHistory = recordDailyPortfolioHistory(portfolioHistory, todayBkk, result);
      saveJson(HISTORY_KEY, portfolioHistory);
    }

    if (alertsHost) {
      if (!result.items.length) {
        alertsHost.innerHTML = '<p class="signal-empty">ซิงก์พอร์ตจาก Google Sheets เพื่อวิเคราะห์สัญญาณเฉพาะพอร์ตของคุณ</p>';
        if (alertsCount) alertsCount.textContent = '0 สัญญาณ';
      } else {
        const alerts = evaluateWebPortfolioAlerts(result, assetSignalMap);
        if (alertsCount) alertsCount.textContent = `${alerts.length} สัญญาณสำคัญ`;
        if (!alerts.length) {
          alertsHost.innerHTML = '<p class="signal-empty">✅ สินทรัพย์ในพอร์ตอยู่ในภาวะปกติ ยังไม่มีสัญญาณเตือนเร่งด่วน</p>';
        } else {
          alertsHost.innerHTML = alerts.slice(0, 8).map((a) => `
            <a class="port-alert-item ${esc(a.tone)}" href="${a.wlHref}">
              <div><b>${esc(a.title)}</b><small>${esc(a.detail)}</small></div>
              <span class="port-alert-arrow">↗</span>
            </a>`).join('');
        }
      }
    }

    if (chartHost && window.MarketCharts && typeof window.MarketCharts.mountEquityCurveChart === 'function') {
      if (settings.privacyMode) {
        chartHost.innerHTML = '<div class="mc-empty">ปิดโหมดซ่อนยอดเงินเพื่อดูกราฟ Equity Curve</div>';
        return;
      }
      if (!result.items.length) {
        chartHost.innerHTML = '<div class="mc-empty">ซิงก์พอร์ตจาก Google Sheets เพื่อแสดงกราฟการเติบโตพอร์ต</div>';
        return;
      }
      const isDaily = equityMode === 'daily';
      const points = isDaily
        ? portfolioHistory.map((p) => ({
            date: p.date,
            value: settings.baseCurrency === 'USD' ? p.value / (settings.usdThbRate || 34.5) : p.value,
            cost: settings.baseCurrency === 'USD' ? p.cost / (settings.usdThbRate || 34.5) : p.cost,
          }))
        : buildSimulatedEquityCurve(result, assetSignalMap, 60);
      const caption = isDaily
        ? `บันทึกมูลค่าพอร์ตจริงรายวัน (${points.length} วัน)`
        : `จำลองย้อนหลัง ${points.length} วันจากราคาตลาดจริงตามสัดส่วนพอร์ตปัจจุบัน`;
      window.MarketCharts.mountEquityCurveChart(chartHost, {
        points,
        currency: settings.baseCurrency,
        height: 230,
        caption,
      });
    }
  }

  document.querySelectorAll('[data-eq-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      equityMode = btn.dataset.eqMode === 'daily' ? 'daily' : 'sim';
      document.querySelectorAll('[data-eq-mode]').forEach((b) => b.classList.toggle('active', b === btn));
      renderPortfolio();
    });
  });

  const DCA_CONFIG_KEY = 'ms-portfolio-dca-config';
  let dcaConfig = loadJson(DCA_CONFIG_KEY, {
    budget: 10000,
    mode: 'smart',
    groupTargets: { Crypto: 30, US: 40, Thai: 20, Other: 10 },
    assetTargets: {},
  });
  let zoneMap = {};

  function renderDcaPlanner(result) {
    const tbody = document.querySelector('#dca-plan-rows');
    const alertsBox = document.querySelector('#dca-drift-alerts');
    const sumPill = document.querySelector('#dca-group-sum');
    const curPill = document.querySelector('#dca-budget-currency');
    if (!tbody) return;

    const plan = calculateRebalancePlan(result, {
      budget: dcaConfig.budget,
      mode: dcaConfig.mode,
      groupTargets: dcaConfig.groupTargets,
      assetTargets: dcaConfig.assetTargets,
      zoneMap,
      baseCurrency: settings.baseCurrency,
      usdThbRate: settings.usdThbRate,
      driftThreshold: 5,
    });

    if (curPill) curPill.textContent = settings.baseCurrency;
    if (sumPill) {
      const totalG = Object.values(dcaConfig.groupTargets || {}).reduce((s, v) => s + (Number(v) || 0), 0);
      sumPill.textContent = `รวม ${totalG.toFixed(0)}%`;
      sumPill.classList.toggle('warn', Math.abs(totalG - 100) > 0.5);
    }

    const driftBadge = document.querySelector('#dca-drift-badge');
    if (driftBadge) {
      driftBadge.hidden = plan.alerts.length === 0;
      driftBadge.textContent = plan.alerts.length ? String(plan.alerts.length) : '';
    }

    if (alertsBox) {
      if (plan.alerts.length) {
        alertsBox.hidden = false;
        alertsBox.innerHTML = `<strong>⚠ Drift Alert (±5%):</strong> ` + plan.alerts.slice(0, 6).map((a) => {
          const sign = a.driftPct > 0 ? '+' : '';
          const tag = a.scope === 'group' ? 'กลุ่ม' : 'สินทรัพย์';
          return `<span class="drift-alert-chip ${a.status}">${tag} ${esc(a.label)} ${a.actualPct.toFixed(1)}% vs เป้า ${a.targetPct.toFixed(1)}% (${sign}${a.driftPct.toFixed(1)}%)</span>`;
        }).join('');
      } else {
        alertsBox.hidden = true;
        alertsBox.innerHTML = '';
      }
    }

    if (!plan.recommendations.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="loading-row">ซิงก์พอร์ตจาก Google Sheets เพื่อคำนวณแผน Smart DCA</td></tr>';
      return;
    }

    tbody.innerHTML = plan.recommendations.map((r) => {
      const zoneHtml = r.zone
        ? `<span class="zone-badge ${esc(r.zone)}">${esc(r.zoneLabel || r.zone)}</span>${r.mode !== 'pure' && r.multiplier !== 1 ? `<small class="signal-empty">×${r.multiplier.toFixed(2)}</small>` : ''}`
        : '<span class="signal-empty">ไม่มีข้อมูลโซน</span>';
      const driftSign = r.driftPct >= 0 ? '+' : '';
      const driftClass = r.status === 'over' ? 'change-down' : r.status === 'under' ? 'change-up' : 'signal-empty';
      const buyCell = r.buyBase > 0
        ? `<span class="dca-buy-amt">${fmtMoney(r.buyBase, settings.baseCurrency)}</span>${r.currency !== settings.baseCurrency ? `<small class="signal-empty">${fmtMoney(r.buyNative, r.currency)}</small>` : ''}${r.buyUnits > 0 ? `<small class="signal-empty">≈ ${fmtQty(r.buyUnits)} หน่วย</small>` : ''}`
        : '<span class="signal-empty">— (เกินเป้าแล้ว)</span>';
      const targetVal = dcaConfig.assetTargets?.[r.key] ?? (r.targetSource === 'sheet' ? r.effectiveTargetPct : '');
      const unitPrice = r.marketPrice || r.cost;
      const cpParams = new URLSearchParams({
        symbol: r.symbol,
        currency: r.currency,
        oldPrice: String(r.cost),
        oldQty: String(r.quantity),
        ...(unitPrice > 0 ? { newPrice: String(unitPrice) } : {}),
        ...(r.buyUnits > 0 ? { newQty: String(Number(r.buyUnits.toFixed(6))) } : {}),
      });
      const simBtn = r.buyUnits > 0
        ? `<a class="costpilot-sim-btn" href="average-cost.html?${cpParams.toString()}">จำลอง CostPilot →</a>`
        : '<span class="signal-empty">—</span>';

      return `<tr>
        <td><span class="asset-name">${esc(r.symbol)}</span><small class="signal-empty">${esc(GROUP_META[r.market]?.label || r.market)}</small></td>
        <td>${zoneHtml}</td>
        <td class="align-right">${r.allocationPct.toFixed(1)}%</td>
        <td class="align-right"><input type="number" class="dca-target-input" data-asset-target="${esc(r.key)}" min="0" max="100" step="0.5" value="${targetVal === '' ? '' : Number(targetVal).toFixed(1)}" placeholder="${r.effectiveTargetPct.toFixed(1)}"></td>
        <td class="align-right"><span class="${driftClass}">${driftSign}${r.driftPct.toFixed(1)}%</span></td>
        <td class="align-right">${buyCell}</td>
        <td class="align-right">${simBtn}</td>
      </tr>`;
    }).join('');
  }

  const dcaBudgetInput = document.querySelector('#dca-budget');
  const dcaModeSelect = document.querySelector('#dca-mode');
  if (dcaBudgetInput) dcaBudgetInput.value = dcaConfig.budget ?? 10000;
  if (dcaModeSelect) dcaModeSelect.value = dcaConfig.mode || 'smart';
  for (const gKey of ['Crypto', 'US', 'Thai', 'Other']) {
    const inp = document.querySelector(`#target-group-${gKey}`);
    if (inp) {
      inp.value = dcaConfig.groupTargets?.[gKey] ?? 0;
      inp.addEventListener('input', () => {
        dcaConfig.groupTargets = { ...(dcaConfig.groupTargets || {}), [gKey]: Math.max(0, Number(inp.value) || 0) };
        saveJson(DCA_CONFIG_KEY, dcaConfig);
        renderPortfolio();
      });
    }
  }
  dcaBudgetInput?.addEventListener('input', () => {
    dcaConfig.budget = Math.max(0, Number(dcaBudgetInput.value) || 0);
    saveJson(DCA_CONFIG_KEY, dcaConfig);
    renderPortfolio();
  });
  dcaModeSelect?.addEventListener('change', () => {
    dcaConfig.mode = dcaModeSelect.value === 'pure' ? 'pure' : 'smart';
    saveJson(DCA_CONFIG_KEY, dcaConfig);
    renderPortfolio();
  });
  document.querySelector('#dca-plan-rows')?.addEventListener('change', (e) => {
    const inp = e.target.closest('[data-asset-target]');
    if (!inp) return;
    const key = inp.dataset.assetTarget;
    const raw = inp.value.trim();
    const next = { ...(dcaConfig.assetTargets || {}) };
    if (raw === '') delete next[key];
    else next[key] = Math.max(0, Math.min(100, Number(raw) || 0));
    dcaConfig.assetTargets = next;
    saveJson(DCA_CONFIG_KEY, dcaConfig);
    renderPortfolio();
  });

  async function loadMarketPrices() {
    const status = document.querySelector('#price-sync-status');
    let liveFxNote = '';
    try {
      const [stocksRes, cryptoRes, indicesRes] = await Promise.allSettled([
        fetch(`data/stocks.json?updated=${Date.now()}`, { cache: 'no-store' }),
        fetch(`data/crypto.json?updated=${Date.now()}`, { cache: 'no-store' }),
        fetch(`data/indices.json?updated=${Date.now()}`, { cache: 'no-store' }),
      ]);
      const nextMap = {};
      const nextZones = {};
      const nextSignals = {};
      for (const res of [stocksRes, cryptoRes]) {
        if (res.status === 'fulfilled' && res.value.ok) {
          const snap = await res.value.json();
          for (const a of (snap.assets || [])) {
            const key = `${a.market}:${a.symbol}`;
            const cur = a.currency || (a.market === 'Thai' ? 'THB' : 'USD');
            if (Number.isFinite(a.price) && a.price > 0) {
              nextMap[key] = { price: a.price, name: a.name, currency: cur };
              if (!nextMap[a.symbol]) nextMap[a.symbol] = nextMap[key];
            }
            nextSignals[key] = a;
            if (!nextSignals[a.symbol]) nextSignals[a.symbol] = a;
            if (a.accumulationZone) {
              const z = {
                accumulationZone: a.accumulationZone,
                accumulationLabel: a.accumulationLabel,
                accumulationScore: a.accumulationScore,
                mayerMultiple: a.mayerMultiple,
              };
              nextZones[key] = z;
              if (!nextZones[a.symbol]) nextZones[a.symbol] = z;
            }
          }
        }
      }
      if (indicesRes.status === 'fulfilled' && indicesRes.value.ok) {
        const idxSnap = await indicesRes.value.json();
        const fxRate = Number(idxSnap?.fx?.USDTHB?.rate);
        if (Number.isFinite(fxRate) && fxRate > 15 && fxRate < 80) {
          settings.usdThbRate = Number(fxRate.toFixed(2));
          liveFxLoaded = true;
          if (rateInput) rateInput.value = settings.usdThbRate;
          saveJson(SETTINGS_KEY, settings);
          liveFxNote = ` · USD/THB ${settings.usdThbRate.toFixed(2)}`;
        }
      }
      priceMap = nextMap;
      zoneMap = nextZones;
      assetSignalMap = nextSignals;
      if (status) status.textContent = `ซิงก์ราคาตลาดแล้ว (${Object.keys(nextMap).length} รายการ${liveFxNote})`;
    } catch {
      if (status) status.textContent = 'โหมดออฟไลน์ · ใช้ต้นทุนคำนวณสัดส่วน';
    }
    renderPortfolio();
  }

  const baseSelect = document.querySelector('#base-currency');
  const rateInput = document.querySelector('#usd-thb-rate');
  const weightSelect = document.querySelector('#weight-by');
  const privacyToggleBtn = document.querySelector('#toggle-privacy');
  baseSelect.value = settings.baseCurrency;
  rateInput.value = settings.usdThbRate;
  weightSelect.value = settings.weightBy;

  function updatePrivacyButton() {
    if (!privacyToggleBtn) return;
    privacyToggleBtn.textContent = settings.privacyMode ? '👁 แสดงยอดเงิน' : '🙈 ซ่อนยอดเงิน';
    privacyToggleBtn.setAttribute('aria-pressed', String(Boolean(settings.privacyMode)));
  }
  updatePrivacyButton();

  privacyToggleBtn?.addEventListener('click', () => {
    settings.privacyMode = !settings.privacyMode;
    saveJson(SETTINGS_KEY, settings);
    updatePrivacyButton();
    renderPortfolio();
  });

  for (const el of [baseSelect, rateInput, weightSelect]) {
    el.addEventListener('change', () => {
      settings = {
        ...settings,
        baseCurrency: baseSelect.value,
        usdThbRate: Number(rateInput.value) > 0 ? Number(rateInput.value) : 34.5,
        weightBy: weightSelect.value,
      };
      saveJson(SETTINGS_KEY, settings);
      renderPortfolio();
    });
  }

  document.querySelector('#clear-portfolio').addEventListener('click', () => {
    holdings = [];
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(SHEET_URL_KEY);
      localStorage.removeItem(SHEET_AUTO_KEY);
    } catch {}
    if (sheetUrlInput) sheetUrlInput.value = '';
    scheduleSheetRefresh();
    setSyncStatus('ล้างข้อมูลพอร์ตและลิงก์ส่วนตัวในเบราว์เซอร์แล้ว', '');
    renderPortfolio();
  });

  document.querySelector('#export-portfolio').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(holdings, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'marketscope-portfolio.json';
    a.click();
    URL.revokeObjectURL(url);
  });

  const sheetUrlInput = document.querySelector('#gsheet-url');
  const sheetStatus = document.querySelector('#gsheet-status');
  const quickSyncStatus = document.querySelector('#quick-sync-status');
  const syncSheetBtn = document.querySelector('#sync-gsheet');
  const settingsPanel = document.querySelector('#portfolio-settings-panel');
  const toggleSettingsBtn = document.querySelector('#toggle-settings');
  const quickSyncBtn = document.querySelector('#quick-sync-gsheet');
  const sheetAutoCheck = document.querySelector('#gsheet-auto');
  const sheetIntervalSelect = document.querySelector('#gsheet-interval');

  function setSettingsOpen(open) {
    if (!settingsPanel) return;
    settingsPanel.hidden = !open;
    toggleSettingsBtn?.setAttribute('aria-expanded', String(Boolean(open)));
    toggleSettingsBtn?.classList.toggle('active', Boolean(open));
  }

  function setSyncStatus(message, kind = '') {
    if (sheetStatus) sheetStatus.textContent = message;
    if (quickSyncStatus) {
      quickSyncStatus.textContent = message;
      quickSyncStatus.className = `quick-sync-status${kind ? ` ${kind}` : ''}`;
    }
  }

  if (sheetUrlInput) {
    const savedUrl = loadJson(SHEET_URL_KEY, '');
    sheetUrlInput.value = savedUrl || '';
  }
  if (sheetAutoCheck) sheetAutoCheck.checked = Boolean(sheetConfig.enabled);
  if (sheetIntervalSelect) sheetIntervalSelect.value = String(sheetConfig.intervalMs || 300000);

  let sheetSyncInFlight = null;
  let lastSheetSyncAt = 0;
  let sheetTimer = null;

  async function syncFromGoogleSheet() {
    if (!sheetUrlInput || !syncSheetBtn) return;
    if (sheetSyncInFlight) return sheetSyncInFlight;
    const rawUrl = sheetUrlInput.value.trim();
    if (!rawUrl) {
      setSyncStatus('กรุณาวางลิงก์ Google Sheets ของคุณ (เก็บเฉพาะในเบราว์เซอร์นี้)', 'error');
      return;
    }
    syncSheetBtn.disabled = true;
    if (quickSyncBtn) {
      quickSyncBtn.disabled = true;
      quickSyncBtn.textContent = '⏳ กำลังซิงก์...';
    }
    setSyncStatus('กำลังดึงข้อมูลจาก Google Sheets...', '');
    sheetSyncInFlight = (async () => {
      try {
        const csvUrl = parseGoogleSheetUrl(rawUrl);
        const fetchSheet = async () => {
          const fetchOpts = { cache: 'no-store' };
          if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
            fetchOpts.signal = AbortSignal.timeout(20000);
          }
          const response = await fetch(csvUrl, fetchOpts);
          if (!response.ok) throw new Error(`HTTP ${response.status} (ตรวจสอบว่าเปิดแชร์ลิงก์แบบ Anyone with the link)`);
          return parsePortfolioCsv(await response.text());
        };
        let { holdings: imported, inferredUsdThbRate } = await fetchSheet();
        const hasMissingPrices = (list) => list.some((h) => h.sheetPrice === null && h.sheetValueThb === null);
        if (imported.length && hasMissingPrices(imported)) {
          setSyncStatus('กำลังรอ Google Sheets โหลดราคา GOOGLEFINANCE...', '');
          await new Promise((r) => setTimeout(r, 3000));
          const retry = await fetchSheet();
          if (retry.holdings.length) {
            imported = retry.holdings;
            if (retry.inferredUsdThbRate) inferredUsdThbRate = retry.inferredUsdThbRate;
          }
        }
        if (!imported.length) throw new Error('ไม่พบรายการที่มีจำนวนและต้นทุน > 0');
        // Save URL only after fetch and CSV parsing succeed so bad edits cannot overwrite a working link
        saveJson(SHEET_URL_KEY, rawUrl);
        holdings = imported;
        saveJson(STORAGE_KEY, holdings);
        if (!liveFxLoaded && inferredUsdThbRate) {
          settings.usdThbRate = inferredUsdThbRate;
          rateInput.value = inferredUsdThbRate;
          saveJson(SETTINGS_KEY, settings);
        }
        lastSheetSyncAt = Date.now();
        renderPortfolio();
        const nextMins = Math.round((sheetConfig.intervalMs || 300000) / 60000);
        setSyncStatus(
          `ซิงก์สำเร็จ ${imported.length} สินทรัพย์ (${new Date().toLocaleTimeString('th-TH')})${sheetConfig.enabled ? ` · อัตโนมัติทุก ${nextMins} นาที` : ''}`,
          'ok'
        );
      } catch (err) {
        const msg = err?.name === 'TimeoutError'
          ? 'หมดเวลาเชื่อมต่อ Google Sheets (กรุณาลองใหม่)'
          : err?.message || 'ไม่สามารถเชื่อมต่อได้';
        setSyncStatus(`ดึงข้อมูลไม่สำเร็จ: ${msg}`, 'error');
        setSettingsOpen(true);
      } finally {
        syncSheetBtn.disabled = false;
        if (quickSyncBtn) {
          quickSyncBtn.disabled = false;
          quickSyncBtn.textContent = '↻ ซิงก์พอร์ต';
        }
        sheetSyncInFlight = null;
      }
    })();
    return sheetSyncInFlight;
  }

  function scheduleSheetRefresh() {
    if (sheetTimer) clearInterval(sheetTimer);
    sheetTimer = null;
    if (!sheetConfig.enabled || !sheetUrlInput?.value.trim()) return;
    const interval = Number(sheetConfig.intervalMs) || 300000;
    sheetTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) {
        syncFromGoogleSheet();
      }
    }, interval);
  }

  function saveSheetConfig() {
    sheetConfig = {
      enabled: Boolean(sheetAutoCheck?.checked),
      intervalMs: Number(sheetIntervalSelect?.value) || 300000,
    };
    saveJson(SHEET_AUTO_KEY, sheetConfig);
    scheduleSheetRefresh();
  }

  syncSheetBtn?.addEventListener('click', () => {
    syncFromGoogleSheet();
    scheduleSheetRefresh();
  });
  sheetAutoCheck?.addEventListener('change', saveSheetConfig);
  sheetIntervalSelect?.addEventListener('change', saveSheetConfig);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && sheetConfig.enabled && sheetUrlInput?.value.trim()) {
      if (Date.now() - lastSheetSyncAt >= (Number(sheetConfig.intervalMs) || 300000)) {
        syncFromGoogleSheet();
      }
    }
  });

  toggleSettingsBtn?.addEventListener('click', () => {
    setSettingsOpen(Boolean(settingsPanel?.hidden));
  });

  quickSyncBtn?.addEventListener('click', () => {
    if (!sheetUrlInput?.value.trim()) {
      setSettingsOpen(true);
      sheetUrlInput?.focus();
      setSyncStatus('กรุณาวางลิงก์ Google Sheets ด้านล่างแล้วกดซิงก์', 'error');
      return;
    }
    syncFromGoogleSheet();
    scheduleSheetRefresh();
  });

  function switchPortfolioView(view) {
    const mode = view === 'dca' ? 'dca' : 'overview';
    const mainView = document.querySelector('#portfolio-main-view');
    const dcaView = document.querySelector('#portfolio-dca-view');
    if (mainView) mainView.hidden = mode !== 'overview';
    if (dcaView) dcaView.hidden = mode !== 'dca';
    document.querySelectorAll('[data-port-view]').forEach((btn) => {
      const active = btn.dataset.portView === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
  }

  document.querySelectorAll('[data-port-view]').forEach((btn) => {
    btn.addEventListener('click', () => switchPortfolioView(btn.dataset.portView));
  });
  document.querySelectorAll('[data-open-dca]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchPortfolioView('dca');
      document.querySelector('#portfolio-dca-view')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
  document.querySelectorAll('[data-back-overview]').forEach((btn) => {
    btn.addEventListener('click', () => switchPortfolioView('overview'));
  });

  // Auto-open settings panel only for first-time users with no holdings and no saved sheet URL
  if (!holdings.length && !sheetUrlInput?.value.trim()) {
    setSettingsOpen(true);
  }

  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get('view') === 'dca' || window.location.hash === '#dca') {
    switchPortfolioView('dca');
  }

  renderPortfolio();
  loadMarketPrices();
  const hasStaleSheetCache = holdings.some(
    (h) => String(h.id || '').startsWith('gs-') && h.sheetCostThb === undefined && h.sheetValueThb === undefined
  );
  if (sheetUrlInput?.value.trim() && (sheetConfig.enabled || hasStaleSheetCache)) {
    syncFromGoogleSheet();
    if (sheetConfig.enabled) scheduleSheetRefresh();
  }
}
