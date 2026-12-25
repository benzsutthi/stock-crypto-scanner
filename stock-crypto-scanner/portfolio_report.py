"""Daily 08:00 Bangkok LINE Flex Message report for the Google Sheets portfolio."""
import argparse
import csv
import io
import json
import math
import os
import re
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import requests
from line_client import broadcast_messages

SITE = 'https://benzsutthi.github.io/stock-crypto-scanner'
BANGKOK = ZoneInfo('Asia/Bangkok')


SUMMARY_ROW_RE = re.compile(r'^(total|subtotal|grand\s*total|sum|รวม|ยอดรวม|สรุป)$', re.I)


def parse_sheet_csv_url(url: str) -> str:
    raw = (url or '').strip()
    pub_match = re.search(r'/spreadsheets/d/e/([a-zA-Z0-9-_]+)', raw)
    if pub_match:
        gid_match = re.search(r'[?#&]gid=(\d+)', raw)
        gid_part = f'gid={gid_match.group(1)}&single=true&' if gid_match else ''
        return f'https://docs.google.com/spreadsheets/d/e/{pub_match.group(1)}/pub?{gid_part}output=csv'
    m = re.search(r'/spreadsheets/d/([a-zA-Z0-9-_]+)', raw)
    if not m:
        raise ValueError('Invalid Google Sheets URL')
    sheet_id = m.group(1)
    gid_match = re.search(r'[?#&]gid=(\d+)', raw)
    gid = gid_match.group(1) if gid_match else '0'
    return f'https://docs.google.com/spreadsheets/d/{sheet_id}/gviz/tq?tqx=out:csv&gid={gid}'


def _num(val) -> float | None:
    if val is None:
        return None
    text = str(val).strip()
    if not text:
        return None
    neg = text.startswith('(') and text.endswith(')')
    if neg:
        text = text[1:-1]
    cleaned = re.sub(r'(US\$|USDT|USD|THB|บาท|[,$\s฿%])', '', text, flags=re.I).strip()
    if not cleaned:
        return None
    try:
        n = float(cleaned)
        if not math.isfinite(n):
            return None
        return -abs(n) if neg and n != 0 else n
    except ValueError:
        return None


