"""Build a daily stock quote/technical snapshot consumed by the static screener."""
import argparse
import json
import math
from datetime import datetime, timezone, timedelta
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

import pandas as pd
import yfinance as yf
import requests

from config import THAI_STOCKS, US_STOCKS
from technicals import analyze
from zoneinfo import ZoneInfo
from refresh_policy import ANALYSIS_VERSION, read_previous, stock_session, market_open, reusable, overlay_quote
from market_history import clean_history
from quality_metrics import return_history, attach_quality
from benchmarks import fetch_benchmark
from market_holidays import is_trading_day

FUNDAMENTALS_TTL = timedelta(hours=72)
MAX_FUNDAMENTALS_PER_RUN = 80
FUNDAMENTAL_KEYS = ('trailingPE', 'forwardPE', 'dividendYield', 'roe', 'marketCap', 'sector', 'fundamentalsCheckedAt')


def apply_dca_quality_guardrail(asset: dict) -> dict:
    """Adjust accumulationScore for fundamental, liquidity & RS quality to surface genuine quality DCA picks."""
    base_score = asset.get('accumulationScore')
    if not isinstance(base_score, (int, float)) or isinstance(base_score, bool):
        return asset
    raw = asset.get('baseAccumulationScore', base_score)
    asset['baseAccumulationScore'] = int(round(raw))
    adj = 0
    warnings = []

    roe = asset.get('roe')
    has_strong_roe = False
    if isinstance(roe, (int, float)) and not isinstance(roe, bool):
        if roe < 0:
            adj -= 15
            warnings.append('ROE ติดลบ')
        elif roe < 5:
            adj -= 3
        elif roe >= 20:
            adj += 8
            has_strong_roe = True
        elif roe >= 12:
            adj += 5
            has_strong_roe = True
        else:
            adj += 2

    pe = asset.get('trailingPE')
    has_healthy_pe = False
    if isinstance(pe, (int, float)) and not isinstance(pe, bool):
        if pe <= 0 or pe > 55:
            adj -= 8
            warnings.append('P/E สูงเกิน/ขาดทุน')
        elif 4 <= pe <= 22:
            adj += 4
            has_healthy_pe = True
        elif pe <= 35:
            adj += 2

    div = asset.get('dividendYield')
    has_good_div = False
    if isinstance(div, (int, float)) and not isinstance(div, bool):
        if div >= 3.0:
            adj += 4
            has_good_div = True
        elif div >= 1.5:
            adj += 2

    if asset.get('liquidityPassed') is True:
        adj += 4
    elif asset.get('liquidityPassed') is False:
        adj -= 12
        warnings.append('สภาพคล่องต่ำกว่าเกณฑ์')

    rs60 = asset.get('relativeStrength60')
    if isinstance(rs60, (int, float)) and not isinstance(rs60, bool):
        if rs60 >= 5:
            adj += 4
        elif rs60 <= -25:
            adj -= 6
            warnings.append('อ่อนแอกว่าตลาดมาก')

    # Cap total bonus at +18 so only elite quality + deep value reaches 95-98
    adj = max(-32, min(18, adj))
    score = max(0, min(98, int(round(raw + adj))))
    if score >= 75:
        zone, label = 'deep-value', 'สะสมเข้มข้น · Deep Value'
    elif score >= 58:
        zone, label = 'accumulate', 'ทยอยสะสม · Accumulate'
    elif score >= 38:
        zone, label = 'fair', 'DCA ปกติ · Fair'
    else:
        zone, label = 'overheated', 'ชะลอ/ร้อนแรง · Overheated'

    asset['accumulationScore'] = score
    asset['accumulationZone'] = zone
    asset['accumulationLabel'] = label
    if warnings:
        asset['dcaQualityWarning'] = ' · '.join(warnings)
        asset['dcaQualityTier'] = 'caution'
    else:
        asset.pop('dcaQualityWarning', None)
        is_high = bool(asset.get('liquidityPassed')) and (has_strong_roe or (has_good_div and has_healthy_pe))
        asset['dcaQualityTier'] = 'high' if is_high else 'standard'
    return asset


