"""Fetch US Spot Bitcoin, Ethereum, Solana & XRP ETF daily net flows (Farside Investors / XRP Insights) and live ETF market activity (Yahoo Finance)."""
import argparse
import csv
import io
import json
import math
import re
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path

import requests
import yfinance as yf

SITE = 'https://benzsutthi.github.io/stock-crypto-scanner'
ASSET_KEYS = ('BTC', 'ETH', 'SOL', 'XRP')
FARSIDE_URLS = {
    'BTC': 'https://farside.co.uk/btc/',
    'ETH': 'https://farside.co.uk/eth/',
    'SOL': 'https://farside.co.uk/sol/',
}
XRP_INSIGHTS_TOTALS_CSV = 'https://xrp-insights.com/data/xrp-etf-totals.csv'
XRP_INSIGHTS_FLOWS_CSV = 'https://xrp-insights.com/data/xrp-etf-flows.csv'
ASKCLASH_URLS = {
    'XRP': 'https://askclash.ai/tools/xrp-etf-flows',
}
SPOT_ETF_TICKERS = {
    'BTC': ['IBIT', 'FBTC', 'ARKB', 'BITB', 'GBTC'],
    'ETH': ['ETHA', 'FETH', 'ETHE'],
    'SOL': ['BSOL', 'FSOL', 'GSOL', 'VSOL', 'SOEZ', 'TSOL'],
    'XRP': ['XRP', 'XRPZ', 'XRPC', 'GXRP', 'TOXR', 'XRPR'],
}
SUMMARY_LABELS = {'total', 'average', 'maximum', 'minimum', 'date', ''}


class _TableParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tables = []
        self._table = None
        self._row = None
        self._cell = None

    def handle_starttag(self, tag, attrs):
        if tag == 'table':
            self._table = []
        elif tag == 'tr' and self._table is not None:
            self._row = []
        elif tag in ('td', 'th') and self._row is not None:
            self._cell = []

    def handle_data(self, data):
        if self._cell is not None:
            self._cell.append(data)

    def handle_endtag(self, tag):
        if tag in ('td', 'th') and self._cell is not None:
            self._row.append(''.join(self._cell).strip())
            self._cell = None
        elif tag == 'tr' and self._row is not None:
            if any(self._row):
                self._table.append(self._row)
            self._row = None
        elif tag == 'table' and self._table is not None:
            if self._table:
                self.tables.append(self._table)
            self._table = None


def _parse_flow_num(raw: str) -> float | None:
    text = (raw or '').strip().replace(',', '').replace('$', '').replace(' ', '')
    if not text or text in ('-', '–', '—', '0.0', '0'):
        return 0.0 if text in ('0', '0.0') else None
    neg = text.startswith('(') and text.endswith(')')
    if neg:
        text = text[1:-1]
    try:
        val = float(text)
        if not math.isfinite(val):
            return None
        return -abs(val) if neg else val
    except ValueError:
        return None


def _parse_usd_m(raw: str) -> float | None:
    """Parse dollar flow strings like '+$2.92M', '-$993.56K', '$1.2B', '$0' into US$ millions."""
    text = re.sub(r'\s+', '', (raw or '').strip()).replace(',', '')
    if not text or text in ('-', '–', '—', 'N/A', 'n/a'):
        return None
    neg = False
    if text.startswith('(') and text.endswith(')'):
        neg = True
        text = text[1:-1]
    if text.startswith('-'):
        neg = True
        text = text[1:]
    elif text.startswith('+'):
        text = text[1:]
    text = text.replace('$', '')
    if not text:
        return None
    mult = 1.0
    suffix = text[-1].upper()
    if suffix == 'M':
        mult = 1.0
        text = text[:-1]
    elif suffix == 'K':
        mult = 0.001
        text = text[:-1]
    elif suffix == 'B':
        mult = 1000.0
        text = text[:-1]
    try:
        val = float(text) * mult
        if not math.isfinite(val):
            return None
        return -abs(val) if neg and val != 0 else val
    except ValueError:
        return None