def parse_portfolio_csv(csv_text: str) -> dict:
    clean_text = (csv_text or '').lstrip('\ufeff').lstrip()
    if re.match(r'^(<!doctype\s+html|<html)', clean_text, re.I):
        raise ValueError('Google Sheets returned an HTML/login page instead of CSV (check Anyone with the link sharing)')
    reader = csv.reader(io.StringIO(clean_text))
    rows = [r for r in reader if any(c.strip() for c in r)]
    if len(rows) < 2:
        raise ValueError('Portfolio CSV is empty')

    def find_col(hdrs, *matchers):
        for matcher in matchers:
            for i, h in enumerate(hdrs):
                if matcher(h):
                    return i
        return -1

    header_idx = 0
    for candidate in range(min(5, len(rows))):
        hdrs = [h.strip().lower() for h in rows[candidate]]
        has_ticker = find_col(hdrs, lambda h: h in ('ticker', 'symbol'), lambda h: 'ticker' in h or 'symbol' in h) != -1
        has_qty = find_col(hdrs, lambda h: 'shares' in h or 'units' in h, lambda h: 'qty' in h or 'quantity' in h) != -1
        if has_ticker and has_qty:
            header_idx = candidate
            break

    headers = [h.strip().lower() for h in rows[header_idx]]
    idx_ticker = find_col(headers, lambda h: h in ('ticker', 'symbol'), lambda h: 'ticker' in h or 'symbol' in h)
    idx_class = find_col(headers, lambda h: 'asset class' in h, lambda h: 'market' in h or 'category' in h)
    idx_qty = find_col(headers, lambda h: 'shares' in h or 'units' in h, lambda h: 'qty' in h or 'quantity' in h)
    idx_cost = find_col(
        headers,
        lambda h: any(k in h for k in ('avg invest', 'avg cost', 'average cost', 'cost/unit')),
        lambda h: 'cost' in h and 'total' not in h and 'costthb' not in h,
    )
    idx_price = find_col(
        headers,
        lambda h: 'current price' in h,
        lambda h: 'market price' in h or 'last price' in h,
        lambda h: h == 'price',
    )
    idx_val_thb = find_col(headers, lambda h: 'current value thb' in h, lambda h: 'value thb' in h)
    idx_cost_thb = find_col(
        headers,
        lambda h: 'total invest costthb' in h or 'costthb' in h,
        lambda h: 'total cost' in h and 'thb' in h,
    )
    idx_pnl_pct = find_col(headers, lambda h: 'profit/loss (%)' in h)

    if idx_ticker == -1 or idx_qty == -1 or idx_cost == -1:
        raise ValueError('Required columns (Ticker, Shares/Units, avg invest) not found')

    items = []
    inferred_rates = []
    for cols in rows[header_idx + 1:]:
        if idx_ticker >= len(cols):
            continue
        raw_ticker = cols[idx_ticker].strip()
        if not raw_ticker or SUMMARY_ROW_RE.match(raw_ticker):
            continue
        qty = _num(cols[idx_qty]) if idx_qty < len(cols) else None
        cost = _num(cols[idx_cost]) if idx_cost < len(cols) else None
        if qty is None or qty <= 0 or cost is None or cost <= 0:
            continue

        asset_class = cols[idx_class].strip() if 0 <= idx_class < len(cols) else ''
        price = _num(cols[idx_price]) if 0 <= idx_price < len(cols) else None
        val_thb = _num(cols[idx_val_thb]) if 0 <= idx_val_thb < len(cols) else None
        cost_thb = _num(cols[idx_cost_thb]) if 0 <= idx_cost_thb < len(cols) else None
        raw_pnl_cell = cols[idx_pnl_pct].strip() if 0 <= idx_pnl_pct < len(cols) else ''
        pnl_pct = _num(raw_pnl_cell) if '%' in raw_pnl_cell else None

        symbol = raw_ticker.upper()
        currency = 'THB'
        if re.search(r'crypto', asset_class, re.I):
            if not (symbol.endswith('THB') and len(symbol) > 3):
                if re.search(r'\b(usd|usdt|us)\b', asset_class, re.I):
                    currency = 'USD'
                elif val_thb and val_thb > 0 and price and price > 0 and (val_thb / (qty * price)) > 15:
                    currency = 'USD'
                elif cost_thb and cost_thb > 0 and (cost_thb / (qty * cost)) > 15:
                    currency = 'USD'
        elif re.search(r'\bus\b', asset_class, re.I) or re.search(r'\s+US$', raw_ticker, re.I):
            currency = 'USD'
            symbol = re.sub(r'\s+US$', '', symbol).strip()
            if cost_thb and cost_thb > 0 and 0.5 <= (cost_thb / (qty * cost)) <= 2.0:
                currency = 'THB'
            elif val_thb and val_thb > 0 and price and price > 0 and 0.5 <= (val_thb / (qty * price)) <= 2.0:
                currency = 'THB'

        if currency == 'USD' and cost_thb and cost_thb > 0:
            rate = cost_thb / (qty * cost)
            if 20 < rate < 60:
                inferred_rates.append(rate)

        items.append({
            'symbol': symbol,
            'asset_class': asset_class or 'Other',
            'currency': currency,
            'qty': qty,
            'cost': cost,
            'price': price,
            'val_thb': val_thb,
            'cost_thb': cost_thb,
            'pnl_pct': pnl_pct,
        })

    usd_thb = sum(inferred_rates) / len(inferred_rates) if inferred_rates else 34.5
    enriched = []
    for it in items:
        cost_thb = it['cost_thb']
        if cost_thb is None or cost_thb <= 0:
            cost_thb = it['qty'] * it['cost'] * (usd_thb if it['currency'] == 'USD' else 1.0)
        val_thb = it['val_thb']
        if val_thb is None or val_thb <= 0:
            unit_val = it['price'] if (it['price'] and it['price'] > 0) else it['cost']
            val_thb = it['qty'] * unit_val * (usd_thb if it['currency'] == 'USD' else 1.0)
        pnl_thb = val_thb - cost_thb
        # Always compute pnl_pct from actual THB value/cost when cost_thb > 0 so percentage ratios never diverge
        pnl_pct = (pnl_thb / cost_thb * 100) if cost_thb > 0 else (it['pnl_pct'] if it['pnl_pct'] is not None else 0.0)
        enriched.append({
            **it,
            'cost_thb': cost_thb,
            'val_thb': val_thb,
            'pnl_thb': pnl_thb,
            'pnl_pct': pnl_pct,
        })

    total_cost = sum(x['cost_thb'] for x in enriched)
    total_value = sum(x['val_thb'] for x in enriched)
    total_pnl = total_value - total_cost
    total_pnl_pct = (total_pnl / total_cost * 100) if total_cost > 0 else 0.0

    for x in enriched:
        x['alloc_pct'] = (x['val_thb'] / total_value * 100) if total_value > 0 else 0.0
    enriched.sort(key=lambda x: x['alloc_pct'], reverse=True)

    return {
        'items': enriched,
        'total_cost_thb': total_cost,
        'total_value_thb': total_value,
        'total_pnl_thb': total_pnl,
        'total_pnl_pct': total_pnl_pct,
        'usd_thb': round(usd_thb, 2),
    }


