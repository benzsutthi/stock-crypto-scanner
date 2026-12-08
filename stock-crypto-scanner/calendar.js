/**
 * MarketScope Macro Economic Calendar
 * Official 2026-2027 FOMC & BOT MPC schedules + DST-aware US NFP, CPI, Core PCE & TH CPI.
 */

// Official Federal Reserve FOMC decision dates (Day 2, 14:00 ET)
const FOMC_DATES = [
  { date: '2026-01-28', sep: false },
  { date: '2026-03-18', sep: true },
  { date: '2026-04-29', sep: false },
  { date: '2026-06-17', sep: true },
  { date: '2026-07-29', sep: false },
  { date: '2026-09-16', sep: true },
  { date: '2026-10-28', sep: false },
  { date: '2026-12-09', sep: true },
  { date: '2027-01-27', sep: false },
  { date: '2027-03-17', sep: true },
  { date: '2027-04-28', sep: false },
  { date: '2027-06-09', sep: true },
  { date: '2027-07-28', sep: false },
  { date: '2027-09-15', sep: true },
  { date: '2027-10-27', sep: false, note: 'Monetary Policy Strategy Meeting' },
  { date: '2027-11-17', sep: false },
];

// Bank of Thailand MPC (กนง.) decision dates (14:00 ICT / 07:00 UTC)
const BOT_MPC_DATES = [
  '2026-02-25', '2026-04-29', '2026-06-24', '2026-08-26', '2026-10-28', '2026-12-23',
  '2027-03-03', '2027-04-28', '2027-06-23', '2027-08-25', '2027-10-27', '2027-12-15',
];

function isUsDst(year, month, day) {
  // US DST: 2nd Sunday of March to 1st Sunday of November
  if (month < 3 || month > 11) return false;
  if (month > 3 && month < 11) return true;
  if (month === 3) {
    const firstDow = new Date(Date.UTC(year, 2, 1)).getUTCDay();
    const secondSun = 1 + ((7 - firstDow) % 7) + 7;
    return day >= secondSun;
  }
  const firstDow = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  const firstSun = 1 + ((7 - firstDow) % 7);
  return day < firstSun;
}

function etToUtcIso(dateStr, hourEt, minuteEt = 0) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const offsetHours = isUsDst(y, m, d) ? 4 : 5; // EDT = UTC-4, EST = UTC-5
  const dt = new Date(Date.UTC(y, m - 1, d, hourEt + offsetHours, minuteEt, 0));
  return dt.toISOString();
}

function ictToUtcIso(dateStr, hourIct, minuteIct = 0) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, hourIct - 7, minuteIct, 0));
  return dt.toISOString();
}

