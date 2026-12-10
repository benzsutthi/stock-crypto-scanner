"""Publish ranked crypto quotes and confirmed daily technical analysis."""
import argparse
import json
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from pathlib import Path

import pandas as pd
import requests
import yfinance as yf

from build_market_data import extract_ticker_frame
from technicals import analyze
from refresh_policy import ANALYSIS_VERSION, read_previous, reusable
from market_history import clean_history
from quality_metrics import return_history, attach_quality
from benchmarks import fetch_benchmark
from config import CRYPTO_TOP_LIMIT

# Provider IDs, not ticker spelling, establish identity. Unmapped coins retain
# their market quote but never receive technical signals from a guessed ticker.
HISTORY_IDENTITIES = {
    'BTC': ('btc-bitcoin', 'bitcoin'), 'ETH': ('eth-ethereum', 'ethereum'),
    'SOL': ('sol-solana', 'solana'), 'XRP': ('xrp-xrp', 'ripple'),
    'BNB': ('bnb-binance-coin', 'binancecoin'), 'DOGE': ('doge-dogecoin', 'dogecoin'),
    'ADA': ('ada-cardano', 'cardano'), 'TRX': ('trx-tron', 'tron'),
    'LINK': ('link-chainlink', 'chainlink'), 'AVAX': ('avax-avalanche', 'avalanche-2'),
    'LTC': ('ltc-litecoin', 'litecoin'), 'BCH': ('bch-bitcoin-cash', 'bitcoin-cash'),
    'DOT': ('dot-polkadot', 'polkadot'), 'XLM': ('xlm-stellar', 'stellar'),
    'SHIB': ('shib-shiba-inu', 'shiba-inu'), 'UNI': ('uni-uniswap', 'uniswap'),
    'ATOM': ('atom-cosmos', 'cosmos'), 'NEAR': ('near-near-protocol', 'near'),
    'AAVE': ('aave-new', 'aave'), 'ETC': ('etc-ethereum-classic', 'ethereum-classic'),
    'ZEC': ('zec-zcash', 'zcash'), 'XMR': ('xmr-monero', 'monero'),
    'HBAR': ('hbar-hedera-hashgraph', 'hedera-hashgraph'), 'SUI': ('sui-sui', 'sui'),
    'CRO': ('cro-cryptocom-chain', 'crypto-com-chain'), 'QNT': ('qnt-quant', 'quant-network'),
    'TAO': ('tao-bittensor', 'bittensor'), 'ENA': ('ena-ethena', 'ethena'),
    'ONDO': ('ondo-ondo', 'ondo-finance'), 'MNT': ('mnt-mantle', 'mantle'),
    'WLD': ('wld-worldcoin', 'worldcoin-wld'), 'PEPE': ('pepe-pepe', 'pepe'),
    'ICP': ('icp-internet-computer', 'internet-computer'), 'PAXG': ('paxg-pax-gold', 'pax-gold'),
    'ARB': ('arb-arbitrum', 'arbitrum'), 'KAS': ('kas-kaspa', 'kaspa'),
    'POL': ('pol-polygon-ecosystem-token', 'polygon-ecosystem-token'),
    'ALGO': ('algo-algorand', 'algorand'), 'CAKE': ('cake-pancakeswap', 'pancakeswap-token'),
    'FIL': ('fil-filecoin', 'filecoin'), 'DASH': ('dash-dash', 'dash'),
    'VET': ('vet-vechain', 'vechain'), 'INJ': ('inj-injective-protocol', 'injective-protocol'),
    'TON': ('ton-toncoin', 'the-open-network'), 'APT': ('apt-aptos', 'aptos'),
    'OP': ('op-optimism', 'optimism'), 'SEI': ('sei-sei', 'sei-network'),
    'TIA': ('tia-celestia', 'celestia'), 'RUNE': ('rune-thorchain', 'thorchain'),
    'FET': ('fet-fetch-ai', 'fetch-ai'), 'RENDER': ('rndr-render-token', 'render-token'),
    'GRT': ('grt-the-graph', 'the-graph'), 'IMX': ('imx-immutable-x', 'immutable-x'),
    'STX': ('stx-stacks', 'blockstack'), 'MKR': ('mkr-maker', 'maker'),
    'LDO': ('ldo-lido-dao', 'lido-dao'), 'SNX': ('snx-synthetix-network-token', 'havven'),
    'CRV': ('crv-curve-dao-token', 'curve-dao-token'), 'COMP': ('comp-compound', 'compound-governance-token'),
    'SAND': ('sand-the-sandbox', 'the-sandbox'), 'MANA': ('mana-decentraland', 'decentraland'),
    'AXS': ('axs-axie-infinity', 'axie-infinity'), 'GALA': ('gala-gala', 'gala'),
    'THETA': ('theta-theta-token', 'theta-token'), 'FLOW': ('flow-flow', 'flow'),
    'EGLD': ('egld-elrond', 'elrond-erd-2'), 'EOS': ('eos-eos', 'eos'),
    'XTZ': ('xtz-tezos', 'tezos'), 'NEO': ('neo-neo', 'neo'),
    'KAVA': ('kava-kava', 'kava'), 'ENJ': ('enj-enjin-coin', 'enjincoin'),
    'BAT': ('bat-basic-attention-token', 'basic-attention-token'),
    '1INCH': ('1inch-1inch', '1inch'), 'SUSHI': ('sushi-sushi', 'sushi'),
    'YFI': ('yfi-yearnfinance', 'yearn-finance'), 'CHZ': ('chz-chiliz', 'chiliz'),
    'ROSE': ('rose-oasis-network', 'oasis-network'), 'CELO': ('celo-celo', 'celo'),
    'QTUM': ('qtum-qtum', 'qtum'), 'WIF': ('wif-dogwifhat', 'dogwifcoin'),
    'BONK': ('bonk-bonk', 'bonk'), 'FLOKI': ('floki-floki-inu', 'floki'),
    'JUP': ('jup-jupiter', 'jupiter-exchange-solana'), 'PYTH': ('pyth-pyth-network', 'pyth-network'),
    'STRK': ('strk-starknet', 'starknet'), 'DYDX': ('dydx-dydx', 'dydx-chain'),
    'GMX': ('gmx-gmx', 'gmx'), 'PENDLE': ('pendle-pendle', 'pendle'),
    'ENS': ('ens-ethereum-name-service', 'ethereum-name-service'),
    'LRC': ('lrc-loopring', 'loopring'), 'ANKR': ('ankr-ankr-network', 'ankr'),
    'ZRO': ('zro-layerzero', 'layerzero'),
}