def build_portfolio_flex(summary: dict, now: datetime | None = None) -> dict:
    local = (now or datetime.now(timezone.utc)).astimezone(BANGKOK)
    date_str = local.strftime('%d/%m/%Y · %H:%M น.')
    total_val = summary['total_value_thb']
    total_cost = summary['total_cost_thb']
    total_pnl = summary['total_pnl_thb']
    total_pct = summary['total_pnl_pct']
    pnl_color = '#00E676' if total_pnl >= 0 else '#FF5252'
    pnl_sign = '+' if total_pnl >= 0 else ''

    items = summary['items']
    top_items = items[:10]
    rest_count = max(0, len(items) - len(top_items))
    rest_pct = sum(x['alloc_pct'] for x in items[10:])

    rows = []
    for item in top_items:
        c = '#00E676' if item['pnl_pct'] >= 0 else '#FF5252'
        sign = '+' if item['pnl_pct'] >= 0 else ''
        bar_w = f"{min(100, max(3, round(item['alloc_pct'])))}%"
        rows.append({
            'type': 'box',
            'layout': 'vertical',
            'margin': 'sm',
            'contents': [
                {
                    'type': 'box',
                    'layout': 'horizontal',
                    'contents': [
                        {'type': 'text', 'text': item['symbol'], 'weight': 'bold', 'size': 'sm', 'color': '#F3F4F6', 'flex': 3},
                        {'type': 'text', 'text': f"{item['alloc_pct']:.1f}%", 'weight': 'bold', 'size': 'sm', 'color': '#A8F05F', 'align': 'end', 'flex': 2},
                        {'type': 'text', 'text': f"฿{item['val_thb']:,.0f}", 'size': 'xs', 'color': '#D1D5DB', 'align': 'end', 'flex': 3},
                        {'type': 'text', 'text': f"{sign}{item['pnl_pct']:.1f}%", 'size': 'xs', 'color': c, 'align': 'end', 'flex': 2},
                    ],
                },
                {
                    'type': 'box',
                    'layout': 'vertical',
                    'height': '4px',
                    'backgroundColor': '#111827',
                    'cornerRadius': '2px',
                    'margin': 'xs',
                    'contents': [
                        {
                            'type': 'box',
                            'layout': 'vertical',
                            'width': bar_w,
                            'height': '4px',
                            'backgroundColor': '#A8F05F',
                            'cornerRadius': '2px',
                            'contents': [],
                        }
                    ],
                },
            ],
        })

    if rest_count > 0:
        rows.append({
            'type': 'text',
            'text': f"และอีก {rest_count} สินทรัพย์ (รวม {rest_pct:.1f}%)",
            'size': 'xs',
            'color': '#9CA3AF',
            'margin': 'sm',
        })

    bubble = {
        'type': 'bubble',
        'size': 'mega',
        'styles': {
            'header': {'backgroundColor': '#0F172A'},
            'body': {'backgroundColor': '#111827'},
            'footer': {'backgroundColor': '#0F172A'},
        },
        'header': {
            'type': 'box',
            'layout': 'vertical',
            'paddingAll': '16px',
            'contents': [
                {'type': 'text', 'text': 'MARKETSCOPE PORTFOLIO', 'size': 'xxs', 'weight': 'bold', 'color': '#A8F05F'},
                {'type': 'text', 'text': '📊 สรุปพอร์ตการลงทุนประจำวัน', 'size': 'md', 'weight': 'bold', 'color': '#FFFFFF', 'margin': 'xs'},
                {'type': 'text', 'text': f"อัปเดต {date_str} · {len(items)} สินทรัพย์", 'size': 'xs', 'color': '#9CA3AF', 'margin': 'xs'},
            ],
        },
        'body': {
            'type': 'box',
            'layout': 'vertical',
            'paddingAll': '16px',
            'contents': [
                {
                    'type': 'box',
                    'layout': 'vertical',
                    'backgroundColor': '#1F2937',
                    'cornerRadius': '10px',
                    'paddingAll': '14px',
                    'contents': [
                        {'type': 'text', 'text': 'มูลค่าพอร์ตปัจจุบัน', 'size': 'xs', 'color': '#9CA3AF'},
                        {'type': 'text', 'text': f"฿{total_val:,.2f}", 'size': 'xl', 'weight': 'bold', 'color': '#FFFFFF', 'margin': 'xs'},
                        {
                            'type': 'box',
                            'layout': 'horizontal',
                            'margin': 'sm',
                            'contents': [
                                {'type': 'text', 'text': f"ทุน ฿{total_cost:,.0f}", 'size': 'xs', 'color': '#9CA3AF', 'flex': 2},
                                {'type': 'text', 'text': f"{pnl_sign}฿{abs(total_pnl):,.0f} ({pnl_sign}{abs(total_pct):.1f}%)", 'size': 'xs', 'weight': 'bold', 'color': pnl_color, 'align': 'end', 'flex': 3, 'adjustMode': 'shrink-to-fit'},
                            ],
                        },
                    ],
                },
                {'type': 'text', 'text': 'สัดส่วนสินทรัพย์ (Top 10)', 'size': 'xs', 'weight': 'bold', 'color': '#9CA3AF', 'margin': 'lg'},
                *rows,
            ],
        },
        'footer': {
            'type': 'box',
            'layout': 'vertical',
            'paddingAll': '12px',
            'contents': [
                {
                    'type': 'button',
                    'style': 'primary',
                    'color': '#A8F05F',
                    'action': {'type': 'uri', 'label': 'เปิดดูพอร์ตเต็มๆ บนเว็บ', 'uri': f'{SITE}/portfolio.html'},
                }
            ],
        },
    }

    return {
        'type': 'flex',
        'altText': f"📊 สรุปพอร์ต {local:%d/%m}: ฿{total_val:,.0f} ({pnl_sign}{total_pct:.2f}%)",
        'contents': bubble,
    }


