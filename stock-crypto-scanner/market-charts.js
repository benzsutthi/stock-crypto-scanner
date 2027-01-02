/* MarketScope Pro — Realistic Interactive Financial Chart Engine (High-DPI HTML5 Canvas) */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MarketCharts = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const COLORS = {
    bg: '#0b111b',
    grid: 'rgba(148, 163, 184, 0.09)',
    gridStrong: 'rgba(148, 163, 184, 0.18)',
    axisText: '#7f8ea3',
    crosshair: 'rgba(226, 232, 240, 0.38)',
    up: '#34d399',
    upBright: '#a8f05f',
    upFillTop: 'rgba(52, 211, 153, 0.28)',
    upFillBot: 'rgba(52, 211, 153, 0.0)',
    down: '#fb7185',
    downFillTop: 'rgba(251, 113, 133, 0.26)',
    downFillBot: 'rgba(251, 113, 133, 0.0)',
    ema20: '#38bdf8',
    ema50: '#f59e0b',
    high20: '#a8f05f',
    stop: '#fb7185',
    cumLine: '#38bdf8',
    refLine: 'rgba(148, 163, 184, 0.45)',
    pillBg: '#1e293b',
    pillText: '#f8fafc',
  };

  function computeEmaSeries(values, period) {
    if (!Array.isArray(values) || !values.length || period < 1) return [];
    const k = 2 / (period + 1);
    const out = new Array(values.length).fill(null);
    let ema = null;
    for (let i = 0; i < values.length; i++) {
      const v = Number(values[i]);
      if (!Number.isFinite(v) || v <= 0) {
        out[i] = ema;
        continue;
      }
      ema = ema === null ? v : v * k + ema * (1 - k);
      out[i] = ema;
    }
    return out;
  }

  function synthesizeCandles(points) {
    if (!Array.isArray(points) || !points.length) return [];
    const clean = points
      .map((p) => {
        const close = Number(p?.close ?? p?.value);
        if (!Number.isFinite(close) || close <= 0) return null;
        const open = Number(p?.open);
        const high = Number(p?.high);
        const low = Number(p?.low);
        const hasOhlc = Number.isFinite(open) && open > 0 && Number.isFinite(high) && high > 0 && Number.isFinite(low) && low > 0;
        return {
          date: String(p?.date || p?.time || ''),
          close,
          open: hasOhlc ? open : null,
          high: hasOhlc ? high : null,
          low: hasOhlc ? low : null,
          volume: Number.isFinite(Number(p?.volume)) ? Number(p.volume) : null,
          isSynthetic: !hasOhlc,
        };
      })
      .filter(Boolean);

    if (!clean.length) return [];

    // Estimate rolling absolute return for realistic wicks when OHLC is not in snapshot
    const absMoves = [];
    for (let i = 1; i < clean.length; i++) {
      absMoves.push(Math.abs(clean[i].close - clean[i - 1].close) / clean[i - 1].close);
    }
    const avgMove = absMoves.length
      ? Math.max(0.004, Math.min(0.04, absMoves.reduce((a, b) => a + b, 0) / absMoves.length))
      : 0.012;

    return clean.map((bar, idx) => {
      if (!bar.isSynthetic) return bar;
      const prevClose = idx > 0 ? clean[idx - 1].close : bar.close * (1 - avgMove * 0.25);
      const open = prevClose;
      const close = bar.close;
      const bodyTop = Math.max(open, close);
      const bodyBot = Math.min(open, close);
      // Deterministic micro-wick based on date/index so chart never jitters on redraw
      const seed = ((idx * 37 + 13) % 19) / 19;
      const wickScale = Math.max(Math.abs(close - open) * 0.45, close * avgMove * (0.35 + seed * 0.45));
      const high = bodyTop + wickScale * (0.6 + seed * 0.4);
      const low = Math.max(0.000001, bodyBot - wickScale * (0.5 + (1 - seed) * 0.4));
      return { ...bar, open, high, low };
    });
  }

  function niceTicks(minVal, maxVal, count = 5) {
    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return [];
    if (minVal === maxVal) {
      const pad = Math.abs(minVal) * 0.02 || 1;
      minVal -= pad;
      maxVal += pad;
    }
    const range = maxVal - minVal;
    const rawStep = range / Math.max(2, count - 1);
    const pow10 = Math.pow(10, Math.floor(Math.log10(rawStep)));
    const norm = rawStep / pow10;
    const stepFactor = norm <= 1.2 ? 1 : norm <= 2.5 ? 2 : norm <= 5 ? 5 : 10;
    const step = stepFactor * pow10;
    const start = Math.floor(minVal / step) * step;
    const ticks = [];
    for (let v = start; v <= maxVal + step * 0.5 && ticks.length < count + 3; v += step) {
      if (v >= minVal - step * 0.05 && v <= maxVal + step * 0.05) {
        ticks.push(Number(v.toPrecision(10)));
      }
    }
    return ticks.length >= 2 ? ticks : [minVal, (minVal + maxVal) / 2, maxVal];
  }

  function formatPrice(value, currency = '') {
    if (!Number.isFinite(value)) return '—';
    const abs = Math.abs(value);
    const digits = abs >= 1000 ? 0 : abs >= 10 ? 2 : abs >= 1 ? 2 : abs >= 0.01 ? 4 : 6;
    const formatted = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
    if (currency === 'THB') return `฿${formatted}`;
    if (currency === 'USD' || currency === 'USDT') return `$${formatted}`;
    return formatted;
  }

  function formatAxisPrice(value) {
    if (!Number.isFinite(value)) return '';
    const abs = Math.abs(value);
    if (abs >= 100000) return `${(value / 1000).toFixed(0)}k`;
    if (abs >= 10000) return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
    if (abs >= 100) return new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
    if (abs >= 1) return new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
    return value.toFixed(abs >= 0.01 ? 4 : 6);
  }

  function formatShortDate(dateStr) {
    if (!dateStr) return '';
    const s = String(dateStr);
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const m = Number(s.slice(5, 7)) - 1;
      const d = Number(s.slice(8, 10));
      return `${d} ${months[m] || ''}`;
    }
    const parsed = new Date(s);
    if (Number.isFinite(parsed.getTime())) {
      return new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }).format(parsed);
    }
    return s.slice(0, 10);
  }

  function formatSignedPct(val) {
    if (!Number.isFinite(val)) return '—';
    return `${val >= 0 ? '+' : ''}${val.toFixed(2)}%`;
  }

  function sliceRange(bars, rangeKey) {
    if (!Array.isArray(bars) || !bars.length) return [];
    if (rangeKey === '1M') return bars.slice(-22);
    if (rangeKey === '3M') return bars.slice(-65);
    if (rangeKey === '6M') return bars.slice(-130);
    return bars;
  }

  function setupCanvasDpr(canvas, width, height) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = Math.max(120, Math.round(width));
    const h = Math.max(60, Math.round(height));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function mountPriceChart(container, options = {}) {
    if (!container || typeof document === 'undefined') return null;
    const allBars = synthesizeCandles(options.points || []);
    if (allBars.length < 2) {
      container.innerHTML = '<div class="mc-empty">ยังไม่มีข้อมูลกราฟราคาย้อนหลังเพียงพอใน Snapshot</div>';
      return null;
    }

    const currency = options.currency || '';
    const symbol = options.symbol || '';
    const height = Number(options.height) || 300;
    const allCloses = allBars.map((b) => b.close);
    const fullEma20 = computeEmaSeries(allCloses, 20);
    const fullEma50 = computeEmaSeries(allCloses, 50);

    const state = {
      mode: options.defaultMode === 'candles' ? 'candles' : 'area',
      range: options.defaultRange || (allBars.length > 65 ? '3M' : 'ALL'),
      showEma20: options.showEma20 !== false,
      showEma50: options.showEma50 !== false,
      showLevels: options.showLevels !== false,
      hoverIdx: -1,
    };

    const ranges = [];
    if (allBars.length >= 25) ranges.push('1M');
    if (allBars.length >= 70) ranges.push('3M');
    if (allBars.length >= 135) ranges.push('6M');
    ranges.push('ALL');
    if (!ranges.includes(state.range)) state.range = 'ALL';

    const hasSynthetic = allBars.some((b) => b.isSynthetic);

    container.innerHTML = `
      <div class="mc-wrap">
        <div class="mc-topbar">
          <div class="mc-hud" data-mc-hud></div>
          <div class="mc-controls">
            <div class="mc-seg" role="group" aria-label="รูปแบบกราฟ">
              <button type="button" class="mc-btn${state.mode === 'area' ? ' active' : ''}" data-mc-mode="area">Area</button>
              <button type="button" class="mc-btn${state.mode === 'candles' ? ' active' : ''}" data-mc-mode="candles">Candles</button>
            </div>
            ${ranges.length > 1 ? `<div class="mc-seg" role="group" aria-label="ช่วงเวลา">${ranges.map((r) => `<button type="button" class="mc-btn${state.range === r ? ' active' : ''}" data-mc-range="${r}">${r}</button>`).join('')}</div>` : ''}
            <div class="mc-ind-toggles">
              <button type="button" class="mc-chip ema20${state.showEma20 ? ' active' : ''}" data-mc-toggle="ema20">EMA20</button>
              <button type="button" class="mc-chip ema50${state.showEma50 ? ' active' : ''}" data-mc-toggle="ema50">EMA50</button>
              ${Number.isFinite(options.high20) || Number.isFinite(options.atrStop) ? `<button type="button" class="mc-chip levels${state.showLevels ? ' active' : ''}" data-mc-toggle="levels">Levels</button>` : ''}
            </div>
          </div>
        </div>
        <div class="mc-canvas-box" style="height:${height}px">
          <canvas class="mc-canvas"></canvas>
        </div>
        <div class="mc-foot">
          <span data-mc-caption></span>
          <span>${hasSynthetic ? 'แท่งเทียนประมาณการจากราคาปิดรายวัน · ชี้/แตะบนกราฟเพื่อดูค่า' : 'ชี้หรือแตะลากบนกราฟเพื่อดูราคาแต่ละวัน'}</span>
        </div>
      </div>`;

    const canvas = container.querySelector('.mc-canvas');
    const box = container.querySelector('.mc-canvas-box');
    const hudEl = container.querySelector('[data-mc-hud]');
    const captionEl = container.querySelector('[data-mc-caption]');

    function getActiveSlice() {
      const sliced = sliceRange(allBars, state.range);
      const offset = allBars.length - sliced.length;
      return {
        bars: sliced,
        ema20: fullEma20.slice(offset),
        ema50: fullEma50.slice(offset),
      };
    }

    function updateHud(slice, idx) {
      const i = idx >= 0 && idx < slice.bars.length ? idx : slice.bars.length - 1;
      const bar = slice.bars[i];
      const first = slice.bars[0];
      const prev = i > 0 ? slice.bars[i - 1] : first;
      const dayPct = prev.close > 0 ? ((bar.close - prev.close) / prev.close) * 100 : 0;
      const periodPct = first.close > 0 ? ((bar.close - first.close) / first.close) * 100 : 0;
      const e20 = slice.ema20[i];
      const e50 = slice.ema50[i];
      const tone = dayPct >= 0 ? 'up' : 'down';
      const pTone = periodPct >= 0 ? 'up' : 'down';

      hudEl.innerHTML = `
        <span class="mc-hud-date">${bar.date || '—'}</span>
        <b class="mc-hud-price">${formatPrice(bar.close, currency)}</b>
        <span class="mc-hud-chg ${tone}">${formatSignedPct(dayPct)}</span>
        <span class="mc-hud-sep">·</span>
        <span class="mc-hud-period ${pTone}">ช่วง ${state.range}: ${formatSignedPct(periodPct)}</span>
        ${state.showEma20 && Number.isFinite(e20) ? `<span class="mc-hud-ind ema20">EMA20 ${formatAxisPrice(e20)}</span>` : ''}
        ${state.showEma50 && Number.isFinite(e50) ? `<span class="mc-hud-ind ema50">EMA50 ${formatAxisPrice(e50)}</span>` : ''}
      `;
      captionEl.textContent = `${symbol ? symbol + ' · ' : ''}${slice.bars.length} วันทำการ (${slice.bars[0].date} – ${slice.bars[slice.bars.length - 1].date})`;
    }

    function draw() {
      const rect = box.getBoundingClientRect();
      const width = rect.width || container.clientWidth || 640;
      const { ctx, w, h } = setupCanvasDpr(canvas, width, height);
      const slice = getActiveSlice();
      const { bars, ema20, ema50 } = slice;
      if (bars.length < 2) return;

      const padL = 12;
      const padR = 68;
      const padT = 14;
      const padB = 26;
      const plotW = Math.max(40, w - padL - padR);
      const plotH = Math.max(40, h - padT - padB);

      const vals = [];
      for (let i = 0; i < bars.length; i++) {
        vals.push(state.mode === 'candles' ? bars[i].high : bars[i].close);
        vals.push(state.mode === 'candles' ? bars[i].low : bars[i].close);
        if (state.showEma20 && Number.isFinite(ema20[i])) vals.push(ema20[i]);
        if (state.showEma50 && Number.isFinite(ema50[i])) vals.push(ema50[i]);
      }
      if (state.showLevels && Number.isFinite(options.high20)) vals.push(options.high20);
      if (state.showLevels && Number.isFinite(options.atrStop) && options.atrStop > 0) vals.push(options.atrStop);

      let minV = Math.min(...vals);
      let maxV = Math.max(...vals);
      const padV = (maxV - minV) * 0.08 || Math.abs(maxV) * 0.02 || 1;
      minV -= padV;
      maxV += padV;

      const xFor = (i) => padL + (i / (bars.length - 1)) * plotW;
      const yFor = (v) => padT + ((maxV - v) / (maxV - minV)) * plotH;

      ctx.clearRect(0, 0, w, h);

      // Horizontal price grid + right Y-axis labels
      const ticks = niceTicks(minV, maxV, 5);
      ctx.font = '600 10.5px "JetBrains Mono", Manrope, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      for (const t of ticks) {
        const y = Math.round(yFor(t)) + 0.5;
        if (y < padT - 4 || y > padT + plotH + 4) continue;
        ctx.strokeStyle = COLORS.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();

        ctx.fillStyle = COLORS.axisText;
        ctx.fillText(formatAxisPrice(t), padL + plotW + 8, y);
      }

      // Vertical date ticks
      const xTickCount = Math.min(5, Math.max(2, Math.floor(plotW / 115)));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (let k = 0; k < xTickCount; k++) {
        const idx = Math.round((k / (xTickCount - 1)) * (bars.length - 1));
        const x = xFor(idx);
        ctx.strokeStyle = COLORS.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(x) + 0.5, padT);
        ctx.lineTo(Math.round(x) + 0.5, padT + plotH);
        ctx.stroke();

        ctx.fillStyle = COLORS.axisText;
        ctx.fillText(formatShortDate(bars[idx].date), Math.max(padL + 20, Math.min(padL + plotW - 20, x)), padT + plotH + 7);
      }

      // Optional Reference Levels (20D High / ATR Stop)
      const drawRefLevel = (val, label, color) => {
        if (!Number.isFinite(val) || val < minV || val > maxV) return;
        const y = Math.round(yFor(val)) + 0.5;
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = color;
        ctx.font = '700 9.5px Manrope, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`${label} ${formatAxisPrice(val)}`, padL + 6, y - 3);
        ctx.restore();
      };
      if (state.showLevels) {
        if (Number.isFinite(options.high20)) drawRefLevel(options.high20, '20D HIGH', COLORS.high20);
        if (Number.isFinite(options.atrStop) && options.atrStop > 0) drawRefLevel(options.atrStop, 'ATR STOP', COLORS.stop);
      }

      const periodUp = bars[bars.length - 1].close >= bars[0].close;
      const lineColor = periodUp ? COLORS.up : COLORS.down;

      // Primary series: Area or Candles
      if (state.mode === 'area') {
        const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
        grad.addColorStop(0, periodUp ? COLORS.upFillTop : COLORS.downFillTop);
        grad.addColorStop(1, periodUp ? COLORS.upFillBot : COLORS.downFillBot);

        ctx.beginPath();
        ctx.moveTo(xFor(0), yFor(bars[0].close));
        for (let i = 1; i < bars.length; i++) {
          ctx.lineTo(xFor(i), yFor(bars[i].close));
        }
        ctx.lineTo(xFor(bars.length - 1), padT + plotH);
        ctx.lineTo(xFor(0), padT + plotH);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(xFor(0), yFor(bars[0].close));
        for (let i = 1; i < bars.length; i++) {
          ctx.lineTo(xFor(i), yFor(bars[i].close));
        }
        ctx.strokeStyle = lineColor;
        ctx.lineWidth = 2.2;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();
      } else {
        const step = plotW / Math.max(1, bars.length - 1);
        const bodyW = Math.max(2.2, Math.min(11, step * 0.62));
        for (let i = 0; i < bars.length; i++) {
          const b = bars[i];
          const x = xFor(i);
          const yOpen = yFor(b.open);
          const yClose = yFor(b.close);
          const yHigh = yFor(b.high);
          const yLow = yFor(b.low);
          const isUp = b.close >= b.open;
          const c = isUp ? COLORS.up : COLORS.down;

          ctx.strokeStyle = c;
          ctx.lineWidth = 1.15;
          ctx.beginPath();
          ctx.moveTo(Math.round(x) + 0.5, yHigh);
          ctx.lineTo(Math.round(x) + 0.5, yLow);
          ctx.stroke();

          const top = Math.min(yOpen, yClose);
          const bh = Math.max(1.5, Math.abs(yClose - yOpen));
          ctx.fillStyle = c;
          ctx.fillRect(x - bodyW / 2, top, bodyW, bh);
        }
      }

      // Moving average curves (EMA20 & EMA50)
      const drawCurve = (series, color) => {
        ctx.save();
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < series.length; i++) {
          const v = series[i];
          if (!Number.isFinite(v)) continue;
          const x = xFor(i);
          const y = yFor(v);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.globalAlpha = 0.9;
        ctx.stroke();
        ctx.restore();
      };
      if (state.showEma50) drawCurve(ema50, COLORS.ema50);
      if (state.showEma20) drawCurve(ema20, COLORS.ema20);

      // Last price horizontal dashed guide + right-axis pill
      const last = bars[bars.length - 1];
      const lastY = yFor(last.close);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = lineColor;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, Math.round(lastY) + 0.5);
      ctx.lineTo(padL + plotW, Math.round(lastY) + 0.5);
      ctx.stroke();
      ctx.restore();

      // Right-axis live price pill
      const pillW = padR - 6;
      const pillH = 19;
      drawRoundedRect(ctx, padL + plotW + 3, lastY - pillH / 2, pillW, pillH, 4);
      ctx.fillStyle = lineColor;
      ctx.fill();
      ctx.fillStyle = '#071018';
      ctx.font = '700 10px "JetBrains Mono", Manrope, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatAxisPrice(last.close), padL + plotW + 3 + pillW / 2, lastY + 0.5);

      // Glowing live endpoint dot in area mode
      if (state.mode === 'area') {
        const lx = xFor(bars.length - 1);
        ctx.beginPath();
        ctx.arc(lx, lastY, 6, 0, Math.PI * 2);
        ctx.fillStyle = periodUp ? 'rgba(52, 211, 153, 0.25)' : 'rgba(251, 113, 133, 0.25)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(lx, lastY, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = lineColor;
        ctx.fill();
      }

      // Interactive crosshair
      if (state.hoverIdx >= 0 && state.hoverIdx < bars.length) {
        const hb = bars[state.hoverIdx];
        const hx = xFor(state.hoverIdx);
        const hy = yFor(hb.close);

        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = COLORS.crosshair;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(hx) + 0.5, padT);
        ctx.lineTo(Math.round(hx) + 0.5, padT + plotH);
        ctx.moveTo(padL, Math.round(hy) + 0.5);
        ctx.lineTo(padL + plotW, Math.round(hy) + 0.5);
        ctx.stroke();
        ctx.restore();

        // Highlight dot
        ctx.beginPath();
        ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#f8fafc';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = lineColor;
        ctx.stroke();

        // Crosshair Y-axis price pill
        drawRoundedRect(ctx, padL + plotW + 3, hy - pillH / 2, pillW, pillH, 4);
        ctx.fillStyle = COLORS.pillBg;
        ctx.fill();
        ctx.strokeStyle = 'rgba(226,232,240,0.35)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = COLORS.pillText;
        ctx.font = '700 10px "JetBrains Mono", Manrope, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(formatAxisPrice(hb.close), padL + plotW + 3 + pillW / 2, hy + 0.5);

        // Crosshair X-axis date pill
        const dLabel = formatShortDate(hb.date);
        const dPillW = Math.max(54, dLabel.length * 7.2 + 12);
        const dPillX = Math.max(padL, Math.min(padL + plotW - dPillW, hx - dPillW / 2));
        drawRoundedRect(ctx, dPillX, padT + plotH + 3, dPillW, 18, 4);
        ctx.fillStyle = COLORS.pillBg;
        ctx.fill();
        ctx.fillStyle = COLORS.pillText;
        ctx.font = '700 10px Manrope, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(dLabel, dPillX + dPillW / 2, padT + plotH + 12);
      }

      updateHud(slice, state.hoverIdx);
    }

    function handlePointer(clientX) {
      const rect = canvas.getBoundingClientRect();
      const slice = getActiveSlice();
      const padL = 12;
      const padR = 68;
      const plotW = Math.max(40, rect.width - padL - padR);
      const rel = (clientX - rect.left - padL) / plotW;
      const clamped = Math.max(0, Math.min(1, rel));
      const idx = Math.round(clamped * (slice.bars.length - 1));
      if (idx !== state.hoverIdx) {
        state.hoverIdx = idx;
        draw();
      }
    }

    canvas.addEventListener('mousemove', (e) => handlePointer(e.clientX));
    canvas.addEventListener('mouseleave', () => {
      state.hoverIdx = -1;
      draw();
    });
    canvas.addEventListener('touchstart', (e) => {
      if (e.touches[0]) handlePointer(e.touches[0].clientX);
    }, { passive: true });
    canvas.addEventListener('touchmove', (e) => {
      if (e.touches[0]) handlePointer(e.touches[0].clientX);
    }, { passive: true });
    canvas.addEventListener('touchend', () => {
      state.hoverIdx = -1;
      draw();
    });

    container.querySelectorAll('[data-mc-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mode = btn.dataset.mcMode;
        state.hoverIdx = -1;
        container.querySelectorAll('[data-mc-mode]').forEach((b) => b.classList.toggle('active', b === btn));
        draw();
      });
    });
    container.querySelectorAll('[data-mc-range]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.range = btn.dataset.mcRange;
        state.hoverIdx = -1;
        container.querySelectorAll('[data-mc-range]').forEach((b) => b.classList.toggle('active', b === btn));
        draw();
      });
    });
    container.querySelectorAll('[data-mc-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.mcToggle;
        if (key === 'ema20') state.showEma20 = !state.showEma20;
        if (key === 'ema50') state.showEma50 = !state.showEma50;
        if (key === 'levels') state.showLevels = !state.showLevels;
        btn.classList.toggle('active');
        draw();
      });
    });

    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => draw());
      ro.observe(box);
    }
    draw();
    return {
      redraw: draw,
      destroy() {
        if (ro) ro.disconnect();
      },
    };
  }

  function mountPulseChart(container, options = {}) {
    if (!container || typeof document === 'undefined') return null;
    const rawPoints = Array.isArray(options.points) ? options.points : [];
    const pts = rawPoints
      .map((p) => ({
        value: Number(p?.value ?? p?.close),
        time: p?.time || p?.at || p?.date || '',
      }))
      .filter((p) => Number.isFinite(p.value) && p.value > 0);
    if (pts.length < 2) {
      container.innerHTML = '';
      return null;
    }

    const prevClose = Number.isFinite(Number(options.previousClose)) && Number(options.previousClose) > 0
      ? Number(options.previousClose)
      : pts[0].value;
    const currency = options.currency || '';
    const height = Number(options.height) || 88;
    const isPositive = options.isPositive !== undefined
      ? Boolean(options.isPositive)
      : pts[pts.length - 1].value >= prevClose;

    container.innerHTML = `
      <div class="mc-pulse-wrap" style="height:${height}px">
        <canvas class="mc-pulse-canvas"></canvas>
        <div class="mc-pulse-tip" hidden></div>
      </div>`;
    const wrap = container.querySelector('.mc-pulse-wrap');
    const canvas = container.querySelector('.mc-pulse-canvas');
    const tip = container.querySelector('.mc-pulse-tip');
    let hoverIdx = -1;

    function draw() {
      const rect = wrap.getBoundingClientRect();
      const width = rect.width || 260;
      const { ctx, w, h } = setupCanvasDpr(canvas, width, height);

      const vals = pts.map((p) => p.value);
      if (Number.isFinite(prevClose)) vals.push(prevClose);
      let minV = Math.min(...vals);
      let maxV = Math.max(...vals);
      const padV = (maxV - minV) * 0.14 || Math.abs(maxV) * 0.005 || 1;
      minV -= padV;
      maxV += padV;

      const padX = 6;
      const padY = 8;
      const plotW = Math.max(20, w - padX * 2);
      const plotH = Math.max(20, h - padY * 2);
      const xFor = (i) => padX + (i / (pts.length - 1)) * plotW;
      const yFor = (v) => padY + ((maxV - v) / (maxV - minV)) * plotH;

      ctx.clearRect(0, 0, w, h);

      // Dashed previous-close baseline
      const refY = Math.round(yFor(prevClose)) + 0.5;
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = COLORS.refLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX, refY);
      ctx.lineTo(padX + plotW, refY);
      ctx.stroke();
      ctx.restore();

      const stroke = isPositive ? COLORS.up : COLORS.down;
      const grad = ctx.createLinearGradient(0, padY, 0, padY + plotH);
      grad.addColorStop(0, isPositive ? COLORS.upFillTop : COLORS.downFillTop);
      grad.addColorStop(1, isPositive ? COLORS.upFillBot : COLORS.downFillBot);

      ctx.beginPath();
      ctx.moveTo(xFor(0), yFor(pts[0].value));
      for (let i = 1; i < pts.length; i++) ctx.lineTo(xFor(i), yFor(pts[i].value));
      ctx.lineTo(xFor(pts.length - 1), padY + plotH);
      ctx.lineTo(xFor(0), padY + plotH);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(xFor(0), yFor(pts[0].value));
      for (let i = 1; i < pts.length; i++) ctx.lineTo(xFor(i), yFor(pts[i].value));
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      // Live endpoint dot
      const lx = xFor(pts.length - 1);
      const ly = yFor(pts[pts.length - 1].value);
      ctx.beginPath();
      ctx.arc(lx, ly, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = isPositive ? 'rgba(52, 211, 153, 0.25)' : 'rgba(251, 113, 133, 0.25)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(lx, ly, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = stroke;
      ctx.fill();

      if (hoverIdx >= 0 && hoverIdx < pts.length) {
        const hp = pts[hoverIdx];
        const hx = xFor(hoverIdx);
        const hy = yFor(hp.value);
        ctx.save();
        ctx.setLineDash([2, 2]);
        ctx.strokeStyle = COLORS.crosshair;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(hx) + 0.5, padY);
        ctx.lineTo(Math.round(hx) + 0.5, padY + plotH);
        ctx.stroke();
        ctx.restore();

        ctx.beginPath();
        ctx.arc(hx, hy, 3.8, 0, Math.PI * 2);
        ctx.fillStyle = '#f8fafc';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = stroke;
        ctx.stroke();

        const diffPct = prevClose > 0 ? ((hp.value - prevClose) / prevClose) * 100 : 0;
        const timeStr = hp.time ? `${formatShortDate(hp.time)} · ` : '';
        tip.hidden = false;
        tip.innerHTML = `${timeStr}<b>${formatPrice(hp.value, currency)}</b> <span class="${diffPct >= 0 ? 'up' : 'down'}">${formatSignedPct(diffPct)}</span>`;
        const tipX = Math.max(8, Math.min(w - 150, hx - 55));
        tip.style.left = `${tipX}px`;
      } else {
        tip.hidden = true;
      }
    }

    const handleMove = (clientX) => {
      const rect = canvas.getBoundingClientRect();
      const rel = Math.max(0, Math.min(1, (clientX - rect.left - 6) / Math.max(20, rect.width - 12)));
      const idx = Math.round(rel * (pts.length - 1));
      if (idx !== hoverIdx) {
        hoverIdx = idx;
        draw();
      }
    };
    canvas.addEventListener('mousemove', (e) => handleMove(e.clientX));
    canvas.addEventListener('mouseleave', () => { hoverIdx = -1; draw(); });
    canvas.addEventListener('touchmove', (e) => { if (e.touches[0]) handleMove(e.touches[0].clientX); }, { passive: true });
    canvas.addEventListener('touchend', () => { hoverIdx = -1; draw(); });

    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => draw());
      ro.observe(wrap);
    }
    draw();
    return { redraw: draw, destroy() { if (ro) ro.disconnect(); } };
  }

  function mountEtfFlowChart(container, options = {}) {
    if (!container || typeof document === 'undefined') return null;
    const rows = (Array.isArray(options.rows) ? options.rows : [])
      .map((r) => ({
        date: String(r?.date || ''),
        total: Number(r?.total),
      }))
      .filter((r) => r.date && Number.isFinite(r.total));
    if (!rows.length) {
      container.innerHTML = '<div class="mc-empty">ยังไม่มีข้อมูลกระแสเงิน ETF</div>';
      return null;
    }

    const height = Number(options.height) || 138;
    let cum = 0;
    const series = rows.map((r) => {
      cum += r.total;
      return { ...r, cumulative: cum };
    });

    container.innerHTML = `
      <div class="mc-etf-wrap">
        <div class="mc-etf-hud" data-etf-hud></div>
        <div class="mc-etf-box" style="height:${height}px">
          <canvas class="mc-etf-canvas"></canvas>
        </div>
      </div>`;
    const box = container.querySelector('.mc-etf-box');
    const canvas = container.querySelector('.mc-etf-canvas');
    const hud = container.querySelector('[data-etf-hud]');
    let hoverIdx = -1;

    const fmtM = (n) => `${n >= 0 ? '+' : '-'}$${Math.abs(n).toFixed(1)}M`;

    function updateHud(idx) {
      const i = idx >= 0 && idx < series.length ? idx : series.length - 1;
      const pt = series[i];
      const tone = pt.total >= 0 ? 'up' : 'down';
      const cTone = pt.cumulative >= 0 ? 'up' : 'down';
      hud.innerHTML = `
        <span class="mc-hud-date">${pt.date}</span>
        <b class="mc-hud-chg ${tone}">รายวัน ${fmtM(pt.total)}</b>
        <span class="mc-hud-sep">·</span>
        <span class="mc-hud-ind ema20 ${cTone}">สะสมช่วง ${fmtM(pt.cumulative)}</span>
      `;
    }

    function draw() {
      const rect = box.getBoundingClientRect();
      const width = rect.width || 320;
      const { ctx, w, h } = setupCanvasDpr(canvas, width, height);

      const padL = 8;
      const padR = 54;
      const padT = 10;
      const padB = 22;
      const plotW = Math.max(40, w - padL - padR);
      const plotH = Math.max(40, h - padT - padB);

      const maxAbs = Math.max(10, ...series.map((s) => Math.abs(s.total)));
      const yMax = maxAbs * 1.18;
      const yMin = -yMax;
      const yFor = (v) => padT + ((yMax - v) / (yMax - yMin)) * plotH;
      const zeroY = yFor(0);

      // Cumulative line mapped to same height
      const cumMin = Math.min(0, ...series.map((s) => s.cumulative));
      const cumMax = Math.max(0, ...series.map((s) => s.cumulative));
      const cumSpan = Math.max(10, cumMax - cumMin);
      const yCum = (v) => padT + ((cumMax + cumSpan * 0.1 - v) / (cumSpan * 1.2)) * plotH;

      ctx.clearRect(0, 0, w, h);

      // Grid lines (top, zero, bottom)
      ctx.font = '600 9.5px "JetBrains Mono", Manrope, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      for (const t of [maxAbs, 0, -maxAbs]) {
        const y = Math.round(yFor(t)) + 0.5;
        ctx.strokeStyle = t === 0 ? COLORS.gridStrong : COLORS.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
        ctx.fillStyle = COLORS.axisText;
        ctx.fillText(t === 0 ? '$0' : `${t > 0 ? '+' : '-'}${Math.round(Math.abs(t))}M`, padL + plotW + 6, y);
      }

      const slotW = plotW / series.length;
      const barW = Math.max(4, Math.min(18, slotW * 0.64));

      // Bars
      for (let i = 0; i < series.length; i++) {
        const s = series[i];
        const cx = padL + slotW * (i + 0.5);
        const yVal = yFor(s.total);
        const isPos = s.total >= 0;
        const top = isPos ? yVal : zeroY;
        const bh = Math.max(2, Math.abs(yVal - zeroY));
        ctx.fillStyle = isPos ? COLORS.up : COLORS.down;
        ctx.globalAlpha = hoverIdx === -1 || hoverIdx === i ? 0.92 : 0.42;
        drawRoundedRect(ctx, cx - barW / 2, top, barW, bh, 2.5);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Cumulative trendline overlay
      if (series.length >= 2) {
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < series.length; i++) {
          const cx = padL + slotW * (i + 0.5);
          const cy = yCum(series[i].cumulative);
          if (i === 0) ctx.moveTo(cx, cy);
          else ctx.lineTo(cx, cy);
        }
        ctx.strokeStyle = COLORS.cumLine;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }

      // X-axis first / mid / last labels
      ctx.fillStyle = COLORS.axisText;
      ctx.font = '600 9.5px Manrope, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const labelIdxs = series.length <= 3
        ? series.map((_, i) => i)
        : [0, Math.floor(series.length / 2), series.length - 1];
      for (const idx of labelIdxs) {
        const cx = padL + slotW * (idx + 0.5);
        ctx.fillText(formatShortDate(series[idx].date), Math.max(padL + 18, Math.min(padL + plotW - 18, cx)), padT + plotH + 5);
      }

      // Hover highlight
      if (hoverIdx >= 0 && hoverIdx < series.length) {
        const cx = padL + slotW * (hoverIdx + 0.5);
        ctx.save();
        ctx.setLineDash([2, 2]);
        ctx.strokeStyle = COLORS.crosshair;
        ctx.beginPath();
        ctx.moveTo(Math.round(cx) + 0.5, padT);
        ctx.lineTo(Math.round(cx) + 0.5, padT + plotH);
        ctx.stroke();
        ctx.restore();
      }

      updateHud(hoverIdx);
    }

    const handleMove = (clientX) => {
      const rect = canvas.getBoundingClientRect();
      const plotW = Math.max(40, rect.width - 62);
      const rel = Math.max(0, Math.min(0.999, (clientX - rect.left - 8) / plotW));
      const idx = Math.floor(rel * series.length);
      if (idx !== hoverIdx) {
        hoverIdx = idx;
        draw();
      }
    };
    canvas.addEventListener('mousemove', (e) => handleMove(e.clientX));
    canvas.addEventListener('mouseleave', () => { hoverIdx = -1; draw(); });
    canvas.addEventListener('touchmove', (e) => { if (e.touches[0]) handleMove(e.touches[0].clientX); }, { passive: true });
    canvas.addEventListener('touchend', () => { hoverIdx = -1; draw(); });

    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => draw());
      ro.observe(box);
    }
    draw();
    return { redraw: draw, destroy() { if (ro) ro.disconnect(); } };
  }

  function mountEquityCurveChart(container, options = {}) {
    if (!container || typeof document === 'undefined') return null;
    const pts = (Array.isArray(options.points) ? options.points : [])
      .map((p) => ({
        date: String(p?.date || ''),
        value: Number(p?.value),
        cost: Number.isFinite(Number(p?.cost)) && Number(p?.cost) > 0 ? Number(p.cost) : null,
      }))
      .filter((p) => p.date && Number.isFinite(p.value) && p.value > 0);

    if (pts.length < 2) {
      container.innerHTML = '<div class="mc-empty">สะสมข้อมูลอย่างน้อย 2 วันเพื่อแสดงกราฟ Equity Curve (หรือซิงก์พอร์ตเพื่อสร้างกราฟจำลองย้อนหลัง 60 วันอัตโนมัติ)</div>';
      return null;
    }

    const currency = options.currency || 'THB';
    const height = Number(options.height) || 240;
    const caption = options.caption || '';
    let showCost = options.showCost !== false && pts.some((p) => p.cost !== null);
    let hoverIdx = -1;

    // Precompute running peak & drawdown
    let peak = pts[0].value;
    const enriched = pts.map((p) => {
      if (p.value > peak) peak = p.value;
      const ddPct = peak > 0 ? ((p.value - peak) / peak) * 100 : 0;
      return { ...p, ddPct };
    });
    const maxDrawdown = Math.min(0, ...enriched.map((p) => p.ddPct));

    container.innerHTML = `
      <div class="mc-wrap">
        <div class="mc-topbar">
          <div class="mc-hud" data-eq-hud></div>
          <div class="mc-controls">
            ${pts.some((p) => p.cost !== null) ? `<button type="button" class="mc-chip ema50${showCost ? ' active' : ''}" data-eq-cost>เส้นต้นทุน</button>` : ''}
            <span class="mc-hud-ind" style="color:#fb7185">Max DD ${maxDrawdown.toFixed(1)}%</span>
          </div>
        </div>
        <div class="mc-canvas-box" style="height:${height}px">
          <canvas class="mc-canvas"></canvas>
        </div>
        <div class="mc-foot">
          <span>${caption || `${enriched.length} วัน (${enriched[0].date} – ${enriched[enriched.length - 1].date})`}</span>
          <span>ชี้หรือแตะบนกราฟเพื่อดูมูลค่าพอร์ตและกำไร/ขาดทุนรายวัน</span>
        </div>
      </div>`;

    const box = container.querySelector('.mc-canvas-box');
    const canvas = container.querySelector('.mc-canvas');
    const hud = container.querySelector('[data-eq-hud]');

    function updateHud(idx) {
      const i = idx >= 0 && idx < enriched.length ? idx : enriched.length - 1;
      const pt = enriched[i];
      const first = enriched[0];
      const periodPct = first.value > 0 ? ((pt.value - first.value) / first.value) * 100 : 0;
      const pnlVal = pt.cost !== null ? pt.value - pt.cost : null;
      const pnlPct = pt.cost !== null && pt.cost > 0 ? (pnlVal / pt.cost) * 100 : null;
      const tone = (pnlPct !== null ? pnlPct : periodPct) >= 0 ? 'up' : 'down';
      hud.innerHTML = `
        <span class="mc-hud-date">${pt.date}</span>
        <b class="mc-hud-price">${formatPrice(pt.value, currency)}</b>
        ${pnlVal !== null
          ? `<span class="mc-hud-chg ${tone}">${pnlVal >= 0 ? '+' : '-'}${formatPrice(Math.abs(pnlVal), currency)} (${formatSignedPct(pnlPct)})</span>`
          : `<span class="mc-hud-chg ${tone}">ช่วงกราฟ ${formatSignedPct(periodPct)}</span>`}
        ${showCost && pt.cost !== null ? `<span class="mc-hud-ind ema50">ทุน ${formatPrice(pt.cost, currency)}</span>` : ''}
      `;
    }

    function draw() {
      const rect = box.getBoundingClientRect();
      const width = rect.width || container.clientWidth || 640;
      const { ctx, w, h } = setupCanvasDpr(canvas, width, height);

      const padL = 12;
      const padR = 72;
      const padT = 14;
      const padB = 26;
      const plotW = Math.max(40, w - padL - padR);
      const plotH = Math.max(40, h - padT - padB);

      const vals = enriched.map((p) => p.value);
      if (showCost) {
        for (const p of enriched) if (p.cost !== null) vals.push(p.cost);
      }
      let minV = Math.min(...vals);
      let maxV = Math.max(...vals);
      const padV = (maxV - minV) * 0.1 || Math.abs(maxV) * 0.02 || 1;
      minV = Math.max(0, minV - padV);
      maxV += padV;

      const xFor = (i) => padL + (i / (enriched.length - 1)) * plotW;
      const yFor = (v) => padT + ((maxV - v) / (maxV - minV)) * plotH;

      ctx.clearRect(0, 0, w, h);

      // Grid & Right Y-axis
      const ticks = niceTicks(minV, maxV, 5);
      ctx.font = '600 10px "JetBrains Mono", Manrope, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      for (const t of ticks) {
        const y = Math.round(yFor(t)) + 0.5;
        if (y < padT - 4 || y > padT + plotH + 4) continue;
        ctx.strokeStyle = COLORS.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
        ctx.fillStyle = COLORS.axisText;
        ctx.fillText(formatAxisPrice(t), padL + plotW + 8, y);
      }

      // X-axis dates
      const xTickCount = Math.min(5, Math.max(2, Math.floor(plotW / 120)));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (let k = 0; k < xTickCount; k++) {
        const idx = Math.round((k / (xTickCount - 1)) * (enriched.length - 1));
        const x = xFor(idx);
        ctx.fillStyle = COLORS.axisText;
        ctx.fillText(formatShortDate(enriched[idx].date), Math.max(padL + 20, Math.min(padL + plotW - 20, x)), padT + plotH + 7);
      }

      const last = enriched[enriched.length - 1];
      const isUp = last.value >= enriched[0].value;
      const stroke = isUp ? COLORS.up : COLORS.down;

      // Value area fill
      const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
      grad.addColorStop(0, isUp ? COLORS.upFillTop : COLORS.downFillTop);
      grad.addColorStop(1, isUp ? COLORS.upFillBot : COLORS.downFillBot);

      ctx.beginPath();
      ctx.moveTo(xFor(0), yFor(enriched[0].value));
      for (let i = 1; i < enriched.length; i++) ctx.lineTo(xFor(i), yFor(enriched[i].value));
      ctx.lineTo(xFor(enriched.length - 1), padT + plotH);
      ctx.lineTo(xFor(0), padT + plotH);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      // Value line
      ctx.beginPath();
      ctx.moveTo(xFor(0), yFor(enriched[0].value));
      for (let i = 1; i < enriched.length; i++) ctx.lineTo(xFor(i), yFor(enriched[i].value));
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2.3;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      // Optional dashed Cost line
      if (showCost) {
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = COLORS.ema50;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < enriched.length; i++) {
          if (enriched[i].cost === null) continue;
          const x = xFor(i);
          const y = yFor(enriched[i].cost);
          if (!started) { ctx.moveTo(x, y); started = true; }
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      }

      // Live value pill on Y-axis
      const ly = yFor(last.value);
      const pillW = padR - 6;
      drawRoundedRect(ctx, padL + plotW + 3, ly - 9.5, pillW, 19, 4);
      ctx.fillStyle = stroke;
      ctx.fill();
      ctx.fillStyle = '#071018';
      ctx.font = '700 10px "JetBrains Mono", Manrope, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatAxisPrice(last.value), padL + plotW + 3 + pillW / 2, ly + 0.5);

      // Crosshair
      if (hoverIdx >= 0 && hoverIdx < enriched.length) {
        const hp = enriched[hoverIdx];
        const hx = xFor(hoverIdx);
        const hy = yFor(hp.value);
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = COLORS.crosshair;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(hx) + 0.5, padT);
        ctx.lineTo(Math.round(hx) + 0.5, padT + plotH);
        ctx.stroke();
        ctx.restore();

        ctx.beginPath();
        ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#f8fafc';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = stroke;
        ctx.stroke();
      }

      updateHud(hoverIdx);
    }

    const handleMove = (clientX) => {
      const rect = canvas.getBoundingClientRect();
      const plotW = Math.max(40, rect.width - 84);
      const rel = Math.max(0, Math.min(1, (clientX - rect.left - 12) / plotW));
      const idx = Math.round(rel * (enriched.length - 1));
      if (idx !== hoverIdx) {
        hoverIdx = idx;
        draw();
      }
    };
    canvas.addEventListener('mousemove', (e) => handleMove(e.clientX));
    canvas.addEventListener('mouseleave', () => { hoverIdx = -1; draw(); });
    canvas.addEventListener('touchmove', (e) => { if (e.touches[0]) handleMove(e.touches[0].clientX); }, { passive: true });
    canvas.addEventListener('touchend', () => { hoverIdx = -1; draw(); });

    const costBtn = container.querySelector('[data-eq-cost]');
    costBtn?.addEventListener('click', () => {
      showCost = !showCost;
      costBtn.classList.toggle('active', showCost);
      draw();
    });

    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => draw());
      ro.observe(box);
    }
    draw();
    return { redraw: draw, destroy() { if (ro) ro.disconnect(); } };
  }

  return {
    computeEmaSeries,
    synthesizeCandles,
    niceTicks,
    formatPrice,
    formatAxisPrice,
    formatShortDate,
    mountPriceChart,
    mountPulseChart,
    mountEtfFlowChart,
    mountEquityCurveChart,
  };
});