EXCLUDED_CRYPTO_SYMBOLS = {
    # Stablecoins & synthetic dollars
    'USDT', 'USDC', 'FDUSD', 'TUSD', 'DAI', 'BUSD', 'USDE', 'USD1',
    'RLUSD', 'USTC', 'PYUSD', 'USDS', 'USDD', 'EURC', 'SUSDS', 'USDG',
    'OUSD', 'USDF', 'BFUSD', 'SYRUPUSDC', 'SUSDE', 'USDC.E', 'GHO',
    'USD0', 'SUSDAI', 'USDTB', 'ALUSD', 'FRAX', 'USDAI', 'STABLE',
    # Wrapped / staked derivative tokens
    'STETH', 'WSTETH', 'WBTC', 'WBETH', 'CBBTC', 'WEETH', 'WETH',
    'WBNB', 'WTRX', 'RETH', 'RSETH', 'CBETH', 'METH', 'LBTC', 'TBTC',
    'BTC.B', 'SOLVBTC', 'JITOSOL', 'BNSOL', 'JUPSOL', 'LSETH', 'FRXETH',
    'BETH', 'ETHX', 'STKAAVE', 'KHYPE', 'CIRBTC',
}


def history_ticker(coin):
    return coin['symbol'] + '-USD' if coin.get('id') in HISTORY_IDENTITIES.get(coin['symbol'], ()) else None


def fetch_binance_price_map():
    """Fetch 24h USDT spot tickers from Binance for price-verified identity matching."""
    try:
        resp = requests.get('https://data-api.binance.vision/api/v3/ticker/24hr', timeout=10)
        resp.raise_for_status()
        out = {}
        for item in resp.json():
            sym = item.get('symbol', '')
            if not sym.endswith('USDT') or any(sym.endswith(x) for x in ('UPUSDT', 'DOWNUSDT', 'BEARUSDT', 'BULLUSDT')):
                continue
            base = sym[:-4]
            try:
                price = float(item.get('lastPrice', 0))
                qvol = float(item.get('quoteVolume', 0))
            except (TypeError, ValueError):
                continue
            if price > 0 and qvol >= 1_000_000:
                out[base] = (price, qvol)
        return out
    except Exception:
        return {}


