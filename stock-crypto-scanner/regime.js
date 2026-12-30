/* MarketScope Pro — Market Regime & Breadth Analytics */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MarketRegime = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const SECTOR_TH = {
    Technology: 'เทคโนโลยี',
    'Financial Services': 'การเงินและธนาคาร',
    Industrials: 'อุตสาหกรรม',
    'Consumer Cyclical': 'สินค้าฟุ่มเฟือย',
    Healthcare: 'การแพทย์และสุขภาพ',
    'Consumer Defensive': 'สินค้าจำเป็น',
    Utilities: 'สาธารณูปโภค',
    Energy: 'พลังงาน',
    'Communication Services': 'สื่อสารและโทรคมนาคม',
    'Real Estate': 'อสังหาริมทรัพย์',
    'Basic Materials': 'วัสดุก่อสร้างและเหมืองแร่',
    'ETF / DR / Other': 'ETF / DR / อื่นๆ',
  };

  function classifyRegime(score) {
    const s = Math.max(0, Math.min(100, Number(score) || 0));
    if (s < 25) {
      return {
        key: 'extreme-fear',
        label: 'Extreme Fear · โซนตื่นตระหนก',
        shortLabel: 'Extreme Fear',
        color: '#38bdf8',
        bg: 'rgba(56, 189, 248, 0.14)',
        action: 'โซนสะสมของถูกเชิงโครงสร้าง · เหมาะกับทยอย DCA เน้นสินทรัพย์พื้นฐานแกร่ง/Deep Value แต่ยังไม่ต้องรีบ All-in',
      };
    }
    if (s < 43) {
      return {
        key: 'bearish',
        label: 'Bearish · ตลาดอ่อนแรง (Defensive)',
        shortLabel: 'Bearish',
        color: '#fb7185',
        bg: 'rgba(251, 113, 133, 0.14)',
        action: 'เน้นตั้งรับและถือเงินสดบางส่วน · หลีกเลี่ยงการไล่ราคา คัดเฉพาะสินทรัพย์ที่เข้าโซน DCA หรือ RS แข็งกว่าตลาดชัดเจน',
      };
    }
    if (s < 59) {
      return {
        key: 'neutral',
        label: 'Neutral · แกว่งตัวเลือกเล่นรายตัว',
        shortLabel: 'Neutral',
        color: '#f59e0b',
        bg: 'rgba(245, 158, 11, 0.14)',
        action: 'ตลาดไร้ทิศทางชัดเจน · เน้น Selective Buy เฉพาะหมวดที่เงินไหลเข้า (Sector RS บวก) หรือหุ้นต้นรอบ (Early Cycle)',
      };
    }
    if (s < 75) {
      return {
        key: 'bullish',
        label: 'Bullish · ตลาดขาขึ้น (Risk-On)',
        shortLabel: 'Bullish',
        color: '#34d399',
        bg: 'rgba(52, 211, 153, 0.14)',
        action: 'โครงสร้างตลาดแข็งแกร่ง · เหมาะกับถือรันเทรนด์และเก็งกำไร Breakout ตามโมเมนตัม วาง Stop-Loss ตาม ATR',
      };
    }
    return {
      key: 'overheated',
      label: 'Overheated · ตลาดร้อนแรงมาก',
      shortLabel: 'Overheated',
      color: '#a8f05f',
      bg: 'rgba(168, 240, 95, 0.16)',
      action: 'สินทรัพย์ส่วนใหญ่ยืดตัวสูง · ระวังแรงขายทำกำไร ลดการไล่ซื้อ ทยอยแบ่งล็อกกำไรและเลื่อน Trailing Stop',
    };
  }

  function computeMarketBreadth(assets) {
    const list = Array.isArray(assets) ? assets.filter((a) => a && Number.isFinite(Number(a.price)) && Number(a.price) > 0) : [];
    const total = list.length;
    if (!total) {
      return {
        total: 0,
        advancers: 0,
        decliners: 0,
        unchanged: 0,
        advPct: 0,
        decPct: 0,
        adRatio: 0,
        aboveEma20Pct: 0,
        aboveEma50Pct: 0,
        aboveEma200Pct: 0,
        avgRsi: null,
        avgChange: 0,
        rsiOversold: 0,
        rsiNeutral: 0,
        rsiOverbought: 0,
        zones: { 'deep-value': 0, accumulate: 0, fair: 0, overheated: 0 },
        earlyCycleCount: 0,
        regimeScore: 50,
        regime: classifyRegime(50),
      };
    }

    let advancers = 0;
    let decliners = 0;
    let unchanged = 0;
    let changeSum = 0;
    let changeCount = 0;

    let ema20Total = 0;
    let ema20Above = 0;
    let ema50Total = 0;
    let ema50Above = 0;
    let ema200Total = 0;
    let ema200Above = 0;

    let rsiSum = 0;
    let rsiCount = 0;
    let rsiOversold = 0;
    let rsiNeutral = 0;
    let rsiOverbought = 0;

    const zones = { 'deep-value': 0, accumulate: 0, fair: 0, overheated: 0 };
    let earlyCycleCount = 0;

    for (const a of list) {
      const price = Number(a.price);
      const chg = Number(a.change);
      if (Number.isFinite(chg)) {
        changeSum += chg;
        changeCount++;
        if (chg > 0.05) advancers++;
        else if (chg < -0.05) decliners++;
        else unchanged++;
      }

      if (Number.isFinite(Number(a.ema20)) && Number(a.ema20) > 0) {
        ema20Total++;
        if (price > Number(a.ema20)) ema20Above++;
      }
      if (Number.isFinite(Number(a.ema50)) && Number(a.ema50) > 0) {
        ema50Total++;
        if (price > Number(a.ema50)) ema50Above++;
      }
      if (Number.isFinite(Number(a.ema200)) && Number(a.ema200) > 0) {
        ema200Total++;
        if (price > Number(a.ema200)) ema200Above++;
      }

      const rsi = Number(a.rsi);
      if (Number.isFinite(rsi) && rsi > 0) {
        rsiSum += rsi;
        rsiCount++;
        if (rsi < 35) rsiOversold++;
        else if (rsi > 65) rsiOverbought++;
        else rsiNeutral++;
      }

      if (a.accumulationZone && Object.prototype.hasOwnProperty.call(zones, a.accumulationZone)) {
        zones[a.accumulationZone]++;
      }
      if (a.earlyCycle) earlyCycleCount++;
    }

    const advPct = changeCount ? (advancers / changeCount) * 100 : 50;
    const decPct = changeCount ? (decliners / changeCount) * 100 : 50;
    const adRatio = decliners > 0 ? advancers / decliners : advancers;
    const aboveEma20Pct = ema20Total ? (ema20Above / ema20Total) * 100 : 50;
    const aboveEma50Pct = ema50Total ? (ema50Above / ema50Total) * 100 : 50;
    const aboveEma200Pct = ema200Total ? (ema200Above / ema200Total) * 100 : 50;
    const avgRsi = rsiCount ? rsiSum / rsiCount : null;
    const avgChange = changeCount ? changeSum / changeCount : 0;

    // Normalize Avg RSI (25..75 -> 0..100)
    const rsiNorm = avgRsi !== null ? Math.max(0, Math.min(100, ((avgRsi - 25) / 50) * 100)) : 50;
    const regimeScore = Math.round(
      aboveEma200Pct * 0.35 +
      aboveEma50Pct * 0.25 +
      advPct * 0.20 +
      rsiNorm * 0.20
    );

    return {
      total,
      advancers,
      decliners,
      unchanged,
      advPct,
      decPct,
      adRatio,
      aboveEma20Pct,
      aboveEma50Pct,
      aboveEma200Pct,
      avgRsi,
      avgChange,
      rsiOversold,
      rsiNeutral,
      rsiOverbought,
      zones,
      earlyCycleCount,
      regimeScore,
      regime: classifyRegime(regimeScore),
    };
  }

  function computeSectorHeatmap(stockAssets, options = {}) {
    const marketFilter = options.market || 'All';
    const sortBy = options.sortBy || 'rs20';
    const filtered = (Array.isArray(stockAssets) ? stockAssets : []).filter((a) => {
      if (!a || !Number.isFinite(Number(a.price)) || Number(a.price) <= 0) return false;
      if (marketFilter !== 'All' && a.market !== marketFilter) return false;
      return true;
    });

    const groups = new Map();
    for (const a of filtered) {
      const rawSec = String(a.sector || '').trim();
      const sec = rawSec && rawSec.toLowerCase() !== 'unknown' ? rawSec : 'ETF / DR / Other';
      if (!groups.has(sec)) groups.set(sec, []);
      groups.get(sec).push(a);
    }

    const rows = [];
    for (const [sector, items] of groups.entries()) {
      const breadth = computeMarketBreadth(items);
      const rsVals = items.map((x) => Number(x.relativeStrength20)).filter(Number.isFinite);
      const avgRs20 = rsVals.length ? rsVals.reduce((s, v) => s + v, 0) / rsVals.length : null;
      const topLeaders = [...items]
        .sort((a, b) => (Number(b.relativeStrength20) || -999) - (Number(a.relativeStrength20) || -999) || (Number(b.change) || -999) - (Number(a.change) || -999))
        .slice(0, 3)
        .map((x) => ({
          symbol: x.symbol,
          market: x.market,
          change: Number(x.change),
          rs20: Number(x.relativeStrength20),
        }));

      rows.push({
        sector,
        sectorTh: SECTOR_TH[sector] || sector,
        count: items.length,
        avgChange: breadth.avgChange,
        avgRs20,
        aboveEma50Pct: breadth.aboveEma50Pct,
        aboveEma200Pct: breadth.aboveEma200Pct,
        avgRsi: breadth.avgRsi,
        advPct: breadth.advPct,
        topLeaders,
      });
    }

    rows.sort((a, b) => {
      if (sortBy === 'change') return (b.avgChange ?? -999) - (a.avgChange ?? -999);
      if (sortBy === 'ema50') return b.aboveEma50Pct - a.aboveEma50Pct;
      if (sortBy === 'rsi') return (b.avgRsi ?? -999) - (a.avgRsi ?? -999);
      return (b.avgRs20 ?? -999) - (a.avgRs20 ?? -999) || (b.avgChange ?? -999) - (a.avgChange ?? -999);
    });

    return rows;
  }

  function pickTopOpportunities(assets) {
    const valid = (Array.isArray(assets) ? assets : []).filter((a) => a && Number.isFinite(Number(a.price)) && Number(a.price) > 0);
    const momentum = [...valid]
      .filter((a) => Number.isFinite(Number(a.relativeStrength20)) || Number.isFinite(Number(a.score)))
      .sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0) || (Number(b.relativeStrength20) || -999) - (Number(a.relativeStrength20) || -999))
      .slice(0, 6);

    const deepValue = [...valid]
      .filter((a) => a.accumulationZone === 'deep-value' || a.accumulationZone === 'accumulate')
      .sort((a, b) => (Number(b.accumulationScore) || 0) - (Number(a.accumulationScore) || 0))
      .slice(0, 6);

    return { momentum, deepValue };
  }

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmtPct = (n, digits = 1) => Number.isFinite(n) ? `${n >= 0 ? '+' : ''}${n.toFixed(digits)}%` : '—';
    const fmtNum = (n, digits = 1) => Number.isFinite(n) ? n.toFixed(digits) : '—';

    let stockAssets = [];
    let cryptoAssets = [];
    let etfData = null;
    let fearGreed = null;
    let activeMarket = 'All';
    let sectorMarket = 'All';
    let sectorSort = 'rs20';

    function drawGauge(canvas, score, color) {
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const w = 240;
      const h = 136;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const cx = w / 2;
      const cy = 114;
      const r = 88;
      const start = Math.PI;
      const end = Math.PI * 2;

      // Track segments (Fear -> Bearish -> Neutral -> Bullish -> Overheated)
      const segments = [
        [0, 0.25, '#38bdf8'],
        [0.25, 0.43, '#fb7185'],
        [0.43, 0.59, '#f59e0b'],
        [0.59, 0.75, '#34d399'],
        [0.75, 1.0, '#a8f05f'],
      ];
      ctx.lineWidth = 14;
      ctx.lineCap = 'butt';
      for (const [a, b, col] of segments) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, start + a * Math.PI, start + b * Math.PI - 0.025);
        ctx.strokeStyle = col;
        ctx.globalAlpha = 0.24;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // Active arc up to score
      const clamped = Math.max(0, Math.min(100, Number(score) || 0));
      const angle = start + (clamped / 100) * Math.PI;
      ctx.beginPath();
      ctx.arc(cx, cy, r, start, angle);
      ctx.strokeStyle = color;
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Needle dot
      const nx = cx + Math.cos(angle) * r;
      const ny = cy + Math.sin(angle) * r;
      ctx.beginPath();
      ctx.arc(nx, ny, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#070b12';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#f8fafc';
      ctx.stroke();

      // Center numeric score
      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 34px "JetBrains Mono", Manrope, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(clamped), cx, cy - 22);

      ctx.fillStyle = '#8b9bb0';
      ctx.font = '600 10px Manrope, sans-serif';
      ctx.fillText('REGIME SCORE / 100', cx, cy + 4);
    }

    function getFilteredAssets() {
      if (activeMarket === 'US') return stockAssets.filter((a) => a.market === 'US');
      if (activeMarket === 'Thai') return stockAssets.filter((a) => a.market === 'Thai');
      if (activeMarket === 'Crypto') return cryptoAssets;
      return [...stockAssets, ...cryptoAssets];
    }

    function renderHeroRegime(breadth) {
      const reg = breadth.regime;
      const badgeEl = document.querySelector('#regime-badge');
      const titleEl = document.querySelector('#regime-verdict');
      const actionEl = document.querySelector('#regime-action');
      const metaEl = document.querySelector('#regime-sample-meta');
      if (badgeEl) {
        badgeEl.textContent = reg.shortLabel.toUpperCase();
        badgeEl.style.color = reg.color;
        badgeEl.style.background = reg.bg;
        badgeEl.style.borderColor = reg.color + '55';
      }
      if (titleEl) {
        titleEl.textContent = reg.label;
        titleEl.style.color = reg.color;
      }
      if (actionEl) actionEl.textContent = reg.action;
      if (metaEl) {
        metaEl.textContent = `คำนวณจาก ${breadth.total} สินทรัพย์ · เฉลี่ยเปลี่ยนแปลง ${fmtPct(breadth.avgChange, 2)} · Avg RSI ${fmtNum(breadth.avgRsi, 1)} · ต้นรอบ ${breadth.earlyCycleCount} ตัว`;
      }
      drawGauge(document.querySelector('#regime-gauge'), breadth.regimeScore, reg.color);

      // External sentiment pills (Fear & Greed + Crypto ETF 5D)
      const pillsEl = document.querySelector('#regime-external-pills');
      if (pillsEl) {
        const pills = [];
        if (fearGreed && Number.isFinite(Number(fearGreed.value))) {
          const v = Number(fearGreed.value);
          const tone = v < 30 ? 'down' : v > 65 ? 'up' : 'neutral';
          pills.push(`<span class="rg-ext-pill ${tone}">Crypto Fear &amp; Greed: <b>${v} (${esc(fearGreed.value_classification)})</b></span>`);
        }
        const btcFlow5d = etfData?.assets?.BTC?.flows?.flow5d;
        if (Number.isFinite(btcFlow5d)) {
          const tone = btcFlow5d >= 0 ? 'up' : 'down';
          pills.push(`<a class="rg-ext-pill ${tone}" href="calendar.html?view=etf">BTC ETF 5D Flow: <b>${btcFlow5d >= 0 ? '+' : '-'}$${Math.abs(btcFlow5d).toFixed(1)}M</b> ↗</a>`);
        }
        pillsEl.innerHTML = pills.join('');
      }
    }

    function renderCrossMarketCards() {
      const host = document.querySelector('#cross-market-grid');
      if (!host) return;
      const buckets = [
        { key: 'US', label: 'US Stock & ETF', sub: 'NYSE · NASDAQ', list: stockAssets.filter((a) => a.market === 'US') },
        { key: 'Thai', label: 'TH Stock & DR', sub: 'SET100 · ETF/DR', list: stockAssets.filter((a) => a.market === 'Thai') },
        { key: 'Crypto', label: 'Crypto Top 150', sub: 'Global 24/7', list: cryptoAssets },
      ];
      host.innerHTML = buckets.map((b) => {
        const m = computeMarketBreadth(b.list);
        const reg = m.regime;
        const dcaPct = m.total ? (((m.zones['deep-value'] + m.zones.accumulate) / m.total) * 100) : 0;
        return `<article class="rg-mkt-card${activeMarket === b.key ? ' active' : ''}" data-pick-market="${b.key}">
          <div class="rg-mkt-top">
            <div><b>${b.label}</b><small>${b.sub} · ${m.total} ตัว</small></div>
            <span class="rg-pill" style="color:${reg.color};background:${reg.bg}">${reg.shortLabel} · ${m.regimeScore}</span>
          </div>
          <div class="rg-mkt-metrics">
            <div><small>&gt; EMA200</small><b>${m.aboveEma200Pct.toFixed(0)}%</b></div>
            <div><small>&gt; EMA50</small><b>${m.aboveEma50Pct.toFixed(0)}%</b></div>
            <div><small>Avg RSI</small><b>${fmtNum(m.avgRsi, 1)}</b></div>
            <div><small>โซน DCA</small><b class="change-up">${dcaPct.toFixed(0)}%</b></div>
          </div>
          <div class="rg-ad-bar" title="ขึ้น ${m.advancers} / ลง ${m.decliners}">
            <span class="up" style="width:${m.advPct.toFixed(1)}%"></span>
            <span class="down" style="width:${m.decPct.toFixed(1)}%"></span>
          </div>
          <div class="rg-ad-legend">
            <span class="change-up">ขึ้น ${m.advancers} (${m.advPct.toFixed(0)}%)</span>
            <span class="change-down">ลง ${m.decliners} (${m.decPct.toFixed(0)}%)</span>
          </div>
        </article>`;
      }).join('');

      host.querySelectorAll('[data-pick-market]').forEach((el) => {
        el.addEventListener('click', () => {
          const mk = el.dataset.pickMarket;
          activeMarket = activeMarket === mk ? 'All' : mk;
          syncFilterButtons();
          renderAll();
        });
      });
    }

    function renderBreadthDetails(breadth) {
      const metersEl = document.querySelector('#breadth-meters');
      if (metersEl) {
        const meterRow = (label, pct, color, detail) => `
          <div class="rg-meter">
            <div class="rg-meter-head"><span>${label}</span><b>${pct.toFixed(1)}% <small>${detail}</small></b></div>
            <div class="rg-meter-track"><span style="width:${Math.min(100, Math.max(0, pct)).toFixed(1)}%;background:${color}"></span></div>
          </div>`;
        const rsiTotal = Math.max(1, breadth.rsiOversold + breadth.rsiNeutral + breadth.rsiOverbought);
        const osPct = (breadth.rsiOversold / rsiTotal) * 100;
        const neuPct = (breadth.rsiNeutral / rsiTotal) * 100;
        const obPct = (breadth.rsiOverbought / rsiTotal) * 100;

        metersEl.innerHTML = `
          ${meterRow('ราคาเหนือ EMA 20 (เทรนด์ระยะสั้น)', breadth.aboveEma20Pct, '#38bdf8', '')}
          ${meterRow('ราคาเหนือ EMA 50 (เทรนด์ระยะกลาง)', breadth.aboveEma50Pct, '#34d399', '')}
          ${meterRow('ราคาเหนือ EMA 200 (เทรนด์ระยะยาว)', breadth.aboveEma200Pct, '#a8f05f', '')}
          ${meterRow('สัดส่วนสินทรัพย์ปรับตัวขึ้น (Advancers)', breadth.advPct, breadth.advPct >= 50 ? '#34d399' : '#fb7185', `A/D ${breadth.adRatio.toFixed(2)}×`)}
          <div class="rg-rsi-dist">
            <div class="rg-meter-head"><span>การกระจายตัวของ RSI (14)</span><b>เฉลี่ย ${fmtNum(breadth.avgRsi, 1)}</b></div>
            <div class="rg-stacked-bar">
              <span class="os" style="width:${osPct.toFixed(1)}%" title="Oversold (<35): ${breadth.rsiOversold}"></span>
              <span class="neu" style="width:${neuPct.toFixed(1)}%" title="Neutral (35–65): ${breadth.rsiNeutral}"></span>
              <span class="ob" style="width:${obPct.toFixed(1)}%" title="Overbought (>65): ${breadth.rsiOverbought}"></span>
            </div>
            <div class="rg-stacked-legend">
              <span><i class="dot os"></i>Oversold &lt;35: <b>${breadth.rsiOversold}</b> (${osPct.toFixed(0)}%)</span>
              <span><i class="dot neu"></i>กลาง 35–65: <b>${breadth.rsiNeutral}</b> (${neuPct.toFixed(0)}%)</span>
              <span><i class="dot ob"></i>ร้อนแรง &gt;65: <b>${breadth.rsiOverbought}</b> (${obPct.toFixed(0)}%)</span>
            </div>
          </div>`;
      }

      const zonesEl = document.querySelector('#zone-breakdown');
      if (zonesEl) {
        const zTotal = Math.max(1, Object.values(breadth.zones).reduce((s, v) => s + v, 0));
        const defs = [
          ['deep-value', 'Deep Value · ถูกมาก', '#38bdf8', 'เน้นสะสมไม้ใหญ่ (1.35×)'],
          ['accumulate', 'Accumulate · น่าสะสม', '#34d399', 'ทยอยสะสมตามแผน (1.15×)'],
          ['fair', 'Fair · ราคากลาง', '#f59e0b', 'ถือ/DCA ปกติ (1.0×)'],
          ['overheated', 'Overheated · ร้อนแรง', '#fb7185', 'ชะลอซื้อ/แบ่งขาย (0.6×)'],
        ];
        zonesEl.innerHTML = defs.map(([k, label, col, hint]) => {
          const count = breadth.zones[k] || 0;
          const pct = (count / zTotal) * 100;
          return `<div class="rg-zone-row">
            <div class="rg-zone-top">
              <span><i class="rg-dot" style="background:${col}"></i><b>${label}</b> <small>${hint}</small></span>
              <b class="rg-mono">${count} ตัว (${pct.toFixed(0)}%)</b>
            </div>
            <div class="rg-meter-track"><span style="width:${pct.toFixed(1)}%;background:${col}"></span></div>
          </div>`;
        }).join('') + `<div class="rg-zone-cta"><a class="refresh-btn" href="index.html#screener">เปิดคัดกรองโซนสะสมใน Screener ↗</a></div>`;
      }
    }

    function renderSectorHeatmap() {
      const host = document.querySelector('#sector-heatmap-grid');
      if (!host) return;
      const rows = computeSectorHeatmap(stockAssets, { market: sectorMarket, sortBy: sectorSort });
      if (!rows.length) {
        host.innerHTML = '<div class="mc-empty">กำลังโหลดข้อมูลหมวดอุตสาหกรรม...</div>';
        return;
      }

      host.innerHTML = rows.map((r) => {
        const rs = r.avgRs20;
        const heatScore = Number.isFinite(rs) ? rs : r.avgChange * 2;
        let bg = 'rgba(15, 23, 36, 0.85)';
        let border = 'rgba(148, 163, 184, 0.16)';
        if (heatScore >= 4) {
          bg = 'linear-gradient(160deg, rgba(16, 185, 129, 0.24), rgba(15, 23, 36, 0.92))';
          border = 'rgba(52, 211, 153, 0.42)';
        } else if (heatScore >= 1) {
          bg = 'linear-gradient(160deg, rgba(52, 211, 153, 0.13), rgba(15, 23, 36, 0.92))';
          border = 'rgba(52, 211, 153, 0.24)';
        } else if (heatScore <= -4) {
          bg = 'linear-gradient(160deg, rgba(244, 63, 94, 0.22), rgba(15, 23, 36, 0.92))';
          border = 'rgba(251, 113, 133, 0.42)';
        } else if (heatScore <= -1) {
          bg = 'linear-gradient(160deg, rgba(251, 113, 133, 0.12), rgba(15, 23, 36, 0.92))';
          border = 'rgba(251, 113, 133, 0.24)';
        }

        const leadersHtml = r.topLeaders.map((l) => {
          const url = `watchlist.html?asset=${encodeURIComponent(`${l.market}:${l.symbol}`)}`;
          const cls = (l.change || 0) >= 0 ? 'change-up' : 'change-down';
          return `<a class="rg-sec-chip" href="${url}"><span>${esc(l.symbol)}</span> <b class="${cls}">${fmtPct(l.change, 1)}</b></a>`;
        }).join('');

        return `<article class="rg-sec-tile" style="background:${bg};border-color:${border}">
          <div class="rg-sec-head">
            <div><b>${esc(r.sectorTh)}</b><small>${esc(r.sector)} · ${r.count} ตัว</small></div>
            <span class="rg-mono ${(r.avgChange || 0) >= 0 ? 'change-up' : 'change-down'}">${fmtPct(r.avgChange, 2)}</span>
          </div>
          <div class="rg-sec-stats">
            <span>RS20: <b class="${(rs || 0) >= 0 ? 'change-up' : 'change-down'}">${Number.isFinite(rs) ? `${rs >= 0 ? '+' : ''}${rs.toFixed(1)} pp` : '—'}</b></span>
            <span>&gt;EMA50: <b>${r.aboveEma50Pct.toFixed(0)}%</b></span>
            <span>RSI: <b>${fmtNum(r.avgRsi, 1)}</b></span>
          </div>
          <div class="rg-sec-leaders">${leadersHtml}</div>
        </article>`;
      }).join('');
    }

    function renderOpportunities(list) {
      const { momentum, deepValue } = pickTopOpportunities(list);
      const renderList = (elId, items, kind) => {
        const el = document.querySelector(elId);
        if (!el) return;
        if (!items.length) {
          el.innerHTML = '<p class="rg-muted">ไม่พบรายการที่เข้าเกณฑ์ในตลาดนี้</p>';
          return;
        }
        el.innerHTML = items.map((a) => {
          const url = `watchlist.html?asset=${encodeURIComponent(`${a.market}:${a.symbol}`)}`;
          const badge = kind === 'momentum'
            ? `Score ${a.score ?? 0} · RS20 ${Number.isFinite(a.relativeStrength20) ? (a.relativeStrength20 >= 0 ? '+' : '') + a.relativeStrength20.toFixed(1) : '—'}`
            : `DCA ${a.accumulationScore ?? 0} · ${esc(a.accumulationLabel || 'โซนสะสม')}`;
          return `<a class="rg-opp-row" href="${url}">
            <div><b>${esc(a.symbol)}</b> <span class="market-badge ${a.market === 'Crypto' ? 'crypto' : a.market === 'Thai' ? 'thai' : 'us'}">${esc(a.market)}</span><small>${esc(a.name || '')}</small></div>
            <div class="rg-opp-right">
              <b class="rg-mono ${(a.change || 0) >= 0 ? 'change-up' : 'change-down'}">${fmtPct(Number(a.change), 2)}</b>
              <small>${badge}</small>
            </div>
          </a>`;
        }).join('');
      };
      renderList('#top-momentum-list', momentum, 'momentum');
      renderList('#top-dca-list', deepValue, 'dca');
    }

    function syncFilterButtons() {
      document.querySelectorAll('[data-rg-market]').forEach((btn) => {
        const active = btn.dataset.rgMarket === activeMarket;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', String(active));
      });
    }

    function renderAll() {
      const list = getFilteredAssets();
      const breadth = computeMarketBreadth(list);
      renderHeroRegime(breadth);
      renderCrossMarketCards();
      renderBreadthDetails(breadth);
      renderSectorHeatmap();
      renderOpportunities(list);
    }

    async function loadData() {
      const statusEl = document.querySelector('#regime-updated');
      if (statusEl) statusEl.textContent = 'กำลังโหลดข้อมูลตลาด...';
      const ts = Date.now();
      const [stocksRes, cryptoRes, etfRes, fngRes] = await Promise.allSettled([
        fetch(`data/stocks.json?updated=${ts}`, { cache: 'no-store' }).then((r) => r.ok ? r.json() : null),
        fetch(`data/crypto.json?updated=${ts}`, { cache: 'no-store' }).then((r) => r.ok ? r.json() : null),
        fetch(`data/etf_flows.json?updated=${ts}`, { cache: 'no-store' }).then((r) => r.ok ? r.json() : null),
        fetch('https://api.alternative.me/fng/?limit=1', { cache: 'no-store' }).then((r) => r.ok ? r.json() : null),
      ]);

      if (stocksRes.status === 'fulfilled' && Array.isArray(stocksRes.value?.assets)) {
        stockAssets = stocksRes.value.assets;
      }
      if (cryptoRes.status === 'fulfilled' && Array.isArray(cryptoRes.value?.assets)) {
        cryptoAssets = cryptoRes.value.assets;
      }
      if (etfRes.status === 'fulfilled' && etfRes.value) {
        etfData = etfRes.value;
      }
      if (fngRes.status === 'fulfilled' && Array.isArray(fngRes.value?.data) && fngRes.value.data[0]) {
        fearGreed = fngRes.value.data[0];
      }

      if (statusEl) {
        const genAt = stocksRes.value?.generatedAt || cryptoRes.value?.generatedAt;
        const formatted = genAt ? new Intl.DateTimeFormat('th-TH', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Bangkok' }).format(new Date(genAt)) : 'ล่าสุด';
        statusEl.textContent = `อัปเดต ${formatted} · รวม ${stockAssets.length + cryptoAssets.length} สินทรัพย์`;
      }
      renderAll();
    }

    document.querySelectorAll('[data-rg-market]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeMarket = btn.dataset.rgMarket || 'All';
        syncFilterButtons();
        renderAll();
      });
    });

    document.querySelectorAll('[data-sec-market]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sectorMarket = btn.dataset.secMarket || 'All';
        document.querySelectorAll('[data-sec-market]').forEach((b) => b.classList.toggle('active', b === btn));
        renderSectorHeatmap();
      });
    });

    document.querySelector('#sector-sort')?.addEventListener('change', (e) => {
      sectorSort = e.target.value || 'rs20';
      renderSectorHeatmap();
    });

    document.querySelector('#regime-refresh')?.addEventListener('click', loadData);
    loadData();
  }

  return {
    classifyRegime,
    computeMarketBreadth,
    computeSectorHeatmap,
    pickTopOpportunities,
  };
});