def _parse_farside_date(raw: str) -> str | None:
    text = re.sub(r'\s+', ' ', (raw or '').strip())
    for fmt in ('%d %b %Y', '%d %B %Y', '%B %d, %Y', '%b %d, %Y', '%Y-%m-%d', '%d/%m/%Y'):
        try:
            return datetime.strptime(text, fmt).date().isoformat()
        except ValueError:
            continue
    return None


def parse_farside_html(html_text: str) -> list[dict]:
    """Parse Farside Investors ETF flow HTML table into sorted daily records (US$ millions)."""
    parser = _TableParser()
    parser.feed(html_text or '')

    best_rows = []
    for table in parser.tables:
        header_idx = None
        headers = []
        for i, row in enumerate(table[:4]):
            low = [c.lower() for c in row]
            if any('total' in c for c in low) and len(row) >= 4:
                header_idx = i
                headers = [c.strip() for c in row]
                break
        if header_idx is None:
            continue

        total_idx = next((i for i, h in enumerate(headers) if h.lower() == 'total'), len(headers) - 1)
        parsed = []
        for row in table[header_idx + 1:]:
            if len(row) <= total_idx:
                continue
            first = row[0].strip()
            if first.lower() in SUMMARY_LABELS:
                continue
            iso = _parse_farside_date(first)
            if not iso:
                continue
            total_val = _parse_flow_num(row[total_idx])
            if total_val is None:
                continue
            funds = {}
            for col_idx in range(1, total_idx):
                ticker = headers[col_idx].upper() if col_idx < len(headers) else ''
                if not ticker or ticker in ('DATE', 'TOTAL', 'FEE'):
                    continue
                val = _parse_flow_num(row[col_idx])
                if val is not None:
                    funds[ticker] = round(val, 2)
            parsed.append({'date': iso, 'total': round(total_val, 2), 'funds': funds})
        if len(parsed) > len(best_rows):
            best_rows = parsed

    by_date = {r['date']: r for r in best_rows}
    return [by_date[d] for d in sorted(by_date)]


def summarize_flows(records: list[dict], source: str = 'Farside Investors') -> dict | None:
    if not records:
        return None
    ordered = sorted(records, key=lambda r: r['date'])
    pending_date = None
    while len(ordered) > 1 and ordered[-1]['total'] == 0 and not (ordered[-1].get('funds') or {}):
        pending_date = ordered.pop()['date']

    recent = ordered[-14:]
    latest = ordered[-1]
    flow_5d = round(sum(r['total'] for r in ordered[-5:]), 2)
    flow_14d = round(sum(r['total'] for r in recent), 2)

    streak = 0
    if latest['total'] != 0:
        sign = 1 if latest['total'] > 0 else -1
        for r in reversed(ordered):
            if (r['total'] > 0 and sign > 0) or (r['total'] < 0 and sign < 0):
                streak += sign
            else:
                break

    top_funds = sorted(
        [{'ticker': k, 'flow': v} for k, v in (latest.get('funds') or {}).items() if v != 0],
        key=lambda x: abs(x['flow']),
        reverse=True,
    )[:6]

    out = {
        'latestDate': latest['date'],
        'latestNetFlow': latest['total'],
        'flow5d': flow_5d,
        'flow14d': flow_14d,
        'streakDays': streak,
        'topFunds': top_funds,
        'recent': [{'date': r['date'], 'total': r['total']} for r in recent],
        'unit': 'USD_M',
        'source': source,
    }
    if pending_date:
        out['pendingDate'] = pending_date
    return out


