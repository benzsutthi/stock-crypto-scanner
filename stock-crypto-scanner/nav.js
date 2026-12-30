/* MarketScope Pro — Unified Cross-Page Navigation & Keyboard Shortcuts */
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const PAGES = [
    { href: 'index.html', id: 'index', icon: '▦', label: 'ภาพรวม', key: '1' },
    { href: 'regime.html', id: 'regime', icon: '◰', label: 'Regime', key: '2' },
    { href: 'watchlist.html', id: 'watchlist', icon: '★', label: 'Watchlist', key: '3' },
    { href: 'portfolio.html', id: 'portfolio', icon: '◔', label: 'พอร์ต', key: '4' },
    { href: 'calendar.html', id: 'calendar', icon: '◫', label: 'ปฏิทิน · ETF', key: '5' },
    { href: 'average-cost.html', id: 'average-cost', icon: '∑', label: 'CostPilot', key: '6' },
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

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountTopbarQuickNav);
  } else {
    mountTopbarQuickNav();
  }
})();
