const assert = require('node:assert/strict');
const {
  isUsDst,
  etToUtcIso,
  ictToUtcIso,
  nthWeekdayOfMonth,
  buildMacroCalendar,
  formatCountdown,
  filterCalendarEvents,
  formatFlowMillions,
} = require('./calendar.js');

// 1. US DST & timezone conversions
assert.equal(isUsDst(2026, 12, 9), false); // EST (UTC-5)
assert.equal(isUsDst(2026, 6, 17), true);  // EDT (UTC-4)
assert.equal(etToUtcIso('2026-12-09', 14, 0), '2026-12-09T19:00:00.000Z'); // 02:00 ICT next day
assert.equal(etToUtcIso('2026-06-17', 14, 0), '2026-06-17T18:00:00.000Z'); // 01:00 ICT next day
assert.equal(ictToUtcIso('2026-12-23', 14, 0), '2026-12-23T07:00:00.000Z');

// 2. Recurring weekday helpers (1st Friday NFP, last Friday Core PCE)
assert.equal(nthWeekdayOfMonth(2026, 12, 5, 1), '2026-12-04');
assert.equal(nthWeekdayOfMonth(2026, 12, 5, -1), '2026-12-25');

// 3. Macro calendar generation & sorting
const events = buildMacroCalendar([2026, 2027]);
assert.ok(events.length >= 100);
assert.ok(events.some((e) => e.id === 'fomc-2026-12-09'));
assert.ok(events.some((e) => e.id === 'bot-2026-12-23'));
assert.ok(events.some((e) => e.category === 'NFP'));
assert.ok(events.some((e) => e.category === 'CPI'));
assert.ok(events.some((e) => e.category === 'PCE'));
for (let i = 1; i < events.length; i++) {
  assert.ok(Date.parse(events[i].datetimeUtc) >= Date.parse(events[i - 1].datetimeUtc));
}

// 4. Countdown & filtering
const now = new Date('2026-12-08T12:00:00Z');
const cd = formatCountdown('2026-12-09T19:00:00Z', now);
assert.equal(cd.status, 'soon');
assert.ok(cd.label.includes('1 วัน'));

const thOnly = filterCalendarEvents(events, { now, region: 'TH', range: '30' });
assert.ok(thOnly.length >= 1 && thOnly.every((e) => e.region === 'TH'));
const fomcSearch = filterCalendarEvents(events, { now, range: 'all', query: 'fomc' });
assert.ok(fomcSearch.length >= 15 && fomcSearch.every((e) => e.category === 'FOMC'));

// 5. ETF Flow formatting
assert.equal(formatFlowMillions(130.0), '+$130.0M');
assert.equal(formatFlowMillions(2.92), '+$2.92M');
assert.equal(formatFlowMillions(-0.99), '-$0.99M');
assert.equal(formatFlowMillions(0), '$0.0M');
assert.equal(formatFlowMillions(NaN), '—');

console.log('Calendar: FOMC/BOT/NFP/CPI/PCE schedules, DST conversion, countdowns, filters and ETF flow formatting passed');
