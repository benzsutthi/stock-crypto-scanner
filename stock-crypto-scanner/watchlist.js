function getAssetKey(asset) {
  return `${asset.market}:${asset.symbol}`;
}

function getScoreTier(score) {
  const s = Number.isFinite(score) ? Math.round(score) : 0;
  if (s >= 60) return { score: s, tier: 'high', label: 'เด่นมาก' };
  if (s >= 40) return { score: s, tier: 'strong', label: 'น่าจับตา' };
  if (s >= 20) return { score: s, tier: 'mid', label: 'ปานกลาง' };
  if (s > 0) return { score: s, tier: 'low', label: 'เริ่มต้น' };
  return { score: 0, tier: 'zero', label: '—' };
}

function getExternalLinks(asset) {
  const sym = String(asset.symbol || '').trim().toUpperCase();
  const market = asset.market || 'Other';
  const links = [];

  if (market === 'Thai') {
    links.push({ label: 'TradingView', url: `https://www.tradingview.com/chart/?symbol=SET%3A${encodeURIComponent(sym)}` });
    links.push({ label: 'Yahoo Finance', url: `https://finance.yahoo.com/quote/${encodeURIComponent(sym)}.BK/` });
    links.push({ label: 'SET.or.th', url: `https://www.set.or.th/th/market/product/stock/quote/${encodeURIComponent(sym)}/price` });
  } else if (market === 'US') {
    links.push({ label: 'TradingView', url: `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(sym)}` });
    links.push({ label: 'Yahoo Finance', url: `https://finance.yahoo.com/quote/${encodeURIComponent(sym)}/` });
  } else if (market === 'Crypto') {
    links.push({ label: 'TradingView', url: `https://www.tradingview.com/chart/?symbol=BINANCE%3A${encodeURIComponent(sym)}USDT` });
    const cgId = asset.coingeckoId || asset.id || sym.toLowerCase();
    links.push({ label: 'CoinGecko', url: `https://www.coingecko.com/en/coins/${encodeURIComponent(cgId)}` });
    links.push({ label: 'Yahoo Finance', url: `https://finance.yahoo.com/quote/${encodeURIComponent(sym)}-USD/` });
  }

  const cur = asset.liquidityCurrency || asset.currency || (market === 'Thai' ? 'THB' : 'USD');
  links.push({
    label: 'วางแผนซื้อ (CostPilot)',
    url: `average-cost.html?symbol=${encodeURIComponent(sym)}&currency=${encodeURIComponent(cur)}`,
    internal: true,
  });
  return links;
}

function buildTrendSummary(asset) {
  const price = Number.isFinite(asset.techPrice) ? asset.techPrice : asset.price;
  const ema20 = asset.ema20;
  const ema50 = asset.ema50;
  if (!Number.isFinite(price) || !Number.isFinite(ema20)) {
    return { label: 'รอข้อมูลเทคนิค', tone: 'neutral', detail: 'ยังไม่มีข้อมูล EMA เพียงพอ' };
  }
  const above20 = price > ema20;
  const above50 = Number.isFinite(ema50) ? price > ema50 : null;
  const alignedUp = Number.isFinite(ema50) ? ema20 > ema50 : null;

  if (above20 && above50 && alignedUp) {
    return { label: 'ขาขึ้นแข็งแรง (Bullish)', tone: 'up', detail: 'ราคาอยู่เหนือ EMA20 > EMA50 เรียงตัวขาขึ้นชัดเจน' };
  }
  if (above20 && !alignedUp) {
    return { label: 'เริ่มฟื้นตัว (Rebound)', tone: 'mid', detail: 'ราคาขึ้นเหนือ EMA20 แล้ว แต่ EMA20 ยังต่ำกว่า EMA50' };
  }
  if (!above20 && above50) {
    return { label: 'พักตัวในแนวโน้มขึ้น', tone: 'mid', detail: 'ราคาย่อต่ำกว่า EMA20 แต่ยังยืนเหนือ EMA50' };
  }
  return { label: 'แนวโน้มอ่อนตัว (Bearish)', tone: 'down', detail: 'ราคาอยู่ต่ำกว่า EMA20 และ EMA50 ควรรอสัญญาณกลับตัว' };
}