def parse_xrp_insights_csv(totals_csv: str, flows_csv: str | None = None) -> list[dict]:
    """Parse XRP Insights official daily totals & per-fund CSV feeds into daily records (US$ millions)."""
    funds_by_date: dict[str, dict[str, float]] = {}
    if flows_csv:
        for row in csv.DictReader(io.StringIO(flows_csv)):
            iso = (row.get('date') or '').strip()
            ticker = (row.get('ticker') or '').strip().upper()
            status = (row.get('flow_status') or '').strip().lower()
            raw_usd = (row.get('flow_usd') or '').strip()
            if not iso or not ticker or status in ('initial', 'excluded') or not raw_usd:
                continue
            try:
                val_m = round(float(raw_usd) / 1_000_000, 2)
            except ValueError:
                continue
            if math.isfinite(val_m):
                funds_by_date.setdefault(iso, {})[ticker] = val_m

    records = []
    for row in csv.DictReader(io.StringIO(totals_csv or '')):
        iso = (row.get('date') or '').strip()
        raw_usd = (row.get('net_flow_usd') or '').strip()
        row_status = (row.get('row_status') or '').strip().lower()
        if not iso or not raw_usd:
            continue
        try:
            val_m = round(float(raw_usd) / 1_000_000, 2)
        except ValueError:
            continue
        if not math.isfinite(val_m):
            continue
        if row_status == 'provisional' and val_m == 0:
            continue
        records.append({
            'date': iso,
            'total': val_m,
            'funds': funds_by_date.get(iso, {}),
        })

    by_date = {r['date']: r for r in records}
    return [by_date[d] for d in sorted(by_date)]


def parse_askclash_html(html_text: str) -> list[dict]:
    """Parse AskClash ETF flow HTML tables into sorted daily records (US$ millions)."""
    parser = _TableParser()
    parser.feed(html_text or '')

    session_rows = []
    latest_funds = {}
    for table in parser.tables:
        if len(table) < 2:
            continue
        headers = [c.strip().lower() for c in table[0]]
        if any('session' in h for h in headers) and any('net flow' in h for h in headers):
            date_idx = next((i for i, h in enumerate(headers) if 'session' in h), 0)
            flow_idx = next((i for i, h in enumerate(headers) if 'net flow' in h), 1)
            parsed = []
            for row in table[1:]:
                if len(row) <= max(date_idx, flow_idx):
                    continue
                iso = _parse_farside_date(row[date_idx])
                val = _parse_usd_m(row[flow_idx])
                if iso and val is not None:
                    parsed.append({'date': iso, 'total': round(val, 2), 'funds': {}})
            if len(parsed) > len(session_rows):
                session_rows = parsed
        elif any(h == 'fund' or 'fund' in h for h in headers) and any('latest' in h for h in headers):
            fund_idx = next((i for i, h in enumerate(headers) if 'fund' in h), 0)
            flow_idx = next((i for i, h in enumerate(headers) if 'latest' in h), 1)
            for row in table[1:]:
                if len(row) <= max(fund_idx, flow_idx):
                    continue
                raw_name = row[fund_idx].strip()
                ticker = re.split(r'[·•|\s]+', raw_name)[0].upper()
                val = _parse_usd_m(row[flow_idx])
                if ticker and val is not None:
                    latest_funds[ticker] = round(val, 2)

    by_date = {r['date']: r for r in session_rows}
    ordered = [by_date[d] for d in sorted(by_date)]
    if ordered and latest_funds:
        ordered[-1]['funds'] = latest_funds
    return ordered