def binance_price_verified(coin, binance_map, max_rel_diff=0.05):
    """Confirm a unique ticker matches Binance USDT by requiring live price parity within ±5%."""
    entry = binance_map.get(coin.get('symbol', '').upper())
    price = coin.get('price')
    if not entry or not isinstance(price, (int, float)) or price <= 0:
        return False
    b_price = entry[0]
    return abs(b_price / price - 1) <= max_rel_diff


def fetch_universe():
    errors = []
    try:
        response = requests.get('https://api.coinpaprika.com/v1/tickers', timeout=20)
        response.raise_for_status()
        coins = sorted(
            (c for c in response.json() if c.get('rank', 0) > 0 and c.get('symbol', '').upper() not in EXCLUDED_CRYPTO_SYMBOLS),
            key=lambda c: c['rank'],
        )[:CRYPTO_TOP_LIMIT]
        if not coins:
            raise ValueError('Empty ranking')
        return [dict(id=c['id'], symbol=c['symbol'].upper(), name=c['name'], rank=c['rank'],
                     quoteUpdatedAt=c.get('last_updated'), quoteAt=c.get('last_updated'),
                     price=c['quotes']['USD'].get('price'), change=c['quotes']['USD'].get('percent_change_24h')) for c in coins], 'CoinPaprika'
    except (requests.RequestException, ValueError, KeyError) as error:
        errors.append(str(error))
    try:
        response = requests.get('https://api.coingecko.com/api/v3/coins/markets', params={
            'vs_currency': 'usd', 'order': 'market_cap_desc', 'per_page': 250, 'page': 1}, timeout=20)
        response.raise_for_status()
        raw_coins = response.json()
        if not isinstance(raw_coins, list) or not raw_coins:
            raise ValueError('Empty ranking')
        coins = [c for c in raw_coins if c.get('symbol', '').upper() not in EXCLUDED_CRYPTO_SYMBOLS][:CRYPTO_TOP_LIMIT]
        return [dict(id=c['id'], symbol=c['symbol'].upper(), name=c['name'], rank=c['market_cap_rank'],
                     quoteUpdatedAt=c.get('last_updated'), quoteAt=c.get('last_updated'),
                     price=c['current_price'], change=c['price_change_percentage_24h']) for c in coins], 'CoinGecko'
    except (requests.RequestException, ValueError, KeyError) as error:
        errors.append(str(error))
    raise RuntimeError('Crypto rankings unavailable: ' + '; '.join(errors))


def confirmed(frame, today=None):
    today = today or datetime.now(timezone.utc).date()
    frame = clean_history(frame)
    if frame.empty:
        return pd.DataFrame()
    return frame.loc[[stamp.date() < today for stamp in frame.index]]


def exchange_history(symbol):
    # Binance's market-data-only endpoint also works where api.binance.com is restricted.
    response = requests.get('https://data-api.binance.vision/api/v3/klines', params={
        'symbol': symbol+'USDT', 'interval': '1d', 'limit': 250}, timeout=8)
    response.raise_for_status()
    bars = [b for b in response.json() if int(b[6]) < datetime.now(timezone.utc).timestamp()*1000]
    return pd.DataFrame({'Close': [float(b[4]) for b in bars], 'High': [float(b[2]) for b in bars],
                          'Low': [float(b[3]) for b in bars], 'Volume': [float(b[5]) for b in bars], 'QuoteVolume':[float(b[7]) for b in bars]},
                        index=pd.to_datetime([b[0] for b in bars], unit='ms', utc=True))


def apply_quote_freshness(asset):
    try:
        quote_time = datetime.fromisoformat(asset['quoteUpdatedAt'].replace('Z', '+00:00'))
        age = (datetime.now(timezone.utc)-quote_time).total_seconds()
        asset['quoteStale'] = not 0 <= age <= 2*3600
    except (KeyError, ValueError, TypeError, AttributeError):
        asset['quoteStale'] = True
    conditions = asset.get('earlyConditions', {})
    target = (datetime.now(timezone.utc).date()-timedelta(days=1)).isoformat()
    eligible = bool(conditions) and all(conditions.values()) and asset.get('priceDate') == target and not any(asset.get(k) for k in ('quoteStale', 'historyStale', 'historyUnavailable', 'historyUpdateError', 'updateError'))
    asset['earlyCycle'] = eligible
    asset['signals'] = [s for s in asset.get('signals', []) if s['type'] != 'early-cycle']
    if eligible:
        label = 'ต้นรอบ · ฐานแน่นและเริ่มกลับตัว'
        asset['signals'].append(dict(type='early-cycle', label=label, description=label))
    return asset