def _finite_num(value):
    try:
        if isinstance(value, bool) or value is None:
            return None
        num = float(value)
        return num if math.isfinite(num) else None
    except (ValueError, TypeError):
        return None


def extract_fundamentals(info) -> dict:
    if not isinstance(info, dict):
        return {}
    out = {}
    tpe = _finite_num(info.get('trailingPE'))
    if tpe is not None and 0 < tpe < 1000:
        out['trailingPE'] = round(tpe, 2)
    fpe = _finite_num(info.get('forwardPE'))
    if fpe is not None and 0 < fpe < 1000:
        out['forwardPE'] = round(fpe, 2)
    # Prefer trailingAnnualDividendYield (consistently decimal e.g. 0.032 -> 3.2%)
    raw_div = _finite_num(info.get('trailingAnnualDividendYield'))
    if raw_div is not None and 0 < raw_div <= 0.35:
        out['dividendYield'] = round(raw_div * 100, 2)
    else:
        dy = _finite_num(info.get('dividendYield'))
        if dy is not None and 0 < dy <= 0.35:
            out['dividendYield'] = round(dy * 100, 2)
        elif dy is not None and 0.35 < dy <= 35:
            out['dividendYield'] = round(dy, 2)
    roe = _finite_num(info.get('returnOnEquity'))
    if roe is not None and -2.0 <= roe <= 5.0:
        out['roe'] = round(roe * 100, 2)
    mcap = _finite_num(info.get('marketCap'))
    if mcap is not None and mcap > 0:
        out['marketCap'] = round(mcap, 0)
    sector = info.get('sector')
    if isinstance(sector, str) and sector.strip():
        out['sector'] = sector.strip()
    return out


def fundamentals_fresh(asset, now_utc) -> bool:
    if not isinstance(asset, dict) or not asset.get('fundamentalsCheckedAt'):
        return False
    try:
        checked = datetime.fromisoformat(asset['fundamentalsCheckedAt'].replace('Z', '+00:00'))
        age = now_utc - checked
        return timedelta(0) <= age < FUNDAMENTALS_TTL
    except (ValueError, TypeError, AttributeError):
        return False


def fetch_fundamentals(symbol: str) -> dict:
    try:
        info = yf.Ticker(symbol).get_info()
        return extract_fundamentals(info)
    except Exception:
        return {}


def confirmed_stock(frame, market, now=None):
    now = now or datetime.now(ZoneInfo('Asia/Bangkok' if market == 'Thai' else 'America/New_York'))
    frame = clean_history(frame)
    if frame.empty:
        return frame
    cutoff = now.date()
    close_time = (17, 15) if market == 'Thai' else (16, 30)
    if (now.hour, now.minute) < close_time:
        cutoff -= timedelta(days=1)
    return frame.loc[[stamp.date() <= cutoff for stamp in frame.index]]


def stock_history_stale(price_date, market, now=None):
    now = now or datetime.now(ZoneInfo('Asia/Bangkok' if market == 'Thai' else 'America/New_York'))
    expected = now.date()
    if (now.hour, now.minute) < ((17, 15) if market == 'Thai' else (16, 30)):
        expected -= timedelta(days=1)
    while not is_trading_day(expected, market):
        expected -= timedelta(days=1)
    return price_date < expected


def extract_ticker_frame(downloaded: pd.DataFrame, symbol: str) -> pd.DataFrame:
    if downloaded.empty:
        return pd.DataFrame()
    if isinstance(downloaded.columns, pd.MultiIndex):
        for level in range(downloaded.columns.nlevels):
            if symbol in downloaded.columns.get_level_values(level):
                return downloaded.xs(symbol, axis=1, level=level, drop_level=True)
        return pd.DataFrame()
    return downloaded