def already_sent_today(state_path: Path, report_date: str) -> bool:
    if not state_path.exists():
        return False
    try:
        state = json.loads(state_path.read_text(encoding='utf-8'))
        return state.get('sentDate') == report_date
    except (OSError, ValueError, TypeError):
        return False


def send_once(state_path: Path, token: str, flex_msg: dict, report_date: str):
    if already_sent_today(state_path, report_date):
        print('Daily portfolio report already sent today; skipped.')
        return False

    broadcast_messages(
        token,
        [flex_msg],
        f'daily-portfolio/{report_date}',
        site=SITE,
        post_fn=requests.post,
        sleep_fn=time.sleep,
    )

    state_path.parent.mkdir(parents=True, exist_ok=True)
    state_path.write_text(json.dumps({'sentDate': report_date}, ensure_ascii=False), encoding='utf-8')
    print(f'Daily portfolio Flex report accepted: {report_date}')
    return True


def check_or_wait_schedule_time(
    now: datetime | None = None,
    target_hour: int = 8,
    target_minute: int = 0,
    min_hour: int = 6,
    min_minute: int = 0,
    max_hour: int = 23,
    max_minute: int = 59,
    sleep_fn=time.sleep,
) -> bool:
    """Check timing for scheduled GitHub Actions runs.

    Returns True if execution should proceed, False if skipped.
    If waking up before target_hour:target_minute (between min_hour:min_minute and target),
    sleeps until target time so data is fetched and sent exactly at 08:00 Bangkok.
    If waking up between 00:00-05:59 Bangkok, skips so a later cron trigger sends near 08:00.
    Severely delayed runs up to 23:59 Bangkok still deliver once per day (deduped by date).
    """
    current_utc = now or datetime.now(timezone.utc)
    local = current_utc.astimezone(BANGKOK)

    start_window = local.replace(hour=min_hour, minute=min_minute, second=0, microsecond=0)
    target_time = local.replace(hour=target_hour, minute=target_minute, second=0, microsecond=0)
    end_window = local.replace(hour=max_hour, minute=max_minute, second=59, microsecond=999999)

    if local < start_window or local > end_window:
        print(f"Scheduled run at {local.strftime('%H:%M:%S')} Bangkok is outside daily window ({min_hour:02d}:{min_minute:02d}-{max_hour:02d}:{max_minute:02d}); skipped.")
        return False

    if local < target_time:
        wait_seconds = (target_time - local).total_seconds()
        print(f"Scheduled run woke early at {local.strftime('%H:%M:%S')} Bangkok. Waiting {int(wait_seconds)}s until {target_time.strftime('%H:%M:%S')} Bangkok...")
        sleep_fn(max(0.0, wait_seconds))
        print(f"Reached {target_time.strftime('%H:%M:%S')} Bangkok. Proceeding with fresh portfolio fetch.")

    return True