def enrich(coin, frame, history_source):
    asset = dict(coin, market='Crypto', currency='USD', rsi=None, signals=[], score=0,
                 historyUnavailable=True, historySource=None, priceDate=None,
                 earlyCycle=False, earlyScore=0)
    if len(frame) >= 50 and (datetime.now(timezone.utc).date()-frame.index[-1].date()).days == 1:
        result = analyze(frame,volume_basis='quote' if history_source and history_source.startswith('Yahoo') else 'base')
        asset.update(result)
        asset.update(price=coin['price'], change=coin['change'], techPrice=result['price'],
                     priceDate=frame.index[-1].date().isoformat(), historySource=history_source,
                      historyUnavailable=False, returnHistory=return_history(frame),
                      liquidityCurrency='USD' if history_source and history_source.startswith('Yahoo') else 'USDT' if history_source and 'Binance' in history_source else None)
    return apply_quote_freshness(asset)


def apply_crypto_dca_quality_guardrail(asset: dict) -> dict:
    """Adjust crypto accumulationScore using Market Cap Rank, liquidity & RS60 vs BTC."""
    base_score = asset.get('accumulationScore')
    if not isinstance(base_score, (int, float)) or isinstance(base_score, bool):
        return asset
    raw = asset.get('baseAccumulationScore', base_score)
    asset['baseAccumulationScore'] = int(round(raw))
    adj = 0
    warnings = []

    rank = asset.get('rank')
    is_bluechip = False
    if isinstance(rank, (int, float)) and not isinstance(rank, bool) and rank > 0:
        if rank <= 5:
            adj += 12
            is_bluechip = True
        elif rank <= 15:
            adj += 8
            is_bluechip = True
        elif rank <= 35:
            adj += 3
        elif rank <= 70:
            adj -= 3
        else:
            adj -= 10
            warnings.append('เหรียญเล็ก ความเสี่ยงสูง')

    if asset.get('liquidityPassed') is True:
        adj += 4
    elif asset.get('liquidityPassed') is False:
        adj -= 12
        warnings.append('สภาพคล่องต่ำกว่าเกณฑ์')

    rs60 = asset.get('relativeStrength60')
    if isinstance(rs60, (int, float)) and not isinstance(rs60, bool):
        if rs60 >= 0:
            adj += 4
        elif rs60 <= -25:
            adj -= 8
            warnings.append('อ่อนแอกว่า BTC มาก')

    adj = max(-30, min(18, adj))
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
        asset['dcaQualityTier'] = 'high' if (is_bluechip and asset.get('liquidityPassed')) else 'standard'
    return asset