def _http_headers() -> dict[str, str]:
    return {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept': 'text/html,text/csv,application/json,*/*;q=0.8',
    }


def fetch_farside_flows(asset_key: str) -> dict | None:
    url = FARSIDE_URLS[asset_key]
    resp = requests.get(url, headers=_http_headers(), timeout=20)
    resp.raise_for_status()
    records = parse_farside_html(resp.text)
    return summarize_flows(records, source=f'Farside Investors ({url})')


def fetch_xrp_insights_flows() -> dict | None:
    resp_totals = requests.get(XRP_INSIGHTS_TOTALS_CSV, headers=_http_headers(), timeout=20)
    resp_totals.raise_for_status()
    flows_csv = None
    try:
        resp_flows = requests.get(XRP_INSIGHTS_FLOWS_CSV, headers=_http_headers(), timeout=20)
        if resp_flows.ok:
            flows_csv = resp_flows.text
    except Exception as err:
        print(f'XRP Insights per-fund CSV unavailable: {err}')
    records = parse_xrp_insights_csv(resp_totals.text, flows_csv)
    return summarize_flows(records, source='XRP Insights (https://xrp-insights.com/data)')


def fetch_askclash_flows(asset_key: str) -> dict | None:
    url = ASKCLASH_URLS[asset_key]
    resp = requests.get(url, headers=_http_headers(), timeout=20)
    resp.raise_for_status()
    records = parse_askclash_html(resp.text)
    return summarize_flows(records, source=f'AskClash ({url})')


def fetch_asset_flows(asset_key: str) -> dict | None:
    if asset_key == 'XRP':
        try:
            data = fetch_xrp_insights_flows()
            if data:
                return data
        except Exception as err:
            print(f'XRP Insights flow fetch unavailable: {err}')
    if asset_key in ASKCLASH_URLS:
        try:
            data = fetch_askclash_flows(asset_key)
            if data:
                return data
        except Exception as err:
            print(f'{asset_key} AskClash flow fetch unavailable: {err}')
    if asset_key in FARSIDE_URLS:
        return fetch_farside_flows(asset_key)
    return None


def fetch_spot_etf_activity(tickers: list[str]) -> list[dict]:
    """Fetch live US Spot Crypto ETF price, % change, and daily dollar volume from Yahoo Finance."""
    if not tickers:
        return []
    out = []
    try:
        df = yf.download(tickers, period='5d', interval='1d', group_by='ticker', auto_adjust=True, progress=False, timeout=20)
        for sym in tickers:
            try:
                sub = df[sym] if len(tickers) > 1 and sym in df.columns.get_level_values(0) else df
                sub = sub.dropna(subset=['Close'])
                if len(sub) < 2:
                    continue
                close = float(sub['Close'].iloc[-1])
                prev = float(sub['Close'].iloc[-2])
                vol = float(sub['Volume'].iloc[-1]) if 'Volume' in sub else 0.0
                if not (math.isfinite(close) and close > 0 and math.isfinite(prev) and prev > 0):
                    continue
                dollar_vol_m = round((close * vol) / 1_000_000, 2) if math.isfinite(vol) and vol > 0 else None
                out.append({
                    'ticker': sym,
                    'price': round(close, 2),
                    'changePct': round((close / prev - 1) * 100, 2),
                    'dollarVolumeM': dollar_vol_m,
                    'date': sub.index[-1].date().isoformat(),
                })
            except Exception:
                continue
    except Exception:
        return []
    return out


def read_previous(path: Path | None) -> dict:
    if path and path.exists():
        try:
            data = json.loads(path.read_text(encoding='utf-8'))
            if isinstance(data, dict):
                return data
        except (OSError, ValueError):
            pass
    return {}


def build_snapshot(output: Path, previous_path: Path | None = None) -> dict:
    previous = read_previous(previous_path)
    if not previous:
        try:
            resp = requests.get(f'{SITE}/data/etf_flows.json', timeout=10)
            if resp.ok:
                previous = resp.json()
        except Exception:
            previous = {}

    now_iso = datetime.now(timezone.utc).isoformat()
    result = {
        'generatedAt': now_iso,
        'refreshMinutes': 30,
        'assets': {},
    }

    for key in ASSET_KEYS:
        flow_data = None
        flow_error = None
        try:
            flow_data = fetch_asset_flows(key)
        except Exception as err:
            flow_error = str(err)
            print(f'{key} ETF flow fetch unavailable: {err}')

        prev_asset = previous.get('assets', {}).get(key, {}) if isinstance(previous, dict) else {}
        if not flow_data and prev_asset.get('flows'):
            flow_data = dict(prev_asset['flows'], stale=True)

        market_activity = fetch_spot_etf_activity(SPOT_ETF_TICKERS[key])
        if not market_activity and prev_asset.get('etfMarket'):
            market_activity = prev_asset['etfMarket']

        result['assets'][key] = {
            'flows': flow_data,
            'etfMarket': market_activity,
            'updateError': flow_error if not flow_data else None,
        }

    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':'), allow_nan=False), encoding='utf-8')
    statuses = ', '.join(f"{k} flows: {'ok' if result['assets'][k]['flows'] else 'none'}" for k in ASSET_KEYS)
    print(f'Saved Crypto ETF flows snapshot ({statuses}).')
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path, default=Path('data/etf_flows.json'))
    parser.add_argument('--previous', type=Path)
    args = parser.parse_args()
    build_snapshot(args.output, args.previous)