function buildSvgChartModel(returnHistory, options = {}) {
  const points = (returnHistory || [])
    .filter((p) => p && Number.isFinite(Number(p.close)) && Number(p.close) > 0)
    .map((p) => ({ date: String(p.date || ''), close: Number(p.close) }));

  if (points.length < 2) return null;

  const width = options.width || 680;
  const height = options.height || 210;
  const padX = 12;
  const padY = 18;

  const closes = points.map((p) => p.close);
  const refs = [options.ema20, options.ema50, options.high20].filter((v) => Number.isFinite(v) && v > 0);
  const rawMin = Math.min(...closes, ...refs);
  const rawMax = Math.max(...closes, ...refs);
  const span = rawMax - rawMin || rawMax * 0.05 || 1;
  const minVal = rawMin - span * 0.08;
  const maxVal = rawMax + span * 0.08;

  const xOf = (idx) => padX + (idx / (points.length - 1)) * (width - padX * 2);
  const yOf = (val) => padY + ((maxVal - val) / (maxVal - minVal)) * (height - padY * 2);

  const coords = points.map((p, idx) => ({
    x: Number(xOf(idx).toFixed(2)),
    y: Number(yOf(p.close).toFixed(2)),
    date: p.date,
    close: p.close,
  }));

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x} ${c.y}`).join(' ');
  const areaPath = `${linePath} L${coords[coords.length - 1].x} ${height - padY} L${coords[0].x} ${height - padY} Z`;

  const first = points[0].close;
  const last = points[points.length - 1].close;
  const periodChangePct = first > 0 ? ((last - first) / first) * 100 : 0;

  return {
    width,
    height,
    linePath,
    areaPath,
    coords,
    startDate: points[0].date,
    endDate: points[points.length - 1].date,
    minClose: Math.min(...closes),
    maxClose: Math.max(...closes),
    lastClose: last,
    periodChangePct,
    ema20Y: Number.isFinite(options.ema20) && options.ema20 > 0 ? Number(yOf(options.ema20).toFixed(2)) : null,
    ema50Y: Number.isFinite(options.ema50) && options.ema50 > 0 ? Number(yOf(options.ema50).toFixed(2)) : null,
    high20Y: Number.isFinite(options.high20) && options.high20 > 0 ? Number(yOf(options.high20).toFixed(2)) : null,
  };
}

function searchCatalog(allAssets, query, limit = 12) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  return allAssets
    .filter((a) => `${a.symbol} ${a.name || ''} ${a.sector || ''} ${a.market || ''}`.toLowerCase().includes(q))
    .sort((a, b) => {
      const aExact = String(a.symbol || '').toLowerCase() === q ? 1 : 0;
      const bExact = String(b.symbol || '').toLowerCase() === q ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      const aStarts = String(a.symbol || '').toLowerCase().startsWith(q) ? 1 : 0;
      const bStarts = String(b.symbol || '').toLowerCase().startsWith(q) ? 1 : 0;
      if (aStarts !== bStarts) return bStarts - aStarts;
      return (b.score || 0) - (a.score || 0);
    })
    .slice(0, limit);
}

function getTradingViewSymbol(asset) {
  const sym = String(asset?.symbol || '').trim().toUpperCase();
  const market = asset?.market || 'Other';
  if (!sym) return '';
  if (market === 'Thai') return `SET:${sym}`;
  if (market === 'US') return sym;
  if (market === 'Crypto') {
    if (sym === 'USDT' || sym === 'USDC') return `CRYPTO:${sym}USD`;
    return `BINANCE:${sym}USDT`;
  }
  return sym;
}

function buildSparklinePath(returnHistory, width = 84, height = 24) {
  const pts = (returnHistory || [])
    .slice(-30)
    .map((p) => Number(p?.close))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (pts.length < 2) return null;
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const span = max - min || max * 0.02 || 1;
  const coords = pts.map((v, idx) => {
    const x = (idx / (pts.length - 1)) * width;
    const y = 2 + ((max - v) / span) * (height - 4);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return {
    points: coords.join(' '),
    up: pts[pts.length - 1] >= pts[0],
  };
}

function buildAccumulationGauge(asset) {
  if (!asset || !Number.isFinite(asset.accumulationScore)) return null;
  const score = Math.min(100, Math.max(0, Math.round(asset.accumulationScore)));
  const zone = asset.accumulationZone || (score >= 75 ? 'deep-value' : score >= 58 ? 'accumulate' : score >= 38 ? 'fair' : 'overheated');
  const labelMap = {
    'deep-value': 'สะสมเข้มข้น · Deep Value',
    accumulate: 'ทยอยสะสม · Accumulate',
    fair: 'DCA ปกติ · Fair',
    overheated: 'ชะลอ/ร้อนแรง · Overheated',
  };
  const guidanceMap = {
    'deep-value': 'โซนสะสมเข้มข้น · ราคาต่ำกว่าเทรนด์ระยะยาว เหมาะเพิ่มน้ำหนัก DCA (1.35×)',
    accumulate: 'โซนทยอยสะสม · ราคาย่อตัวเข้าใกล้โซนคุ้มค่า เหมาะ DCA เพิ่มเล็กน้อย (1.15×)',
    fair: 'โซนปกติ · ราคาอยู่ในกรอบสมดุล เดินหน้า DCA ตามแผนปกติ (1.0×)',
    overheated: 'โซนร้อนแรง · ราคาสูงกว่า EMA200 มาก ควรชะลอหรือลดน้ำหนักซื้อ (0.6×)',
  };
  const range52wPct = Number.isFinite(asset.range52wPos)
    ? Math.min(100, Math.max(0, Math.round(asset.range52wPos * 100)))
    : null;
  return {
    score,
    zone,
    label: asset.accumulationLabel || labelMap[zone] || 'DCA ปกติ · Fair',
    markerPct: score,
    range52wPct,
    ema200: Number.isFinite(asset.ema200) ? asset.ema200 : null,
    ema200Distance: Number.isFinite(asset.ema200Distance) ? asset.ema200Distance : null,
    mayerMultiple: Number.isFinite(asset.mayerMultiple) ? asset.mayerMultiple : null,
    weeklyRsi: Number.isFinite(asset.weeklyRsi) ? asset.weeklyRsi : null,
    high52w: Number.isFinite(asset.high52w) ? asset.high52w : null,
    low52w: Number.isFinite(asset.low52w) ? asset.low52w : null,
    high52wDistance: Number.isFinite(asset.high52wDistance) ? asset.high52wDistance : null,
    guidance: guidanceMap[zone] || guidanceMap.fair,
  };
}

function buildFundamentalSnapshot(asset) {
  if (!asset) return null;
  const isCrypto = asset.market === 'Crypto';
  const hasStockFund = [asset.trailingPE, asset.forwardPE, asset.dividendYield, asset.roe, asset.marketCap].some(Number.isFinite) || Boolean(asset.sector);
  const fmtCap = (n, cur) => {
    if (!Number.isFinite(n) || n <= 0) return '—';
    return `${new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(n)} ${cur}`;
  };
  const cur = asset.currency || (asset.market === 'Thai' ? 'THB' : 'USD');

  if (!isCrypto) {
    return {
      kind: 'stock',
      hasData: hasStockFund,
      items: [
        { label: 'Trailing P/E', value: Number.isFinite(asset.trailingPE) ? `${asset.trailingPE.toFixed(2)}×` : '—' },
        { label: 'Forward P/E', value: Number.isFinite(asset.forwardPE) ? `${asset.forwardPE.toFixed(2)}×` : '—' },
        { label: 'Dividend Yield', value: Number.isFinite(asset.dividendYield) ? `${asset.dividendYield.toFixed(2)}%` : '—', highlight: Number.isFinite(asset.dividendYield) && asset.dividendYield >= 3 },
        { label: 'ROE', value: Number.isFinite(asset.roe) ? `${asset.roe.toFixed(1)}%` : '—', highlight: Number.isFinite(asset.roe) && asset.roe >= 15 },
        { label: 'Market Cap', value: fmtCap(asset.marketCap, cur) },
        { label: 'Sector', value: asset.sector || '—' },
      ],
    };
  }

  return {
    kind: 'crypto',
    hasData: [asset.mayerMultiple, asset.ema200, asset.weeklyRsi, asset.high52w].some(Number.isFinite),
    items: [
      { label: 'Mayer Multiple', value: Number.isFinite(asset.mayerMultiple) ? `${asset.mayerMultiple.toFixed(2)}×` : '—', highlight: Number.isFinite(asset.mayerMultiple) && asset.mayerMultiple <= 1.0 },
      { label: 'vs EMA200', value: Number.isFinite(asset.ema200Distance) ? `${asset.ema200Distance >= 0 ? '+' : ''}${asset.ema200Distance.toFixed(1)}%` : '—' },
      { label: 'Weekly RSI (14)', value: Number.isFinite(asset.weeklyRsi) ? asset.weeklyRsi.toFixed(1) : '—' },
      { label: '52W Drawdown', value: Number.isFinite(asset.high52wDistance) ? `${asset.high52wDistance.toFixed(1)}%` : '—' },
      { label: 'Market Rank', value: Number.isFinite(asset.rank) ? `#${asset.rank}` : '—' },
      { label: 'Liquidity 20D', value: fmtCap(asset.avgTurnover20, asset.liquidityCurrency || 'USD') },
    ],
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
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
  };
}