def build_snapshot(output: Path, previous_path=None, include_fundamentals: bool = False) -> dict:
    symbols = list(dict.fromkeys([*US_STOCKS, *THAI_STOCKS]))
    previous = read_previous(previous_path)
    cached = {(a['market'], a['symbol']): a for a in previous.get('assets', [])}
    now_utc = datetime.now(timezone.utc)
    targets = {market: stock_session(market, now_utc) for market in ('Thai', 'US')}
    benchmarks = {market:fetch_benchmark(symbol,name,market,previous.get('benchmarks',{}).get(market))
                  for market,symbol,name in [('Thai','^SET.BK','SET'),('US','^GSPC','S&P 500')]}
    thai_set = set(THAI_STOCKS)
    needed = [s for s in symbols if not reusable(cached.get(('Thai' if s in thai_set else 'US', s.removesuffix('.BK'))), targets['Thai' if s in thai_set else 'US'], now_utc) or cached.get(('Thai' if s in thai_set else 'US', s.removesuffix('.BK')), {}).get('updateError') or cached.get(('Thai' if s in thai_set else 'US', s.removesuffix('.BK')), {}).get('analysisVersion') != ANALYSIS_VERSION]
    print(f"Refreshing {len(needed)} daily histories; reusing {len(symbols)-len(needed)}.")
    downloaded = pd.DataFrame()
    if needed:
        if len(needed) <= 50:
            try:
                downloaded = yf.download(
                    tickers=needed,
                    period="1y",
                    interval="1d",
                    group_by="ticker",
                    auto_adjust=True,
                    threads=8,
                    progress=False,
                    timeout=30,
                )
            except Exception as error:
                print(f'Batch download failed; retrying individually: {error}')
                downloaded = pd.DataFrame()
        else:
            chunks = []
            for start in range(0, len(needed), 50):
                batch = needed[start:start + 50]
                try:
                    part = yf.download(
                        tickers=batch,
                        period="1y",
                        interval="1d",
                        group_by="ticker",
                        auto_adjust=True,
                        threads=6,
                        progress=False,
                        timeout=30,
                    )
                    if not part.empty:
                        chunks.append(part)
                except Exception as error:
                    print(f'Batch chunk {start}-{start + len(batch)} failed; will retry individually: {error}')
            if chunks:
                downloaded = pd.concat(chunks, axis=1)

    frames = {}
    retry_symbols = []
    for symbol in needed:
        market = 'Thai' if symbol in thai_set else 'US'
        frame = extract_ticker_frame(downloaded, symbol)
        if isinstance(frame.columns, pd.MultiIndex):
            frame.columns = frame.columns.get_level_values(-1)
        frames[symbol] = confirmed_stock(frame, market)
        if len(frames[symbol]) < 50 or stock_history_stale(frames[symbol].index[-1].date(), market):
            retry_symbols.append(symbol)
    def retry_history(symbol):
        market = 'Thai' if symbol in thai_set else 'US'
        try:
            return symbol, confirmed_stock(yf.Ticker(symbol).history(period='1y', interval='1d', auto_adjust=True, timeout=20), market)
        except Exception as error:
            print(f'{symbol}: retry failed: {error}')
            return symbol, pd.DataFrame()
    with ThreadPoolExecutor(max_workers=8) as executor:
        for symbol, retry in executor.map(retry_history, retry_symbols):
            old_frame = frames[symbol]
            if len(retry) >= 50 and (old_frame.empty or retry.index[-1].date() >= old_frame.index[-1].date()):
                frames[symbol] = retry

    assets = []
    failed = []
    for symbol in symbols:
        market = "Thai" if symbol in thai_set else "US"
        old = cached.get((market, symbol.removesuffix('.BK')))
        if symbol not in needed:
            reused = dict(old)
            reused['historyStale'] = stock_history_stale(datetime.fromisoformat(reused['priceDate']).date(), market)
            if reused['historyStale']:
                reused['earlyCycle'] = False
                reused['signals'] = [s for s in reused.get('signals', []) if s['type'] != 'early-cycle']
            assets.append(reused)
            continue
        frame = frames[symbol]
        if len(frame) < 50:
            failed.append(symbol)
            continue

        market = "Thai" if symbol in thai_set else "US"
        result = analyze(frame)
        if not result:
            failed.append(symbol)
            continue
        stale = stock_history_stale(frame.index[-1].date(), market)
        if stale:
            result['earlyCycle'] = False
            result['signals'] = [s for s in result['signals'] if s['type'] != 'early-cycle']
        assets.append({
            "market": market,
            "symbol": symbol.removesuffix(".BK"),
            "name": symbol.removesuffix(".BK"),
            "currency": "THB" if market == "Thai" else "USD",
            **result,
            "techPrice": result['price'],
            "previousClose": float(frame.Close.iloc[-2]),
            "priceDate": frame.index[-1].date().isoformat(),
            "historyCheckedAt": now_utc.isoformat(),
            "analysisVersion": ANALYSIS_VERSION,
            "historyTarget": targets[market],
            "quoteAt": None,
            "quoteDate": frame.index[-1].date().isoformat(),
            "quoteType": "daily-close",
            "historyStale": stale,
            "priceSource": "Yahoo Finance adjusted daily close",
            "priceBasis": "adjusted-close",
            "returnHistory": return_history(frame),
            "liquidityCurrency": "THB" if market == 'Thai' else 'USD',
        })

    # A partial provider outage must not silently remove previously listed stocks.
    if failed:
        try:
            previous_assets = dict(cached)
            if not all(('Thai' if s in thai_set else 'US', s.removesuffix('.BK')) in previous_assets for s in failed):
                response = requests.get('https://benzsutthi.github.io/stock-crypto-scanner/data/stocks.json', timeout=15)
                response.raise_for_status()
                published = {(a['market'], a['symbol']): a for a in response.json()['assets']}
                previous_assets = {**published, **previous_assets}
            for symbol in failed:
                key = ('Thai' if symbol in thai_set else 'US', symbol.removesuffix('.BK'))
                if key in previous_assets:
                    asset = dict(previous_assets[key], updateError='Using previously published data', historyStale=True, earlyCycle=False)
                    asset['signals'] = [s for s in asset.get('signals', []) if s['type'] != 'early-cycle']
                    assets.append(asset)
        except (requests.RequestException, ValueError, KeyError, TypeError) as error:
            print(f'Previous stock snapshot unavailable: {error}')

    if not assets or not all(any(asset['market'] == market for asset in assets) for market in ('US', 'Thai')):
        raise RuntimeError("No stock data was returned by Yahoo Finance; refusing to publish an empty snapshot.")

    assets = [attach_quality(asset,benchmarks[asset['market']]) for asset in assets]

    # Carry forward cached fundamentals (72h TTL) and refresh stale/missing ones in bounded batches.
    stale_fund_indices = []
    for i, asset in enumerate(assets):
        old = cached.get((asset['market'], asset['symbol']))
        if old:
            for k in FUNDAMENTAL_KEYS:
                if k in old and k not in asset:
                    asset[k] = old[k]
        if include_fundamentals and not fundamentals_fresh(asset, now_utc):
            stale_fund_indices.append(i)
    batch_indices = stale_fund_indices[:MAX_FUNDAMENTALS_PER_RUN]
    if batch_indices:
        def _load_fund(idx):
            a = assets[idx]
            ticker = a['symbol'] + '.BK' if a['market'] == 'Thai' else a['symbol']
            return idx, fetch_fundamentals(ticker)
        refreshed = 0
        with ThreadPoolExecutor(max_workers=6) as executor:
            for idx, fund in executor.map(_load_fund, batch_indices):
                if fund:
                    assets[idx].update(fund)
                    assets[idx]['fundamentalsCheckedAt'] = now_utc.isoformat()
                    refreshed += 1
        print(f"Fundamentals refreshed for {refreshed}/{len(batch_indices)} stocks (pending {max(0, len(stale_fund_indices) - len(batch_indices))}).")

    for asset in assets:
        apply_dca_quality_guardrail(asset)

    active = [a for a in assets if market_open(a['market'], now_utc) and 'previousClose' in a]
    quote_tickers = [a['symbol']+'.BK' if a['market']=='Thai' else a['symbol'] for a in active]
    quote_data = yf.download(quote_tickers, period='5d', interval='15m', group_by='ticker',
                             auto_adjust=True, threads=8, progress=False, timeout=20) if quote_tickers else pd.DataFrame()
    missing_quotes = []
    for i, asset in enumerate(assets):
        if asset not in active:
            continue
        ticker = asset['symbol']+'.BK' if asset['market']=='Thai' else asset['symbol']
        frame = clean_history(extract_ticker_frame(quote_data, ticker))
        if not frame.empty:
            frame = frame.copy()
            zone = ZoneInfo('Asia/Bangkok' if asset['market']=='Thai' else 'America/New_York')
            frame.index = frame.index.tz_localize(timezone.utc).tz_convert(zone) if frame.index.tz is None else frame.index.tz_convert(zone)
        updated = overlay_quote(asset, frame)
        if frame.empty or updated.get('quoteType') != '15m':
            missing_quotes.append(ticker)
        assets[i] = updated

    snapshot = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "source": "Yahoo Finance via yfinance",
        "markets": {"US": len([asset for asset in assets if asset["market"] == "US"]),
                    "Thai": len([asset for asset in assets if asset["market"] == "Thai"])},
        "assets": assets,
        "failedSymbols": failed,
        "missingQuoteSymbols": missing_quotes,
        "marketRefresh": {market: {"failedHistory": sum((s in thai_set) == (market == 'Thai') for s in failed),
                                    "failedQuotes": sum(s.endswith('.BK') == (market == 'Thai') for s in missing_quotes)} for market in ('Thai','US')},
        "refreshMinutes": 30,
        "quoteDescription": "Yahoo Finance 15-minute bars during market hours; may be delayed. Signals use confirmed daily bars.",
        "updateError": "Some daily histories could not be refreshed; retaining previous data where available." if failed else None,
        "staleSymbols": [a['symbol'] for a in assets if a.get('historyStale')],
        "benchmarks": benchmarks,
    }
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(snapshot, ensure_ascii=False, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    print(f"Saved {len(assets)} stocks ({snapshot['markets']['US']} US, {snapshot['markets']['Thai']} Thai); {len(failed)} unavailable.")
    print(f"Stocks with 15-minute reference quotes: {sum(a.get('quoteType')=='15m' for a in assets)}; missing quote responses: {len(missing_quotes)}.")
    print(f"Quality: RS20 available {sum(a.get('relativeStrength20') is not None for a in assets)}, RS60 available {sum(a.get('relativeStrength60') is not None for a in assets)}, liquid {sum(a.get('liquidityPassed',False) for a in assets)}, strong close {sum(a.get('strongClose',False) for a in assets)}.")
    if failed:
        print("Unavailable symbols: " + ", ".join(failed))
    return snapshot


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=Path("data/stocks.json"))
    parser.add_argument("--previous", type=Path)
    parser.add_argument("--skip-fundamentals", action="store_true")
    args = parser.parse_args()
    try:
        build_snapshot(args.output, args.previous, include_fundamentals=not args.skip_fundamentals)
    except Exception as error:
        previous = read_previous(args.previous)
        if not previous.get('assets'):
            response = requests.get('https://benzsutthi.github.io/stock-crypto-scanner/data/stocks.json', timeout=15)
            response.raise_for_status()
            previous = response.json()
        if not previous.get('assets'):
            raise RuntimeError('No usable previous stock snapshot') from error
        previous['updateError'] = 'Latest stock update failed; displaying previous snapshot.'
        previous['keptPreviousSnapshot'] = True
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(previous, ensure_ascii=False, allow_nan=False), encoding='utf-8')
        print(f'Keeping previous stock snapshot: {error}')
