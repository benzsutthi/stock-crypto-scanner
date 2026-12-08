"""Send confirmed daily watchlist signals; update state only after LINE accepts."""
import json
import os
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import requests
import yfinance as yf
from line_client import broadcast_messages
from technicals import analyze

SITE = 'https://benzsutthi.github.io/stock-crypto-scanner'
LONG_TERM_TYPES = {'dca-deep-value', 'dca-accumulate', 'dca-overheated', 'trend', 'relative-strength'}
DCA_ZONE_SIGNALS = {
    'deep-value': ('dca-deep-value', 'โซนสะสมเข้มข้น'),
    'accumulate': ('dca-accumulate', 'โซนทยอยสะสม'),
    'overheated': ('dca-overheated', 'โซนร้อนแรง/ชะลอซื้อ'),
}


def enrich_watchlist_signals(asset):
    """Append long-term DCA accumulation zone signal when an asset enters an actionable zone."""
    signals = list(asset.get('signals', []))
    zone = asset.get('accumulationZone')
    if zone in DCA_ZONE_SIGNALS:
        sig_type, title = DCA_ZONE_SIGNALS[zone]
        if not any(s.get('type') == sig_type for s in signals):
            score = asset.get('accumulationScore')
            label = f"{title} ({score}/100)" if isinstance(score, (int, float)) else title
            signals.append({'type': sig_type, 'label': label, 'description': label})
    return dict(asset, signals=signals)


def classify_horizon(signals):
    """Split signals into short-term (Swing) vs long-term (DCA/Trend) and return a Thai tag."""
    short_sigs = [s for s in signals if s.get('type') not in LONG_TERM_TYPES]
    long_sigs = [s for s in signals if s.get('type') in LONG_TERM_TYPES]
    if short_sigs and long_sigs:
        tag = '⚡🌱 สัญญาณระยะสั้น + ระยะยาว'
    elif long_sigs:
        tag = '🌱 สัญญาณระยะยาว (DCA/Trend)'
    else:
        tag = '⚡ สัญญาณระยะสั้น (Swing)'
    return tag, short_sigs, long_sigs


def format_watchlist_alert(asset, signals):
    tag, short_sigs, long_sigs = classify_horizon(signals)
    price = asset.get('price', 0)
    decimals = 4 if isinstance(price, (int, float)) and 0 < price < 1 else 2
    price_line = f"ราคา {price:,.{decimals}f} · RSI {asset.get('rsi', '—')}"
    if asset.get('accumulationLabel'):
        score = asset.get('accumulationScore')
        price_line += f" · DCA: {asset['accumulationLabel']}" + (f" ({score})" if isinstance(score, (int, float)) else '')
    lines = [
        f"{asset['market']} {asset['symbol']} · ปิด {asset['priceDate']}",
        f"[{tag}]",
        price_line,
    ]
    if short_sigs:
        lines.append('⚡ ระยะสั้น: ' + ' / '.join(s['label'] for s in short_sigs))
    if long_sigs:
        lines.append('🌱 ระยะยาว: ' + ' / '.join(s['label'] for s in long_sigs))
    return '\n'.join(lines)


def select_new(asset, state):
    key = f"{asset['market']}:{asset['symbol']}"
    previous = state.get(key, {})
    if asset['priceDate'] <= previous.get('date', ''):
        return []
    return [s for s in asset['signals'] if s['type'] not in previous.get('active', [])]


def send_watchlist_broadcast(token, text, retry_scope):
    if len(text) > 4900:
        raise RuntimeError('Watchlist report exceeds LINE limit; reduce watchlist size.')
    broadcast_messages(
        token,
        [{'type': 'text', 'text': text}],
        f'watchlist/{retry_scope}',
        site=SITE,
        post_fn=requests.post,
        sleep_fn=time.sleep,
    )


def main():
    token = os.environ.get('LINE_CHANNEL_ACCESS_TOKEN', '')
    watch = json.loads(os.environ.get('WATCHLIST_JSON') or '[]')
    market_filter = os.environ.get('ALERT_MARKET', 'All')
    path = Path(os.environ.get('ALERT_STATE_PATH', '.alert-state/state.json'))
    if not watch:
        print('Watchlist empty; no alerts requested.')
        path.parent.mkdir(parents=True, exist_ok=True)
        if not path.exists():
            path.write_text('{}', encoding='utf-8')
        return
    if not token:
        raise RuntimeError('LINE_CHANNEL_ACCESS_TOKEN secret is required')
    state = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
    updated = dict(state)
    messages = []
    for key in dict.fromkeys(watch):
        market, symbol = key.split(':', 1)
        if market not in ('Thai', 'US', 'Crypto'):
            raise ValueError(f'Invalid market: {market}')
        if market_filter != 'All' and market not in (market_filter, 'Crypto'):
            continue
        ticker = symbol+'.BK' if market == 'Thai' else symbol+'-USD' if market == 'Crypto' else symbol
        frame = yf.Ticker(ticker).history(period='1y', interval='1d', auto_adjust=True)
        if frame.empty:
            print(f'Unavailable: {ticker}'); continue
        frame = frame[~frame.index.duplicated(keep='last')].sort_index()
        tz = 'Asia/Bangkok' if market == 'Thai' else 'America/New_York' if market == 'US' else 'UTC'
        now = datetime.now(ZoneInfo(tz))
        cutoff = (17, 15) if market == 'Thai' else (16, 30) if market == 'US' else (24, 0)
        if (now.hour, now.minute) < cutoff:
            frame = frame.loc[[stamp.date() < now.date() for stamp in frame.index]]
        frame = frame.dropna(subset=['Close', 'High', 'Low', 'Volume'])
        if len(frame) < 50:
            continue
        if (now.date() - frame.index[-1].date()).days > 4:
            print(f'Skipping stale daily quote: {ticker}')
            continue
        asset = enrich_watchlist_signals(
            dict(market=market, symbol=symbol, priceDate=frame.index[-1].date().isoformat(),
                 **analyze(frame, volume_basis='quote' if market == 'Crypto' else 'base'))
        )
        if asset['priceDate'] <= state.get(key, {}).get('date', ''):
            continue
        signals = select_new(asset, state)
        if signals:
            messages.append(format_watchlist_alert(asset, signals))
        updated[key] = {'date': asset['priceDate'], 'active': [s['type'] for s in asset['signals']]}
    # Single request prevents partially sent batches from being replayed.
    if messages:
        text = 'MarketScope · สัญญาณใหม่ใน Watchlist\n\n' + '\n\n'.join(messages)
        report_date = datetime.now(timezone.utc).astimezone(ZoneInfo('Asia/Bangkok')).date().isoformat()
        send_watchlist_broadcast(token, text, f'{market_filter}/{report_date}')
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(updated, ensure_ascii=False), encoding='utf-8')
    print(f'Sent {len(messages)} watchlist notifications.')


if __name__ == '__main__':
    main()