if (typeof document !== 'undefined') {
  const WATCHLIST_KEY = 'ms-watchlist';
  const NOTES_KEY = 'ms-watchlist-notes';
  const loadJson = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
  const saveJson = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

  let watchlist = new Set(loadJson(WATCHLIST_KEY, []));
  let notesMap = loadJson(NOTES_KEY, {});
  let allAssets = [];
  let assetByKey = new Map();
  let selectedKey = null;
  let marketFilter = 'All';
  let sortMode = 'score';
  let chartMode = 'tv';
  let tvInterval = 'D';
  let tvScriptPromise = null;

  function loadTradingViewScript() {
    if (typeof window === 'undefined') return Promise.reject();
    if (window.TradingView && typeof window.TradingView.widget === 'function') return Promise.resolve();
    if (tvScriptPromise) return tvScriptPromise;
    tvScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://s3.tradingview.com/tv.js';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('TradingView script failed'));
      document.head.appendChild(script);
    });
    return tvScriptPromise;
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtMoney = (n, currency = 'USD') => {
    if (!Number.isFinite(n)) return '—';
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
  const fmtPct = (n, signed = true) => (Number.isFinite(n) ? `${signed && n >= 0 ? '+' : ''}${n.toFixed(2)}%` : '—');
  const fmtCompact = (n, cur = '') => (Number.isFinite(n) ? `${new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(n)}${cur ? ' ' + cur : ''}` : '—');
  const marketLabelOf = (m) => (m === 'Thai' ? 'TH Stock' : m === 'US' ? 'US Stock' : m === 'Crypto' ? 'Crypto' : m || 'Other');

  function persistWatchlist() {
    saveJson(WATCHLIST_KEY, [...watchlist]);
  }

  function toggleWatch(key) {
    if (watchlist.has(key)) {
      watchlist.delete(key);
    } else {
      watchlist.add(key);
    }
    persistWatchlist();
    renderAll();
  }

  function selectAsset(key) {
    selectedKey = key;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('asset', key);
      window.history.replaceState({}, '', url);
    } catch {}
    renderAll();
  }

  function getWatchedAssets() {
    const list = [];
    for (const key of watchlist) {
      const found = assetByKey.get(key);
      if (found) list.push(found);
      else {
        const [market, symbol] = key.split(':');
        if (symbol) list.push({ market: market || 'Other', symbol, name: symbol, price: null, change: null, score: 0, signals: [] });
      }
    }
    return list
      .filter((a) => marketFilter === 'All' || a.market === marketFilter)
      .sort((a, b) => {
        if (sortMode === 'change') return (b.change ?? -Infinity) - (a.change ?? -Infinity);
        if (sortMode === 'symbol') return String(a.symbol).localeCompare(String(b.symbol));
        return (b.score || 0) - (a.score || 0) || (b.change ?? -Infinity) - (a.change ?? -Infinity);
      });
  }

  function renderWatchlistSidebar() {
    const container = document.querySelector('#watchlist-items');
    const countEl = document.querySelector('#wl-count');
    const watched = getWatchedAssets();
    if (countEl) countEl.textContent = `${watchlist.size} รายการ`;

    if (!watchlist.size) {
      const topSuggested = [...allAssets].sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 6);
      container.innerHTML = `
        <div class="wl-empty">
          <p>ยังไม่มีสินทรัพย์ใน Watchlist</p>
          <small>ค้นหาด้านบน หรือเลือกจากสินทรัพย์คะแนนสูงสุดวันนี้เพื่อดูข้อมูลเชิงลึก</small>
          <div class="wl-suggest-list">
            ${topSuggested.map((a) => {
              const k = getAssetKey(a);
              const t = getScoreTier(a.score);
              return `<div class="wl-suggest-row">
                <button type="button" class="wl-suggest-open" data-select="${esc(k)}">
                  <b>${esc(a.symbol)}</b>
                  <span class="market-badge ${esc(a.market.toLowerCase())}">${marketLabelOf(a.market)}</span>
                  <span class="wl-mini-score score-${t.tier}">${t.score} pts</span>
                </button>
                <button type="button" class="wl-add-btn" data-toggle="${esc(k)}">+ ติดตาม</button>
              </div>`;
            }).join('')}
          </div>
        </div>`;
      return;
    }

    if (!watched.length) {
      container.innerHTML = '<div class="wl-empty"><p>ไม่พบรายการในกลุ่มตลาดนี้</p></div>';
      return;
    }

    let portfolioSyms = new Set();
    try {
      const held = JSON.parse(localStorage.getItem('ms-portfolio-holdings') || '[]');
      for (const h of (Array.isArray(held) ? held : [])) {
        const s = String(h?.symbol || '').trim().toUpperCase();
        if (!s) continue;
        portfolioSyms.add(s);
        if (h?.market === 'Crypto' && s.endsWith('THB') && s.length > 3) portfolioSyms.add(s.slice(0, -3));
        if (h?.market === 'Crypto' && s.endsWith('USDT') && s.length > 4) portfolioSyms.add(s.slice(0, -4));
      }
    } catch {}

    container.innerHTML = watched.map((asset) => {
      const key = getAssetKey(asset);
      const active = key === selectedKey;
      const cur = asset.currency || (asset.market === 'Thai' ? 'THB' : 'USD');
      const t = getScoreTier(asset.score);
      const isUp = Number.isFinite(asset.change) && asset.change >= 0;
      const sigCount = (asset.signals || []).length;
      const isHeld = portfolioSyms.has(String(asset.symbol || '').toUpperCase());
      const spark = buildSparklinePath(asset.returnHistory);
      const sparkHtml = spark
        ? `<svg class="wl-spark ${spark.up ? 'up' : 'down'}" viewBox="0 0 84 24" aria-hidden="true"><polyline points="${spark.points}" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`
        : '';
      return `<div class="wl-item${active ? ' active' : ''}" data-select="${esc(key)}" role="button" tabindex="0">
        <div class="wl-item-top">
          <div class="wl-item-id">
            <b>${esc(asset.symbol)}</b>
            <span class="market-badge ${esc(asset.market.toLowerCase())}">${marketLabelOf(asset.market)}</span>
            ${isHeld ? '<span class="in-portfolio-badge">ถือในพอร์ต</span>' : ''}
          </div>
          <div class="wl-item-right">
            <span class="wl-mini-score score-${t.tier}">${t.score} pts</span>
            <button type="button" class="wl-remove-btn" data-toggle="${esc(key)}" aria-label="ลบ ${esc(asset.symbol)} ออกจาก Watchlist" title="ลบออกจาก Watchlist">×</button>
          </div>
        </div>
        <div class="wl-item-mid">
          <div class="wl-item-name">${esc(asset.name || asset.symbol)}</div>
          ${sparkHtml}
        </div>
        <div class="wl-item-bottom">
          <span class="wl-item-price">${fmtMoney(asset.price, cur)}</span>
          <span class="${Number.isFinite(asset.change) ? (isUp ? 'change-up' : 'change-down') : 'signal-empty'}">${fmtPct(asset.change)}</span>
          <span class="wl-sig-count">${sigCount} สัญญาณ</span>
        </div>
      </div>`;
    }).join('');
  }

  function renderSvgChartBody(asset, cur) {
    const model = buildSvgChartModel(asset.returnHistory, {
      ema20: asset.ema20,
      ema50: asset.ema50,
      high20: asset.high20,
    });
    if (!model) {
      return '<div class="wl-chart-empty">ยังไม่มีข้อมูลกราฟปิดย้อนหลังใน Snapshot สำหรับสินทรัพย์นี้ · สามารถดูกราฟแท่งเทียนแบบเรียลไทม์ได้ในแท็บ <b>TradingView</b></div>';
    }
    const stroke = model.periodChangePct >= 0 ? '#a8f05f' : '#ff8e8e';
    const refLines = [];
    if (model.high20Y !== null) {
      refLines.push(`<line x1="12" y1="${model.high20Y}" x2="${model.width - 12}" y2="${model.high20Y}" stroke="#f59e0b" stroke-dasharray="4 4" stroke-width="1" opacity="0.75"/>`);
    }
    if (model.ema20Y !== null) {
      refLines.push(`<line x1="12" y1="${model.ema20Y}" x2="${model.width - 12}" y2="${model.ema20Y}" stroke="#38bdf8" stroke-dasharray="3 3" stroke-width="1.2" opacity="0.85"/>`);
    }
    if (model.ema50Y !== null) {
      refLines.push(`<line x1="12" y1="${model.ema50Y}" x2="${model.width - 12}" y2="${model.ema50Y}" stroke="#c084fc" stroke-dasharray="6 4" stroke-width="1.2" opacity="0.75"/>`);
    }
    const lastPt = model.coords[model.coords.length - 1];
    return `
      <div class="wl-chart-meta">
        <span>กราฟราคาปิดย้อนหลัง (${model.coords.length} วัน · ${esc(model.startDate)} ถึง ${esc(model.endDate)})</span>
        <b class="${model.periodChangePct >= 0 ? 'change-up' : 'change-down'}">${fmtPct(model.periodChangePct)} ตลอดช่วง</b>
      </div>
      <svg class="wl-chart-svg" viewBox="0 0 ${model.width} ${model.height}" preserveAspectRatio="none" role="img" aria-label="กราฟราคาปิด ${esc(asset.symbol)}">
        <defs>
          <linearGradient id="wlChartGrad" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stop-color="${stroke}" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="${stroke}" stop-opacity="0"/>
          </linearGradient>
        </defs>
        ${refLines.join('')}
        <path d="${model.areaPath}" fill="url(#wlChartGrad)"/>
        <path d="${model.linePath}" fill="none" stroke="${stroke}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
        <circle cx="${lastPt.x}" cy="${lastPt.y}" r="4" fill="${stroke}"/>
      </svg>
      <div class="wl-chart-legend">
        <span>ต่ำสุดในช่วง: <b>${fmtMoney(model.minClose, cur)}</b></span>
        <span>สูงสุดในช่วง: <b>${fmtMoney(model.maxClose, cur)}</b></span>
        ${Number.isFinite(asset.ema20) ? '<span><i class="ref-dot ema20"></i>EMA20: <b>' + fmtMoney(asset.ema20, cur) + '</b></span>' : ''}
        ${Number.isFinite(asset.ema50) ? '<span><i class="ref-dot ema50"></i>EMA50: <b>' + fmtMoney(asset.ema50, cur) + '</b></span>' : ''}
        ${Number.isFinite(asset.high20) ? '<span><i class="ref-dot high20"></i>High 20D: <b>' + fmtMoney(asset.high20, cur) + '</b></span>' : ''}
      </div>`;
  }

  function renderChartHtml(asset, cur) {
    const tvSymbol = getTradingViewSymbol(asset);
    const intervals = [
      ['15', '15m'],
      ['60', '1H'],
      ['240', '4H'],
      ['D', '1D'],
      ['W', '1W'],
    ];
    const header = `
      <div class="wl-chart-toolbar">
        <div class="wl-chart-tabs" role="tablist" aria-label="รูปแบบกราฟ">
          <button type="button" class="wl-chart-tab${chartMode === 'tv' ? ' active' : ''}" data-chart-mode="tv">กราฟแท่งเทียน (TradingView)</button>
          <button type="button" class="wl-chart-tab${chartMode === 'svg' ? ' active' : ''}" data-chart-mode="svg">กราฟวิเคราะห์ (Pro · EMA20/50)</button>
        </div>
        ${chartMode === 'tv' ? `<div class="wl-tf-pills" role="group" aria-label="ช่วงเวลา">${intervals.map(([val, lbl]) => `<button type="button" class="wl-tf-pill${tvInterval === val ? ' active' : ''}" data-tv-tf="${val}">${lbl}</button>`).join('')}</div>` : ''}
      </div>`;

    if (chartMode === 'svg') {
      if (typeof window !== 'undefined' && window.MarketCharts && typeof window.MarketCharts.mountPriceChart === 'function') {
        return `${header}<div id="wl-pro-chart" class="wl-pro-chart"></div>`;
      }
      return `${header}${renderSvgChartBody(asset, cur)}`;
    }

    return `${header}
      <div id="wl-tv-wrap" class="wl-tv-wrap">
        <div id="wl-tv-container" class="wl-tv-container" data-tv-symbol="${esc(tvSymbol)}">
          <div class="wl-chart-empty">กำลังโหลดกราฟ TradingView (${esc(tvSymbol)})...</div>
        </div>
      </div>`;
  }

  async function mountTradingViewChart(asset) {
    const container = document.querySelector('#wl-tv-container');
    if (!container || chartMode !== 'tv') return;
    const tvSymbol = getTradingViewSymbol(asset);
    if (!tvSymbol) return;
    try {
      await loadTradingViewScript();
      const target = document.querySelector('#wl-tv-container');
      if (!target || target.dataset.tvSymbol !== tvSymbol) return;
      target.innerHTML = '';
      new window.TradingView.widget({
        autosize: true,
        symbol: tvSymbol,
        interval: tvInterval,
        timezone: 'Asia/Bangkok',
        theme: 'dark',
        style: '1',
        locale: 'th_TH',
        backgroundColor: '#0b1018',
        gridColor: 'rgba(32, 43, 54, 0.5)',
        hide_top_toolbar: false,
        hide_side_toolbar: true,
        allow_symbol_change: true,
        save_image: false,
        studies: ['MASimple@tv-basicstudies', 'RSI@tv-basicstudies'],
        container_id: 'wl-tv-container',
      });
    } catch {
      const target = document.querySelector('#wl-tv-container');
      if (target) {
        target.innerHTML = `<div class="wl-chart-empty">ไม่สามารถโหลดวิดเจ็ต TradingView ได้ (อาจถูกบล็อกโดย AdBlocker) · <a href="https://www.tradingview.com/chart/?symbol=${encodeURIComponent(tvSymbol)}" target="_blank" rel="noopener noreferrer" style="color:var(--lime)">เปิดกราฟบน TradingView ↗</a></div>`;
      }
    }
  }

  function renderDetailPanel() {
    const panel = document.querySelector('#watchlist-detail');
    const asset = selectedKey ? assetByKey.get(selectedKey) : null;

    if (!asset) {
      panel.innerHTML = `<div class="wl-detail-placeholder">
        <h2>เลือกสินทรัพย์เพื่อดูข้อมูลเชิงลึก</h2>
        <p>คลิกสินทรัพย์จากรายการ Watchlist ด้านซ้าย หรือค้นหาชื่อหุ้น/เหรียญด้านบนเพื่อวิเคราะห์กราฟย้อนหลัง สัญญาณเทคนิค RS เทียบตลาด สภาพคล่อง และเกณฑ์ต้นรอบ</p>
      </div>`;
      return;
    }

    const key = getAssetKey(asset);
    const inWatchlist = watchlist.has(key);
    const cur = asset.currency || (asset.market === 'Thai' ? 'THB' : 'USD');
    const scoreInfo = getScoreTier(asset.score);
    const trend = buildTrendSummary(asset);
    const isUp = Number.isFinite(asset.change) && asset.change >= 0;
    const rsiVal = Number.isFinite(asset.rsi) ? asset.rsi : null;
    const rsiPct = rsiVal !== null ? Math.min(100, Math.max(0, rsiVal)) : 0;
    const rsiStatus = rsiVal === null ? '—' : rsiVal >= 70 ? 'Overbought (ร้อนแรง)' : rsiVal >= 55 ? 'โมเมนตัมขาขึ้น' : rsiVal >= 40 ? 'โซนสมดุล' : rsiVal >= 30 ? 'อ่อนแรง' : 'Oversold (ขายมากเกิน)';
    const rsiClass = rsiVal !== null ? (rsiVal >= 70 ? 'rsi-hot' : rsiVal >= 55 ? 'rsi-strong' : rsiVal < 30 ? 'rsi-low' : '') : '';

    const rs20 = asset.rsWindows?.['20'];
    const rs60 = asset.rsWindows?.['60'];
    const signals = asset.signals || [];
    const ec = asset.earlyConditions || {};
    const condLabels = [
      ['tightBase', 'ฐานราคา 20D แคบ (≤15%)'],
      ['recentTurn', 'เพิ่งกลับตัว EMA20 / MACD / Breakout'],
      ['trendImproving', 'แนวโน้ม EMA20 & MACD Hist ดีขึ้น'],
      ['healthyRsi', 'RSI อยู่ในโซนสมดุล 45–65'],
      ['volumeConfirmation', 'Volume ยืนยัน ≥ 1.2×'],
      ['notExtended', 'ยังไม่ไล่ราคา (≤5% เหนือ EMA20)'],
    ];

    const links = getExternalLinks(asset);
    const noteText = notesMap[key] || '';
    const quoteTime = asset.quoteUpdatedAt ? new Intl.DateTimeFormat('th-TH', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Bangkok' }).format(new Date(asset.quoteUpdatedAt)) : '—';

    panel.innerHTML = `
      <div class="wl-detail-header">
        <div>
          <div class="wl-detail-badges">
            <span class="market-badge ${esc(asset.market.toLowerCase())}">${marketLabelOf(asset.market)}</span>
            ${asset.sector ? `<span class="wl-sector-chip">${esc(asset.sector)}</span>` : ''}
            <span class="wl-trend-chip tone-${trend.tone}">${esc(trend.label)}</span>
          </div>
          <h2>${esc(asset.symbol)} <span class="wl-full-name">${esc(asset.name || '')}</span></h2>
          <small class="wl-meta-line">ปิดวิเคราะห์: ${esc(asset.priceDate || '—')} · อัปเดตราคา: ${esc(quoteTime)} · แหล่งข้อมูล: ${esc(asset.historySource || asset.priceSource || 'MarketScope Snapshot')}</small>
        </div>
        <div class="wl-header-right">
          <div class="wl-price-block">
            <b class="wl-big-price">${fmtMoney(asset.price, cur)}</b>
            <span class="${Number.isFinite(asset.change) ? (isUp ? 'change-up' : 'change-down') : 'signal-empty'}">${fmtPct(asset.change)} (24ชม.)</span>
          </div>
          <div class="score-box score-${scoreInfo.tier}">
            <div class="score-head"><b class="score-val">${scoreInfo.score}</b><span class="score-unit">pts</span></div>
            <div class="score-meter"><div class="score-meter-fill" style="width:${Math.min(100, scoreInfo.score)}%"></div></div>
            <span class="score-tier">${scoreInfo.label}</span>
          </div>
          <button type="button" class="wl-star-btn${inWatchlist ? ' active' : ''}" data-toggle="${esc(key)}">${inWatchlist ? '★ อยู่ใน Watchlist' : '☆ เพิ่มเข้า Watchlist'}</button>
        </div>
      </div>

      <section class="wl-card wl-chart-card">
        ${renderChartHtml(asset, cur)}
      </section>

      ${(() => {
        const gauge = buildAccumulationGauge(asset);
        const fund = buildFundamentalSnapshot(asset);
        const gaugeHtml = gauge ? `
          <section class="wl-card wl-gauge-card">
            <div class="wl-gauge-head">
              <h3>🌱 โซนสะสมระยะยาว (Accumulation Gauge)</h3>
              <span class="wl-gauge-score">${gauge.score}/100</span>
            </div>
            <span class="zone-badge ${esc(gauge.zone)}">${esc(gauge.label)}</span>
            <div class="wl-gauge-track" role="img" aria-label="คะแนนโซนสะสม ${gauge.score} จาก 100">
              <div class="wl-gauge-marker" style="left:${gauge.markerPct}%"></div>
            </div>
            <div class="wl-gauge-scale">
              <span>ร้อนแรง (0)</span><span>ปกติ (50)</span><span>สะสมเข้มข้น (100)</span>
            </div>
            <p class="wl-gauge-guidance">${esc(gauge.guidance)}</p>
            ${gauge.range52wPct !== null ? `
            <div class="wl-range-box">
              <div class="wl-range-labels">
                <span>52W Low: ${fmtMoney(gauge.low52w, cur)}</span>
                <span>ตำแหน่ง ${gauge.range52wPct}% (${fmtPct(gauge.high52wDistance)} จาก High)</span>
                <span>52W High: ${fmtMoney(gauge.high52w, cur)}</span>
              </div>
              <div class="wl-range-track">
                <div class="wl-range-fill" style="width:${gauge.range52wPct}%"></div>
                <div class="wl-range-dot" style="left:${gauge.range52wPct}%"></div>
              </div>
            </div>` : ''}
          </section>` : '';
        const fundHtml = fund ? `
          <section class="wl-card">
            <h3>${fund.kind === 'stock' ? '📊 ข้อมูลพื้นฐาน (Fundamental Snapshot)' : '₿ ตัวชี้วัดถือยาว (Long-Term Metrics)'}</h3>
            <div class="wl-fund-grid">
              ${fund.items.map((it) => `<div class="wl-fund-box${it.highlight ? ' highlight' : ''}"><small>${esc(it.label)}</small><b>${esc(it.value)}</b></div>`).join('')}
            </div>
            <small class="wl-rs-source">${fund.kind === 'stock' ? 'ข้อมูลพื้นฐานจาก Yahoo Finance (อัปเดตทุก 72 ชม.) · ตัวเลขสีเขียวคือเกณฑ์เด่น (Div ≥3% หรือ ROE ≥15%)' : 'คำนวณจากแท่งปิดรายวัน UTC · Mayer Multiple ≤1.0 หมายถึงราคาต่ำกว่า EMA200'}</small>
          </section>` : '';
        return (gaugeHtml || fundHtml) ? `<div class="wl-two-col">${gaugeHtml}${fundHtml}</div>` : '';
      })()}

      <section class="wl-metrics-grid">
        <div class="wl-metric-card">
          <small>RSI (14) · โมเมนตัม</small>
          <b class="${rsiClass}">${rsiVal !== null ? rsiVal.toFixed(1) : '—'}</b>
          <div class="wl-rsi-track"><div class="wl-rsi-marker" style="left:${rsiPct}%"></div></div>
          <span class="wl-metric-sub">${rsiStatus}</span>
        </div>
        <div class="wl-metric-card">
          <small>แนวโน้ม &amp; ระยะห่าง EMA20</small>
          <b>${fmtPct(asset.ema20Distance)}</b>
          <span class="wl-metric-sub">${esc(trend.detail)}</span>
        </div>
        <div class="wl-metric-card">
          <small>ระยะจาก High 20D / ฐานราคา</small>
          <b>${fmtPct(asset.breakoutDistance)}</b>
          <span class="wl-metric-sub">ฐาน 20D กว้าง ${Number.isFinite(asset.baseWidth) ? asset.baseWidth.toFixed(1) + '%' : '—'} · ปิดในแท่ง ${Number.isFinite(asset.closeLocation) ? (asset.closeLocation * 100).toFixed(0) + '%' : '—'}</span>
        </div>
        <div class="wl-metric-card">
          <small>Volume &amp; สภาพคล่อง (20D)</small>
          <b>${Number.isFinite(asset.volumeRatio) ? asset.volumeRatio.toFixed(2) + '×' : '—'}</b>
          <span class="wl-metric-sub">มูลค่าเฉลี่ย ${fmtCompact(asset.avgTurnover20, asset.liquidityCurrency || cur)} ${asset.liquidityPassed ? '· ✓ ผ่านเกณฑ์' : asset.liquidityPassed === false ? '· ต่ำกว่าเกณฑ์' : ''}</span>
        </div>
        ${Number.isFinite(asset.atr14) ? `
        <div class="wl-metric-card">
          <small>ATR (14) · Stop Loss แนะนำ (2×ATR)</small>
          <b>${Number.isFinite(asset.suggestedStop) ? fmtMoney(asset.suggestedStop, cur) : '—'}</b>
          <span class="wl-metric-sub">ATR ${fmtMoney(asset.atr14, cur)}${Number.isFinite(asset.atrPct) ? ` (${asset.atrPct.toFixed(1)}%)` : ''}${Number.isFinite(asset.high52w) ? ` · 52W High ${fmtMoney(asset.high52w, cur)} (${fmtPct(asset.high52wDistance)})` : ''}</span>
        </div>` : ''}
      </section>

      <div class="wl-two-col">
        <section class="wl-card">
          <h3>สัญญาณเทคนิคที่ตรวจพบ (${signals.length})</h3>
          ${signals.length ? `<ul class="wl-signal-list">${signals.map((s) => `<li><span class="signal-badge ${esc(s.type)}">${esc(s.label)}</span><p>${esc(s.description || '')}</p></li>`).join('')}</ul>` : '<p class="signal-empty">ยังไม่พบสัญญาณเด่นจากแท่งปิดล่าสุด</p>'}
        </section>

        <section class="wl-card">
          <h3>Relative Strength เทียบ ${esc(asset.rsBenchmark || 'ตลาด')}</h3>
          <div class="wl-rs-grid">
            <div class="wl-rs-box">
              <small>รอบ 20 แท่งปิด</small>
              <b class="${Number.isFinite(asset.relativeStrength20) ? (asset.relativeStrength20 >= 0 ? 'change-up' : 'change-down') : ''}">${Number.isFinite(asset.relativeStrength20) ? (asset.relativeStrength20 >= 0 ? '+' : '') + asset.relativeStrength20.toFixed(2) + ' pp' : '—'}</b>
              ${rs20 ? `<span>สินทรัพย์ ${fmtPct(rs20.assetReturn)} vs ตลาด ${fmtPct(rs20.benchmarkReturn)}</span>` : '<span>ไม่มีข้อมูลเปรียบเทียบ</span>'}
            </div>
            <div class="wl-rs-box">
              <small>รอบ 60 แท่งปิด</small>
              <b class="${Number.isFinite(asset.relativeStrength60) ? (asset.relativeStrength60 >= 0 ? 'change-up' : 'change-down') : ''}">${Number.isFinite(asset.relativeStrength60) ? (asset.relativeStrength60 >= 0 ? '+' : '') + asset.relativeStrength60.toFixed(2) + ' pp' : '—'}</b>
              ${rs60 ? `<span>สินทรัพย์ ${fmtPct(rs60.assetReturn)} vs ตลาด ${fmtPct(rs60.benchmarkReturn)}</span>` : '<span>ไม่มีข้อมูลเปรียบเทียบ</span>'}
            </div>
          </div>
          <small class="wl-rs-source">${esc(asset.rsSource || '')}</small>
        </section>
      </div>

      ${Object.keys(ec).length ? `
      <section class="wl-card">
        <div class="wl-card-head">
          <h3>เกณฑ์ต้นรอบรายวัน (Early-Cycle Checklist)</h3>
          <span class="wl-early-score">${asset.earlyScore ?? 0}% ${asset.earlyCycle ? '· ✓ ผ่านเกณฑ์ต้นรอบ' : ''}</span>
        </div>
        <div class="early-checklist">
          ${condLabels.map(([k, label]) => `<div class="early-item ${ec[k] ? 'pass' : 'fail'}"><span>${label}</span><b>${ec[k] ? '✓ ผ่าน' : '✗'}</b></div>`).join('')}
        </div>
      </section>` : ''}

      <div class="wl-two-col">
        <section class="wl-card">
          <h3>บันทึกส่วนตัวของ ${esc(asset.symbol)}</h3>
          <textarea id="wl-note-input" class="wl-note-input" rows="3" placeholder="จดแผนการเทรด แนวรับ แนวต้าน หรือเหตุผลที่ติดตาม (เก็บในเบราว์เซอร์ของคุณเท่านั้น)...">${esc(noteText)}</textarea>
          <div class="wl-note-foot">
            <button type="button" id="wl-save-note" class="primary-action">บันทึกโน้ต</button>
            <span id="wl-note-status" role="status"></span>
          </div>
        </section>

        <section class="wl-card">
          <h3>แหล่งข้อมูลเพิ่มเติมและเครื่องมือ</h3>
          <div class="wl-ext-links">
            ${links.map((l) => `<a class="detail-link-btn${l.internal ? '' : ' secondary'}" href="${esc(l.url)}"${l.internal ? '' : ' target="_blank" rel="noopener noreferrer"'}>${esc(l.label)}${l.internal ? '' : ' ↗'}</a>`).join('')}
          </div>
        </section>
      </div>
    `;

    const saveBtn = panel.querySelector('#wl-save-note');
    const noteInput = panel.querySelector('#wl-note-input');
    const noteStatus = panel.querySelector('#wl-note-status');
    saveBtn?.addEventListener('click', () => {
      const val = noteInput.value.trim();
      if (val) notesMap[key] = val;
      else delete notesMap[key];
      saveJson(NOTES_KEY, notesMap);
      if (noteStatus) noteStatus.textContent = 'บันทึกโน้ตแล้ว';
    });

    panel.querySelectorAll('[data-chart-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-chart-mode');
        if (mode && mode !== chartMode) {
          chartMode = mode;
          renderDetailPanel();
        }
      });
    });

    panel.querySelectorAll('[data-tv-tf]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tf = btn.getAttribute('data-tv-tf');
        if (tf && tf !== tvInterval) {
          tvInterval = tf;
          renderDetailPanel();
        }
      });
    });

    if (chartMode === 'tv') {
      mountTradingViewChart(asset);
    } else if (typeof window !== 'undefined' && window.MarketCharts && typeof window.MarketCharts.mountPriceChart === 'function') {
      const host = panel.querySelector('#wl-pro-chart');
      if (host) {
        const cur = asset.currency || (asset.market === 'Thai' ? 'THB' : 'USD');
        window.MarketCharts.mountPriceChart(host, {
          points: asset.returnHistory,
          symbol: asset.symbol,
          currency: cur,
          high20: asset.high20,
          atrStop: asset.suggestedStop,
          height: 320,
        });
      }
    }
  }

  function renderAll() {
    renderWatchlistSidebar();
    renderDetailPanel();
  }

  function initSearch() {
    const input = document.querySelector('#wl-search');
    const dropdown = document.querySelector('#wl-search-results');
    if (!input || !dropdown) return;

    function updateDropdown() {
      const matches = searchCatalog(allAssets, input.value, 10);
      if (!matches.length) {
        dropdown.innerHTML = input.value.trim() ? '<div class="wl-search-empty">ไม่พบสินทรัพย์ที่ค้นหา</div>' : '';
        dropdown.hidden = !input.value.trim();
        return;
      }
      dropdown.hidden = false;
      dropdown.innerHTML = matches.map((a) => {
        const k = getAssetKey(a);
        const watched = watchlist.has(k);
        const t = getScoreTier(a.score);
        return `<div class="wl-search-row">
          <button type="button" class="wl-search-pick" data-select="${esc(k)}">
            <b>${esc(a.symbol)}</b>
            <span class="wl-search-name">${esc(a.name || '')}</span>
            <span class="market-badge ${esc(a.market.toLowerCase())}">${marketLabelOf(a.market)}</span>
            <span class="wl-mini-score score-${t.tier}">${t.score} pts</span>
          </button>
          <button type="button" class="wl-add-btn${watched ? ' watched' : ''}" data-toggle="${esc(k)}">${watched ? '★ แล้ว' : '+ ติดตาม'}</button>
        </div>`;
      }).join('');
    }

    input.addEventListener('input', updateDropdown);
    dropdown.addEventListener('click', (e) => {
      const toggleBtn = e.target.closest('[data-toggle]');
      if (toggleBtn) {
        const k = toggleBtn.dataset.toggle;
        toggleWatch(k);
        if (!selectedKey) selectAsset(k);
        updateDropdown();
        return;
      }
      const pickBtn = e.target.closest('[data-select]');
      if (pickBtn) {
        selectAsset(pickBtn.dataset.select);
        input.value = '';
        dropdown.hidden = true;
      }
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.wl-search-wrap')) dropdown.hidden = true;
    });
  }

  async function loadData() {
    const status = document.querySelector('#wl-sync-status');
    try {
      const [stocksRes, cryptoRes] = await Promise.allSettled([
        fetch(`data/stocks.json?updated=${Date.now()}`, { cache: 'no-store' }),
        fetch(`data/crypto.json?updated=${Date.now()}`, { cache: 'no-store' }),
      ]);
      const combined = [];
      for (const res of [stocksRes, cryptoRes]) {
        if (res.status === 'fulfilled' && res.value.ok) {
          const snap = await res.value.json();
          for (const a of (snap.assets || [])) {
            combined.push({ ...a, snapshotAt: snap.generatedAt });
          }
        }
      }
      allAssets = combined;
      assetByKey = new Map(allAssets.map((a) => [getAssetKey(a), a]));

      const params = new URLSearchParams(window.location.search);
      const paramAsset = params.get('asset');
      if (paramAsset && assetByKey.has(paramAsset)) {
        selectedKey = paramAsset;
      } else if (watchlist.size) {
        const firstWatched = getWatchedAssets()[0];
        if (firstWatched) selectedKey = getAssetKey(firstWatched);
      } else if (allAssets.length) {
        const top = [...allAssets].sort((a, b) => (b.score || 0) - (a.score || 0))[0];
        if (top) selectedKey = getAssetKey(top);
      }
      if (status) status.textContent = `โหลดข้อมูลครบ ${allAssets.length} สินทรัพย์ (หุ้นไทย · หุ้นสหรัฐ · คริปโท)`;
    } catch {
      if (status) status.textContent = 'ไม่สามารถโหลดข้อมูลตลาดได้ในขณะนี้';
    }
    renderAll();
  }

  document.querySelector('#watchlist-items')?.addEventListener('click', (e) => {
    const toggleBtn = e.target.closest('[data-toggle]');
    if (toggleBtn) {
      e.stopPropagation();
      toggleWatch(toggleBtn.dataset.toggle);
      return;
    }
    const sel = e.target.closest('[data-select]');
    if (sel) selectAsset(sel.dataset.select);
  });

  document.querySelector('#watchlist-detail')?.addEventListener('click', (e) => {
    const toggleBtn = e.target.closest('[data-toggle]');
    if (toggleBtn) toggleWatch(toggleBtn.dataset.toggle);
  });

  document.querySelectorAll('.wl-filter-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.wl-filter-pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      marketFilter = btn.dataset.market;
      renderWatchlistSidebar();
    });
  });

  document.querySelector('#wl-sort')?.addEventListener('change', (e) => {
    sortMode = e.target.value;
    renderWatchlistSidebar();
  });

  document.querySelector('#wl-export')?.addEventListener('click', async () => {
    const payload = JSON.stringify({ watchlist: [...watchlist] });
    const msg = document.querySelector('#wl-export-msg');
    try {
      await navigator.clipboard.writeText(payload);
      if (msg) msg.textContent = 'คัดลอก JSON สำหรับ LINE แล้ว';
    } catch {
      if (msg) msg.textContent = payload;
    }
  });

  initSearch();
  loadData();
}