def build_snapshot(output, previous_path=None):
    coins, source = fetch_universe()
    now = datetime.now(timezone.utc)
    target = (now.date()-timedelta(days=1)).isoformat()
    previous = read_previous(previous_path)
    benchmarks = {currency:fetch_benchmark(symbol,name,'Crypto',previous.get('benchmarks',{}).get(currency))
                  for currency,symbol,name in [('USD','BTC-USD','BTC/USD'),('USDT','BTCUSDT','BTC/USDT')]}
    cached = {a['id']:a for a in previous.get('assets', [])}
    symbols = Counter(c['symbol'] for c in coins)
    binance_map = fetch_binance_price_map()
    verified_binance = {c['id'] for c in coins if symbols[c['symbol']] == 1 and not history_ticker(c) and binance_price_verified(c, binance_map)}
    reuse = {c['id'] for c in coins if symbols[c['symbol']] == 1 and (history_ticker(c) or c['id'] in verified_binance) and cached.get(c['id'], {}).get('analysisVersion') == ANALYSIS_VERSION and cached.get(c['id'], {}).get('priceDate') == target and not cached.get(c['id'], {}).get('historyUnavailable', True) and not cached.get(c['id'], {}).get('historyUpdateError') and reusable(cached.get(c['id']), target, now)}
    tickers = [history_ticker(c) for c in coins if symbols[c['symbol']] == 1 and history_ticker(c) and c['id'] not in reuse]
    print(f'Refreshing crypto quotes; reusing {len(reuse)} confirmed histories; {len(verified_binance)} price-verified Binance pairs.')
    try:
        downloaded = yf.download(tickers, period='1y', interval='1d', group_by='ticker',
                                 auto_adjust=True, threads=8, progress=False, timeout=15) if tickers else pd.DataFrame()
    except Exception as error:
        print(f'Yahoo crypto history unavailable; trying verified Binance pairs: {error}')
        downloaded = pd.DataFrame()
    def worker(coin):
        is_mapped = bool(history_ticker(coin))
        is_verified_binance = coin['id'] in verified_binance
        if symbols[coin['symbol']] != 1 or (not is_mapped and not is_verified_binance):
            asset = enrich(coin, pd.DataFrame(), None)
            asset['historyUnavailableReason'] = 'Asset identity not verified or duplicate ticker'
            return asset
        if coin['id'] in reuse:
            return apply_quote_freshness(dict(cached[coin['id']], **coin))
        frame = confirmed(extract_ticker_frame(downloaded, history_ticker(coin))) if is_mapped else pd.DataFrame()
        history_source = 'Yahoo Finance (USD)'
        if len(frame) < 50 or (datetime.now(timezone.utc).date()-frame.index[-1].date()).days != 1:
            try:
                frame = confirmed(exchange_history(coin['symbol']))
                history_source = 'Binance market data (USDT)'
            except (requests.RequestException, ValueError, KeyError, IndexError, TypeError):
                frame = pd.DataFrame()
        asset = enrich(coin, frame, history_source)
        old = cached.get(coin['id'])
        if asset['historyUnavailable'] and old and not old.get('historyUnavailable') and old.get('priceDate') and (now.date()-datetime.fromisoformat(old['priceDate']).date()).days <= 4:
            retained = dict(old, **coin, historyUpdateError='Using previous confirmed history', historyStale=True, earlyCycle=False)
            retained['signals'] = [s for s in retained.get('signals', []) if s['type'] != 'early-cycle']
            return apply_quote_freshness(retained)
        asset.update(historyTarget=target, historyCheckedAt=now.isoformat(), analysisVersion=ANALYSIS_VERSION)
        return asset
    with ThreadPoolExecutor(max_workers=5) as executor:
        assets = list(executor.map(worker, coins))
    for asset in assets:
        benchmark=benchmarks.get(asset.get('liquidityCurrency'))
        if asset.get('symbol') == 'BTC' and benchmark:
            benchmark=dict(benchmark,history=asset.get('returnHistory',[]),source=asset.get('historySource'))
        attach_quality(asset,benchmark)
        apply_crypto_dca_quality_guardrail(asset)
    analyzed = sum(not a['historyUnavailable'] for a in assets)
    if not analyzed:
        raise RuntimeError('No historical crypto data; refusing to replace a working snapshot.')
    result = dict(generatedAt=datetime.now(timezone.utc).isoformat(), source=source,
                  assets=assets, analyzedCount=analyzed,
                  unavailableSymbols=[a['symbol'] for a in assets if a['historyUnavailable']],
                  refreshMinutes=30, benchmarks=benchmarks, quoteDescription='Provider quotes refreshed every 30 minutes; confirmed UTC daily bars for signals.')
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(result, ensure_ascii=False, allow_nan=False), encoding='utf-8')
    print(f'Crypto: {len(assets)} ranked assets; {analyzed} analyzed; quotes from {source}.')
    print(f"Quality: RS20 available {sum(a.get('relativeStrength20') is not None for a in assets)}, RS60 available {sum(a.get('relativeStrength60') is not None for a in assets)}, liquid {sum(a.get('liquidityPassed',False) for a in assets)}, strong close {sum(a.get('strongClose',False) for a in assets)}.")
    unavailable_text=', '.join(result['unavailableSymbols']).encode('ascii',errors='backslashreplace').decode('ascii')
    print('History unavailable: ' + unavailable_text)
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path, default=Path('data/crypto.json'))
    parser.add_argument('--previous', type=Path)
    args = parser.parse_args()
    try:
        build_snapshot(args.output, args.previous)
    except Exception as error:
        # Preserve the previously published data when upstream providers fail.
        response = requests.get('https://benzsutthi.github.io/stock-crypto-scanner/data/crypto.json', timeout=15)
        response.raise_for_status()
        previous = response.json()
        if not previous.get('assets') or not previous.get('analyzedCount'):
            raise RuntimeError('No usable previous crypto snapshot') from error
        previous['updateError'] = 'Latest update failed; displaying previous snapshot.'
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(previous, ensure_ascii=False, allow_nan=False), encoding='utf-8')
        print(f'Keeping previous crypto snapshot: {error}')
