/* MarketScope Pro — Unified Cross-Page Navigation, Mobile Bottom Sheet & Shortcuts */
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const PAGES = [
    { href: 'index.html', id: 'index', icon: '▦', label: 'ภาพรวม', desc: 'Screener & Market Pulse', key: '1' },
    { href: 'portfolio.html', id: 'portfolio', icon: '◔', label: 'พอร์ตของฉัน', desc: 'สรุปพอร์ต & Smart DCA', key: '2' },
    { href: 'watchlist.html', id: 'watchlist', icon: '★', label: 'Watchlist', desc: 'กราฟ Pro & เจาะลึกรายตัว', key: '3' },
    { href: 'regime.html', id: 'regime', icon: '◰', label: 'Regime', desc: 'สภาวะตลาด & Sector Heatmap', key: '4' },
    { href: 'calendar.html', id: 'calendar', icon: '◫', label: 'ปฏิทิน · ETF', desc: 'Fed/CPI & Crypto ETF Flow', key: '5' },
    { href: 'average-cost.html', id: 'average-cost', icon: '∑', label: 'CostPilot', desc: 'วางแผนถัวเฉลี่ยต้นทุน', key: '6' },
  ];

  function currentPageId() {
    const file = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase();
    if (!file || file === 'index.html') return 'index';
    const match = PAGES.find((p) => p.href === file);
    return match ? match.id : 'index';
  }

  function mountTopbarQuickNav() {
    const topbar = document.querySelector('header.topbar');
    if (!topbar || topbar.querySelector('.topbar-quick-nav')) return;
    const activeId = currentPageId();
    const nav = document.createElement('nav');
    nav.className = 'topbar-quick-nav';
    nav.setAttribute('aria-label', 'สลับหน้าด่วน');
    nav.innerHTML = PAGES.map((p) => {
      const active = p.id === activeId;
      return `<a class="tq-link${active ? ' active' : ''}" href="${p.href}"${active ? ' aria-current="page"' : ''} title="${p.label} (Alt+${p.key})"><span>${p.icon}</span>${p.label}</a>`;
    }).join('');

    const breadcrumb = topbar.querySelector('.breadcrumb');
    if (breadcrumb && breadcrumb.nextSibling) {
      topbar.insertBefore(nav, breadcrumb.nextSibling);
    } else {
      topbar.appendChild(nav);
    }
  }

  function mountMobileDrawer() {
    const tabBar = document.querySelector('.mobile-tab-bar');
    if (!tabBar) return;
    const activeId = currentPageId();
    const inMore = activeId === 'calendar' || activeId === 'average-cost';

    // Render 4 primary spacious tabs + 1 Menu drawer trigger (5 large touch targets)
    tabBar.innerHTML = `
      <a class="mobile-tab${activeId === 'index' ? ' active' : ''}" href="index.html"${activeId === 'index' ? ' aria-current="page"' : ''}><span>▦</span><small>ภาพรวม</small></a>
      <a class="mobile-tab${activeId === 'portfolio' ? ' active' : ''}" href="portfolio.html"${activeId === 'portfolio' ? ' aria-current="page"' : ''}><span>◔</span><small>พอร์ต</small></a>
      <a class="mobile-tab${activeId === 'watchlist' ? ' active' : ''}" href="watchlist.html"${activeId === 'watchlist' ? ' aria-current="page"' : ''}><span>★</span><small>Watchlist</small></a>
      <a class="mobile-tab${activeId === 'regime' ? ' active' : ''}" href="regime.html"${activeId === 'regime' ? ' aria-current="page"' : ''}><span>◰</span><small>Regime</small></a>
      <button type="button" class="mobile-tab mobile-more-btn${inMore ? ' active' : ''}" aria-haspopup="dialog" aria-expanded="false"><span>☰</span><small>เมนูทั้งหมด</small></button>
    `;

    // Build slide-up bottom sheet drawer with large thumb-friendly cards
    let backdrop = document.querySelector('#ms-mobile-sheet-backdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'ms-mobile-sheet-backdrop';
      backdrop.className = 'ms-sheet-backdrop';
      backdrop.hidden = true;
      backdrop.innerHTML = `
        <div class="ms-sheet" role="dialog" aria-modal="true" aria-label="เมนูทั้งหมดของ MarketScope">
          <div class="ms-sheet-handle"></div>
          <div class="ms-sheet-head">
            <b>เมนูทั้งหมด · MarketScope</b>
            <button type="button" class="ms-sheet-close" aria-label="ปิดเมนู">✕</button>
          </div>
          <div class="ms-sheet-grid">
            ${PAGES.map((p) => {
              const active = p.id === activeId;
              return `<a class="ms-sheet-card${active ? ' active' : ''}" href="${p.href}"${active ? ' aria-current="page"' : ''}>
                <span class="ms-sheet-ico">${p.icon}</span>
                <div><b>${p.label}</b><small>${p.desc}</small></div>
              </a>`;
            }).join('')}
            <a class="ms-sheet-card ms-sheet-wide" href="calendar.html?view=etf">
              <span class="ms-sheet-ico">📊</span>
              <div><b>Crypto ETF Flow (BTC · ETH · SOL · XRP)</b><small>ดูเงินไหลเข้า-ออกกองทุน Spot ETF รายวัน</small></div>
            </a>
          </div>
        </div>`;
      document.body.appendChild(backdrop);
    }

    const moreBtn = tabBar.querySelector('.mobile-more-btn');
    const closeBtn = backdrop.querySelector('.ms-sheet-close');

    function setOpen(open) {
      backdrop.hidden = !open;
      backdrop.classList.toggle('open', open);
      moreBtn?.setAttribute('aria-expanded', String(open));
      document.body.style.overflow = open ? 'hidden' : '';
    }

    moreBtn?.addEventListener('click', () => setOpen(backdrop.hidden));
    closeBtn?.addEventListener('click', () => setOpen(false));
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) setOpen(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !backdrop.hidden) setOpen(false);
    });
  }

  document.addEventListener('keydown', (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const tag = (e.target && e.target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
    const target = PAGES.find((p) => p.key === e.key);
    if (target && target.id !== currentPageId()) {
      e.preventDefault();
      window.location.href = target.href;
    }
  });

  function init() {
    mountTopbarQuickNav();
    mountMobileDrawer();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