function nthWeekdayOfMonth(year, month, weekday, nth) {
  // weekday: 0=Sun..6=Sat, nth: 1-based (or -1 for last)
  if (nth > 0) {
    const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    const day = 1 + ((weekday - firstDow + 7) % 7) + (nth - 1) * 7;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lastDow = new Date(Date.UTC(year, month - 1, lastDay)).getUTCDay();
  const day = lastDay - ((lastDow - weekday + 7) % 7);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function buildMacroCalendar(years = [2026, 2027]) {
  const events = [];

  // 1. Official FOMC Rate Decisions
  for (const item of FOMC_DATES) {
    const y = Number(item.date.slice(0, 4));
    if (!years.includes(y)) continue;
    events.push({
      id: `fomc-${item.date}`,
      region: 'US',
      category: 'FOMC',
      impact: 'high',
      title: `🇺🇸 ประกาศดอกเบี้ย Fed (FOMC)${item.sep ? ' + Dot Plot' : ''}`,
      subtitle: item.note || (item.sep ? 'FOMC Rate Decision · Economic Projections & Powell Press Conf.' : 'FOMC Rate Decision & Press Conference'),
      datetimeUtc: etToUtcIso(item.date, 14, 0),
      markets: 'US Stocks · Crypto · Gold · USD/THB',
      guide: 'ลดดอกเบี้ยหรือส่งสัญญาณ Dovish → หนุนหุ้นและคริปโท · คง/ขึ้นดอกเบี้ยหรือ Hawkish → กดดันสินทรัพย์เสี่ยง',
    });
  }

  // 2. Bank of Thailand MPC (กนง.)
  for (const dateStr of BOT_MPC_DATES) {
    const y = Number(dateStr.slice(0, 4));
    if (!years.includes(y)) continue;
    events.push({
      id: `bot-${dateStr}`,
      region: 'TH',
      category: 'BOT',
      impact: 'high',
      title: '🇹🇭 ประชุม กนง. ประกาศอัตราดอกเบี้ยนโยบายไทย',
      subtitle: 'Bank of Thailand MPC Interest Rate Decision',
      datetimeUtc: ictToUtcIso(dateStr, 14, 0),
      markets: 'SET · หุ้นแบงก์/ไฟแนนซ์ · THB',
      guide: 'ลดดอกเบี้ย → บวกต่อไฟแนนซ์/อสังหาฯ/SET แต่กดดัน NIM แบงก์ · คงหรือขึ้นดอกเบี้ย → หนุนค่าเงินบาทและกลุ่มแบงก์',
    });
  }

  // 3. Monthly Recurring Macro Releases (NFP, US CPI, US Core PCE, TH CPI)
  for (const year of years) {
    for (let month = 1; month <= 12; month++) {
      // US Non-Farm Payrolls: 1st Friday of month, 08:30 ET
      const nfpDate = nthWeekdayOfMonth(year, month, 5, 1);
      events.push({
        id: `nfp-${nfpDate}`,
        region: 'US',
        category: 'NFP',
        impact: 'high',
        title: '🇺🇸 ตัวเลขจ้างงานนอกภาคเกษตรสหรัฐ (Non-Farm Payrolls)',
        subtitle: 'US Non-Farm Payrolls & Unemployment Rate (08:30 ET)',
        datetimeUtc: etToUtcIso(nfpDate, 8, 30),
        markets: 'US Stocks · Crypto · Gold · USD/THB',
        guide: 'ตัวเลขร้อนแรงเกินคาด → ตลาดกังวล Fed คงดอกเบี้ยสูงนาน · ตัวเลขชะลอพอดี → หนุนความคาดหวังลดดอกเบี้ย',
      });

      // US CPI: typically 2nd Wednesday of month, 08:30 ET
      const cpiDate = nthWeekdayOfMonth(year, month, 3, 2);
      events.push({
        id: `uscpi-${cpiDate}`,
        region: 'US',
        category: 'CPI',
        impact: 'high',
        title: '🇺🇸 เงินเฟ้อสหรัฐ (US CPI & Core CPI)',
        subtitle: 'Consumer Price Index (ประมาณการกลางเดือน · เช็กเวลาจริงในแท็บ TradingView)',
        datetimeUtc: etToUtcIso(cpiDate, 8, 30),
        markets: 'US Stocks · Crypto · US Bond Yield',
        guide: 'CPI ต่ำกว่าคาด → หนุนหุ้นเทคและคริปโทแรง · CPI สูงกว่าคาด → ดัน Bond Yield พุ่งและกดดันตลาด',
      });

      // US Core PCE: last Friday of month, 08:30 ET
      const pceDate = nthWeekdayOfMonth(year, month, 5, -1);
      events.push({
        id: `pce-${pceDate}`,
        region: 'US',
        category: 'PCE',
        impact: 'high',
        title: '🇺🇸 เงินเฟ้อเป้าหมาย Fed (US Core PCE Price Index)',
        subtitle: 'Personal Consumption Expenditures (ตัวชี้วัดเงินเฟ้อหลักที่ Fed ใช้)',
        datetimeUtc: etToUtcIso(pceDate, 8, 30),
        markets: 'US Stocks · Crypto · Gold',
        guide: 'Core PCE ชะลอลงเข้าใกล้ 2% → ปัจจัยบวกต่อทิศทางดอกเบี้ยขาลงระยะยาว',
      });

      // Thailand CPI: typically 1st Thursday/Friday of month, 10:30 ICT
      const thCpiDate = nthWeekdayOfMonth(year, month, 4, 1);
      events.push({
        id: `thcpi-${thCpiDate}`,
        region: 'TH',
        category: 'TH-CPI',
        impact: 'medium',
        title: '🇹🇭 ดัชนีราคาผู้บริโภคไทย (เงินเฟ้อ TH CPI)',
        subtitle: 'กระทรวงพาณิชย์ · อัตราเงินเฟ้อทั่วไปและพื้นฐานของไทย',
        datetimeUtc: ictToUtcIso(thCpiDate, 10, 30),
        markets: 'SET · หุ้นค้าปลีก/บริโภค · THB',
        guide: 'เงินเฟ้อไทยอยู่ในกรอบ 1–3% → เอื้อต่อการบริโภคและเสถียรภาพดอกเบี้ย กนง.',
      });
    }
  }

  return events.sort((a, b) => Date.parse(a.datetimeUtc) - Date.parse(b.datetimeUtc));
}

function formatCountdown(targetIso, now = new Date()) {
  const diffMs = Date.parse(targetIso) - now.getTime();
  if (!Number.isFinite(diffMs)) return { label: '—', status: 'unknown', diffMs: 0 };
  if (diffMs <= 0) {
    const agoDays = Math.floor(Math.abs(diffMs) / 86400000);
    return {
      label: agoDays === 0 ? 'ประกาศแล้ววันนี้' : `ผ่านมา ${agoDays} วัน`,
      status: 'past',
      diffMs,
    };
  }
  const totalMins = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMins / 1440);
  const hours = Math.floor((totalMins % 1440) / 60);
  const mins = totalMins % 60;
  if (days === 0 && hours < 24) {
    return { label: `อีก ${hours} ชม. ${mins} นาที`, status: 'today', diffMs };
  }
  if (days <= 7) {
    return { label: `อีก ${days} วัน ${hours} ชม.`, status: 'soon', diffMs };
  }
  return { label: `อีก ${days} วัน`, status: 'upcoming', diffMs };
}

function filterCalendarEvents(events, options = {}) {
  const now = options.now || new Date();
  const region = options.region || 'All';
  const impact = options.impact || 'all';
  const range = options.range || '90';
  const query = String(options.query || '').trim().toLowerCase();
  const nowMs = now.getTime();

  return events.filter((ev) => {
    const ts = Date.parse(ev.datetimeUtc);
    if (!Number.isFinite(ts)) return false;
    if (region !== 'All' && ev.region !== region) return false;
    if (impact !== 'all' && ev.impact !== impact) return false;
    if (range === 'past') {
      if (ts >= nowMs) return false;
    } else if (range === '30' || range === '90') {
      const maxMs = nowMs + Number(range) * 86400000;
      if (ts < nowMs - 12 * 3600000 || ts > maxMs) return false;
    }
    if (query) {
      const hay = `${ev.title} ${ev.subtitle || ''} ${ev.markets || ''} ${ev.category || ''}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    isUsDst,
    etToUtcIso,
    ictToUtcIso,
    nthWeekdayOfMonth,
    buildMacroCalendar,
    formatCountdown,
    filterCalendarEvents,
  };
}

if (typeof document !== 'undefined') {
  const CUSTOM_KEY = 'ms-custom-calendar-events';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const loadCustom = () => { try { const v = JSON.parse(localStorage.getItem(CUSTOM_KEY)); return Array.isArray(v) ? v : []; } catch { return []; } };
  const saveCustom = (arr) => { try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(arr)); } catch {} };

  const baseEvents = buildMacroCalendar([2026, 2027]);
  let customEvents = loadCustom();
  let regionFilter = 'All';
  let activeView = 'schedule';
  let tvLoaded = false;

  const fmtBangkok = (iso) => new Intl.DateTimeFormat('th-TH', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Asia/Bangkok',
  }).format(new Date(iso)) + ' น.';

  function allEvents() {
    return [...baseEvents, ...customEvents].sort((a, b) => Date.parse(a.datetimeUtc) - Date.parse(b.datetimeUtc));
  }

  function renderCountdowns() {
    const grid = document.querySelector('#cal-countdown-grid');
    if (!grid) return;
    const now = new Date();
    const upcoming = allEvents()
      .filter((e) => e.impact === 'high' && Date.parse(e.datetimeUtc) > now.getTime())
      .slice(0, 3);
    if (!upcoming.length) {
      grid.innerHTML = '<div class="cal-countdown-card"><small>ไม่มีเหตุการณ์สำคัญที่กำลังจะมาถึงในช่วงนี้</small></div>';
      return;
    }
    grid.innerHTML = upcoming.map((ev) => {
      const cd = formatCountdown(ev.datetimeUtc, now);
      return `<article class="cal-countdown-card impact-${esc(ev.impact)}">
        <div class="cal-cd-top">
          <span>${ev.region === 'TH' ? '🇹🇭 THAILAND' : ev.region === 'CUSTOM' ? '⭐ PERSONAL' : '🇺🇸 UNITED STATES'}</span>
          <span class="cal-impact-badge ${esc(ev.impact)}">${ev.impact === 'high' ? '🔴 สูงมาก' : '🟡 ปานกลาง'}</span>
        </div>
        <div class="cal-cd-title">${esc(ev.title)}</div>
        <div class="cal-cd-timer">${esc(cd.label)}</div>
        <div class="cal-cd-meta">${esc(fmtBangkok(ev.datetimeUtc))}</div>
      </article>`;
    }).join('');
  }

  function renderTable() {
    const tbody = document.querySelector('#cal-rows');
    const showing = document.querySelector('#cal-showing');
    if (!tbody) return;
    const now = new Date();
    const range = document.querySelector('#cal-range')?.value || '90';
    const impact = document.querySelector('#cal-impact')?.value || 'all';
    const query = document.querySelector('#cal-search')?.value || '';
    const list = filterCalendarEvents(allEvents(), { now, region: regionFilter, impact, range, query });
    if (range === 'past') list.reverse();

    if (showing) showing.textContent = `แสดง ${list.length} เหตุการณ์`;
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="loading-row">ไม่พบเหตุการณ์ตามเงื่อนไขที่เลือก</td></tr>';
      return;
    }
    tbody.innerHTML = list.map((ev) => {
      const cd = formatCountdown(ev.datetimeUtc, now);
      const delBtn = ev.region === 'CUSTOM'
        ? `<button type="button" class="cal-del-btn" data-del-event="${esc(ev.id)}" title="ลบรายการนี้">ลบ</button>`
        : '';
      return `<tr>
        <td class="cal-time-cell">
          <span class="cal-time-main">${esc(fmtBangkok(ev.datetimeUtc))}</span>
          <span class="cal-rel-badge ${esc(cd.status)}">${esc(cd.label)}</span>
        </td>
        <td>
          <span class="cal-event-title">${esc(ev.title)}${delBtn}</span>
          <span class="cal-event-sub">${esc(ev.subtitle || '')}</span>
        </td>
        <td><span class="cal-impact-badge ${esc(ev.impact)}">${ev.impact === 'high' ? '🔴 สูงมาก' : '🟡 ปานกลาง'}</span></td>
        <td class="cal-markets-cell">${esc(ev.markets || '—')}</td>
        <td class="cal-guide-cell">${esc(ev.guide || '—')}</td>
      </tr>`;
    }).join('');
  }

  function loadTradingViewCalendar() {
    if (tvLoaded) return;
    const container = document.querySelector('#tv-calendar-container');
    if (!container) return;
    tvLoaded = true;
    const wrap = document.createElement('div');
    wrap.className = 'tradingview-widget-container';
    wrap.style.height = '100%';
    wrap.style.width = '100%';
    const inner = document.createElement('div');
    inner.className = 'tradingview-widget-container__widget';
    inner.style.height = '100%';
    inner.style.width = '100%';
    const script = document.createElement('script');
    script.type = 'text/javascript';
    script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-events.js';
    script.async = true;
    script.textContent = JSON.stringify({
      colorTheme: 'dark',
      isTransparent: true,
      width: '100%',
      height: '100%',
      locale: 'th_TH',
      importanceFilter: '0,1',
      countryFilter: 'us,th,eu,jp,cn',
    });
    wrap.appendChild(inner);
    wrap.appendChild(script);
    container.replaceChildren(wrap);
  }

  document.querySelectorAll('[data-cal-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeView = btn.dataset.calView;
      document.querySelectorAll('[data-cal-view]').forEach((b) => {
        const active = b.dataset.calView === activeView;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      document.querySelector('#cal-schedule-view').hidden = activeView !== 'schedule';
      document.querySelector('#cal-live-view').hidden = activeView !== 'live';
      if (activeView === 'live') loadTradingViewCalendar();
    });
  });

  document.querySelectorAll('.cal-pill[data-region]').forEach((pill) => {
    pill.addEventListener('click', () => {
      regionFilter = pill.dataset.region;
      document.querySelectorAll('.cal-pill[data-region]').forEach((p) => p.classList.toggle('active', p.dataset.region === regionFilter));
      renderTable();
    });
  });

  for (const id of ['#cal-range', '#cal-impact', '#cal-search']) {
    document.querySelector(id)?.addEventListener('input', renderTable);
    document.querySelector(id)?.addEventListener('change', renderTable);
  }

  document.querySelector('#cal-custom-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = document.querySelector('#custom-title').value.trim();
    const dtVal = document.querySelector('#custom-datetime').value;
    const impact = document.querySelector('#custom-impact').value;
    const note = document.querySelector('#custom-note').value.trim();
    if (!title || !dtVal) return;
    // Interpret datetime-local input as Bangkok time (+07:00)
    const utcIso = new Date(`${dtVal}:00+07:00`).toISOString();
    customEvents.push({
      id: `custom-${Date.now()}`,
      region: 'CUSTOM',
      category: 'PERSONAL',
      impact: impact === 'high' ? 'high' : 'medium',
      title: `⭐ ${title}`,
      subtitle: 'กิจกรรมส่วนตัว (บันทึกในเบราว์เซอร์)',
      datetimeUtc: utcIso,
      markets: note || 'พอร์ตส่วนตัว',
      guide: note || 'รายการติดตามส่วนตัว',
    });
    saveCustom(customEvents);
    e.target.reset();
    renderCountdowns();
    renderTable();
  });

  document.querySelector('#cal-rows')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-del-event]');
    if (!btn) return;
    customEvents = customEvents.filter((ev) => ev.id !== btn.dataset.delEvent);
    saveCustom(customEvents);
    renderCountdowns();
    renderTable();
  });

  renderCountdowns();
  renderTable();
  setInterval(renderCountdowns, 60000);
}