def fetch_sheet_csv(csv_url: str, timeout: int = 30) -> str:
    last_err = None
    for attempt in range(3):
        try:
            resp = requests.get(csv_url, timeout=timeout)
            if resp.status_code >= 500 and attempt < 2:
                time.sleep(2 ** (attempt + 1))
                continue
            resp.raise_for_status()
            return resp.text
        except (requests.Timeout, requests.ConnectionError) as err:
            last_err = err
            if attempt == 2:
                raise
            time.sleep(2 ** (attempt + 1))
    raise last_err or RuntimeError('Failed to fetch Google Sheets CSV')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--state', type=Path, default=Path('.daily-portfolio-state/state.json'))
    parser.add_argument('--schedule-guard', action='store_true', help='Enforce 08:00 Bangkok morning wait/window')
    args = parser.parse_args()

    dry = args.dry_run or os.getenv('DRY_RUN', 'false').lower() == 'true'
    is_scheduled = (
        not dry and (
            args.schedule_guard or
            os.getenv('SCHEDULE_GUARD', 'false').lower() == 'true' or
            os.getenv('GITHUB_EVENT_NAME', '') == 'schedule'
        )
    )

    today_bangkok = datetime.now(timezone.utc).astimezone(BANGKOK).date().isoformat()
    if not dry and already_sent_today(args.state, today_bangkok):
        print('Daily portfolio report already sent today; skipped before waiting/fetching.')
        return

    sheet_url = os.getenv('PORTFOLIO_SHEET_URL', '').strip()
    if not sheet_url:
        print('PORTFOLIO_SHEET_URL secret is not configured; skipped.')
        return

    if is_scheduled:
        if not check_or_wait_schedule_time():
            return

    now = datetime.now(timezone.utc)
    report_date = now.astimezone(BANGKOK).date().isoformat()

    csv_url = parse_sheet_csv_url(sheet_url)
    csv_text = fetch_sheet_csv(csv_url, timeout=30)
    summary = parse_portfolio_csv(csv_text)
    print(f"Fetched {len(summary['items'])} holdings from Google Sheets (USD/THB ~{summary['usd_thb']}).")
    flex_msg = build_portfolio_flex(summary, now=now)

    if dry:
        print(json.dumps(flex_msg, ensure_ascii=False, indent=2))
        print('DRY RUN: no LINE message sent.')
        return

    token = os.getenv('LINE_CHANNEL_ACCESS_TOKEN', '')
    if not token:
        raise RuntimeError('LINE_CHANNEL_ACCESS_TOKEN secret is required')
    send_once(args.state, token, flex_msg, report_date)


if __name__ == '__main__':
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    main()
