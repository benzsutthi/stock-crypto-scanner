import unittest
from datetime import datetime, timezone, timedelta
import pandas as pd
from build_crypto_data import confirmed, enrich, apply_quote_freshness


class CryptoDataTest(unittest.TestCase):
    def test_incomplete_current_utc_day_is_excluded(self):
        frame = pd.DataFrame({'Close':[100,200], 'High':[101,201], 'Low':[99,199], 'Volume':[10,20]},
                             index=pd.to_datetime(['2026-09-30','2026-10-01'], utc=True))
        result = confirmed(frame, today=pd.Timestamp('2026-10-01').date())
        self.assertEqual(len(result), 1)
        self.assertEqual(result.Close.iloc[-1], 100)

    def test_quotes_preserved_and_signals_come_from_confirmed_history(self):
        index = pd.date_range(end=pd.Timestamp(datetime.now(timezone.utc)).normalize()-pd.Timedelta(days=1), periods=60)
        frame = pd.DataFrame({'Close':[100.]*59+[102.], 'High':[101.]*59+[105.],
                              'Low':[99.]*60, 'Volume':[100.]*59+[200.]}, index=index)
        asset = enrich({'symbol':'BTC','price':103.,'change':3.}, frame, 'test')
        self.assertEqual(asset['price'],103.)
        self.assertEqual(asset['techPrice'],102.)
        self.assertEqual(asset['change'],3.)
        self.assertEqual(asset['volumeRatio'],2.)
        self.assertFalse(asset['historyUnavailable'])
        self.assertIn('breakout',[s['type'] for s in asset['signals']])

    def test_missing_history_never_invents_rsi_or_signals(self):
        asset = enrich({'symbol':'UNKNOWN','price':1.,'change':None}, pd.DataFrame(), None)
        self.assertIsNone(asset['rsi'])
        self.assertEqual(asset['signals'],[])
        self.assertTrue(asset['historyUnavailable'])

    def test_stale_history_and_quote_are_not_early_candidates(self):
        index = pd.date_range(end=pd.Timestamp(datetime.now(timezone.utc)).normalize()-pd.Timedelta(days=2), periods=60)
        frame = pd.DataFrame({'Close':[100.]*60, 'High':[101.]*60,
                              'Low':[99.]*60, 'Volume':[100.]*60}, index=index)
        asset = enrich({'symbol':'BTC','price':100.,'change':0.}, frame, 'test')
        self.assertTrue(asset['historyUnavailable'])
        self.assertEqual(asset['signals'], [])
        frame.index += pd.Timedelta(days=1)
        asset = enrich({'symbol':'BTC','price':100.,'change':0.,'quoteUpdatedAt':'invalid'}, frame, 'test')
        self.assertTrue(asset['quoteStale'])
        self.assertFalse(asset['earlyCycle'])

    def test_cached_history_rechecks_new_quote_freshness(self):
        now = datetime.now(timezone.utc)
        asset = dict(priceDate=(now.date()-timedelta(days=1)).isoformat(),
                     quoteUpdatedAt=(now-timedelta(hours=3)).isoformat(),
                     earlyConditions={'tightBase':True, 'recentTurn':True}, signals=[])
        self.assertFalse(apply_quote_freshness(asset)['earlyCycle'])
        asset['quoteUpdatedAt'] = now.isoformat()
        self.assertTrue(apply_quote_freshness(asset)['earlyCycle'])
        self.assertFalse(asset['quoteStale'])
        asset['historyUpdateError'] = 'retained data'
        self.assertFalse(apply_quote_freshness(asset)['earlyCycle'])

    def test_binance_price_verified_requires_price_parity(self):
        from build_crypto_data import binance_price_verified
        bmap = {'JUP': (0.82, 50_000_000), 'FAKE': (10.0, 5_000_000)}
        self.assertTrue(binance_price_verified({'symbol': 'JUP', 'price': 0.80}, bmap))
        self.assertFalse(binance_price_verified({'symbol': 'FAKE', 'price': 1.0}, bmap))
        self.assertFalse(binance_price_verified({'symbol': 'UNKNOWN', 'price': 1.0}, bmap))

    def test_crypto_dca_quality_guardrail_ranks_bluechip_above_small_cap(self):
        from build_crypto_data import apply_crypto_dca_quality_guardrail
        btc = apply_crypto_dca_quality_guardrail({
            'accumulationScore': 74, 'rank': 1, 'liquidityPassed': True, 'relativeStrength60': 0.0,
        })
        self.assertEqual(btc['accumulationScore'], 92)
        self.assertEqual(btc['dcaQualityTier'], 'high')
        self.assertNotIn('dcaQualityWarning', btc)

        small_alt = apply_crypto_dca_quality_guardrail({
            'accumulationScore': 74, 'rank': 120, 'liquidityPassed': False, 'relativeStrength60': -35.0,
        })
        self.assertEqual(small_alt['accumulationScore'], 44)
        self.assertEqual(small_alt['dcaQualityTier'], 'caution')
        self.assertIn('เหรียญเล็ก ความเสี่ยงสูง', small_alt['dcaQualityWarning'])
        self.assertGreater(btc['accumulationScore'], small_alt['accumulationScore'])


if __name__ == '__main__':
    unittest.main()
