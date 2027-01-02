import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch

from portfolio_report import (
    already_sent_today,
    build_portfolio_flex,
    check_or_wait_schedule_time,
    evaluate_portfolio_alerts,
    fetch_complete_portfolio,
    parse_portfolio_csv,
    parse_sheet_csv_url,
    record_portfolio_history,
    send_once,
)


class PortfolioReportTest(unittest.TestCase):
    def test_parse_sheet_csv_url_handles_drivesdk_and_gid(self):
        self.assertEqual(
            parse_sheet_csv_url('https://docs.google.com/spreadsheets/d/SAMPLE_SHEET_ID_123/edit?gid=987654#gid=987654'),
            'https://docs.google.com/spreadsheets/d/SAMPLE_SHEET_ID_123/gviz/tq?tqx=out:csv&gid=987654',
        )
        self.assertEqual(
            parse_sheet_csv_url('https://docs.google.com/spreadsheets/d/SAMPLE_SHEET_ID_123/edit?usp=drivesdk'),
            'https://docs.google.com/spreadsheets/d/SAMPLE_SHEET_ID_123/gviz/tq?tqx=out:csv&gid=0',
        )

    def test_already_sent_today_detects_sent_date(self):
        with tempfile.TemporaryDirectory() as d:
            state = Path(d) / 'state.json'
            self.assertFalse(already_sent_today(state, '2026-11-24'))
            state.write_text('{"sentDate": "2026-11-24"}', encoding='utf-8')
            self.assertTrue(already_sent_today(state, '2026-11-24'))
            self.assertFalse(already_sent_today(state, '2026-11-25'))

    def test_parse_portfolio_csv_and_build_flex(self):
        sample = '\n'.join([
            'Ticker,Asset Class,Shares/Units,avg invest,Current Price,Current Value THB,Total invest CostTHB,Profit/Loss ($/฿),Profit/Loss (%)',
            'JEPQ US,ETF (US),10,50,55,19250,17500,1750,10.0',
            'SCB,Stock (TH),,,150,0,,0,0',
            'BTCTHB,Crypto,0.01,3000000,2500000,25000,30000,-5000,-16.67',
        ])
        summary = parse_portfolio_csv(sample)
        self.assertEqual(len(summary['items']), 2)
        self.assertAlmostEqual(summary['total_value_thb'], 44250.0)
        self.assertAlmostEqual(summary['total_cost_thb'], 47500.0)
        flex = build_portfolio_flex(summary, now=datetime(2026, 11, 24, 1, 0, tzinfo=timezone.utc))
        self.assertEqual(flex['type'], 'flex')
        self.assertIn('44,250', flex['altText'])
        self.assertEqual(flex['contents']['type'], 'bubble')

    def test_send_once_dedup_and_409(self):
        with tempfile.TemporaryDirectory() as d:
            state = Path(d) / 'state.json'
            resp_409 = MagicMock(status_code=409, headers={'x-line-accepted-request-id': 'ok'})
            flex = {'type': 'flex', 'altText': 'test', 'contents': {'type': 'bubble'}}
            with patch('portfolio_report.requests.post', return_value=resp_409) as m:
                self.assertTrue(send_once(state, 'tok', flex, '2026-11-24'))
                self.assertFalse(send_once(state, 'tok', flex, '2026-11-24'))
                self.assertEqual(m.call_count, 1)

    def test_check_or_wait_schedule_time_early_night_skipped(self):
        # 00:25 Bangkok (17:25 UTC previous day) - before morning window
        dt_night = datetime(2026, 11, 28, 17, 25, tzinfo=timezone.utc)
        self.assertFalse(check_or_wait_schedule_time(now=dt_night))

    def test_check_or_wait_schedule_time_pre_dawn_skipped(self):
        # 03:38 Bangkok (20:38 UTC previous day) - skips so 07:11/09:37 BKK crons send near 08:00
        dt_predawn = datetime(2026, 12, 17, 20, 38, tzinfo=timezone.utc)
        self.assertFalse(check_or_wait_schedule_time(now=dt_predawn))

    def test_check_or_wait_schedule_time_delayed_evening_proceeds(self):
        # 19:51 Bangkok (12:51 UTC) - severely delayed cron still delivers once per day
        dt_evening = datetime(2026, 12, 15, 12, 51, tzinfo=timezone.utc)
        mock_sleep = MagicMock()
        self.assertTrue(check_or_wait_schedule_time(now=dt_evening, sleep_fn=mock_sleep))
        self.assertEqual(mock_sleep.call_count, 0)

    def test_check_or_wait_schedule_time_delayed_afternoon_proceeds(self):
        # 13:20 Bangkok (06:20 UTC) - GitHub Actions cron delay still delivers report once
        dt_delayed = datetime(2026, 11, 29, 6, 20, tzinfo=timezone.utc)
        mock_sleep = MagicMock()
        self.assertTrue(check_or_wait_schedule_time(now=dt_delayed, sleep_fn=mock_sleep))
        self.assertEqual(mock_sleep.call_count, 0)

    def test_check_or_wait_schedule_time_wakes_early_and_sleeps(self):
        # 07:35 Bangkok (00:35 UTC)
        dt_early = datetime(2026, 11, 29, 0, 35, tzinfo=timezone.utc)
        mock_sleep = MagicMock()
        res = check_or_wait_schedule_time(now=dt_early, sleep_fn=mock_sleep)
        self.assertTrue(res)
        self.assertEqual(mock_sleep.call_count, 1)
        # 07:35 to 08:00 is 25 minutes = 1500 seconds
        self.assertAlmostEqual(mock_sleep.call_args[0][0], 1500.0, delta=1.0)

    def test_check_or_wait_schedule_time_on_or_after_target(self):
        # 08:05 Bangkok (01:05 UTC)
        dt_target = datetime(2026, 11, 29, 1, 5, tzinfo=timezone.utc)
        mock_sleep = MagicMock()
        res = check_or_wait_schedule_time(now=dt_target, sleep_fn=mock_sleep)
        self.assertTrue(res)
        self.assertEqual(mock_sleep.call_count, 0)

    def test_parse_sheet_hardening(self):
        self.assertEqual(
            parse_sheet_csv_url('https://docs.google.com/spreadsheets/d/e/2PACX-SAMPLE123/pubhtml?gid=555&single=true'),
            'https://docs.google.com/spreadsheets/d/e/2PACX-SAMPLE123/pub?gid=555&single=true&output=csv',
        )
        with self.assertRaises(ValueError):
            parse_portfolio_csv('<!DOCTYPE html><html><body>Sign in</body></html>')
        tricky = '\n'.join([
            '\ufeffTicker,Asset Class,Total invest CostTHB,Shares/Units,avg invest,Market Price',
            'WHART,REIT Trust,10000,1000,10,11',
            'Total,,10000,1000,10,11',
        ])
        summary = parse_portfolio_csv(tricky)
        self.assertEqual(len(summary['items']), 1)
        self.assertEqual(summary['items'][0]['symbol'], 'WHART')
        self.assertEqual(summary['items'][0]['cost'], 10.0)
        self.assertEqual(summary['items'][0]['currency'], 'THB')
        self.assertEqual(summary['items'][0]['price'], 11.0)

        banner = '\n'.join([
            'My Portfolio Summary,,,,',
            'Ticker,Asset Class,Shares/Units,avg invest,Current Price,Current Value THB,Total invest CostTHB,Profit/Loss (%)',
            'SOL,Crypto (US),10,100,120,0,34000,-0.50',
            'BTC,Crypto,1,1000,500,THB 500,THB 1000,-0.50',
        ])
        s2 = parse_portfolio_csv(banner)
        self.assertEqual(len(s2['items']), 2)
        btc = next(x for x in s2['items'] if x['symbol'] == 'BTC')
        self.assertAlmostEqual(btc['pnl_pct'], -50.0, places=2)
        sol = next(x for x in s2['items'] if x['symbol'] == 'SOL')
        self.assertEqual(sol['currency'], 'USD')
        flex = build_portfolio_flex(s2, now=datetime(2026, 12, 21, 1, 0, tzinfo=timezone.utc))
        flex_json = str(flex)
        self.assertNotIn('฿-', flex_json)

        thb_us = '\n'.join([
            'Ticker,Asset Class,Shares/Units,avg invest,Current Price,Current Value THB,Total invest CostTHB',
            'MSTRB,Stock (US),13.61228974,6471.935,2256.1588,30711.49,88097.86',
            'NVDA,Stock (US),10,100,150,51000,34000',
        ])
        s3 = parse_portfolio_csv(thb_us)
        mstrb = next(x for x in s3['items'] if x['symbol'] == 'MSTRB')
        nvda = next(x for x in s3['items'] if x['symbol'] == 'NVDA')
        self.assertEqual(mstrb['currency'], 'THB')
        self.assertEqual(nvda['currency'], 'USD')
        self.assertAlmostEqual(mstrb['val_thb'], 30711.49, places=2)

    def test_fetch_complete_portfolio_retries_on_googlefinance_na(self):
        csv_na = '\n'.join([
            'Ticker,Asset Class,Shares/Units,avg invest,Current Price,Current Value THB,Total invest CostTHB',
            'MSTR,Stock (US),10,120,#N/A,#N/A,40800',
            'BTCTHB,Crypto,0.1,3000000,1600000,160000,300000',
        ])
        csv_ok = '\n'.join([
            'Ticker,Asset Class,Shares/Units,avg invest,Current Price,Current Value THB,Total invest CostTHB',
            'MSTR,Stock (US),10,120,65.90,22406,40800',
            'BTCTHB,Crypto,0.1,3000000,1600000,160000,300000',
        ])
        responses = iter([csv_na, csv_ok])
        sleeps = []
        summary = fetch_complete_portfolio(
            'https://example.com/csv',
            max_attempts=3,
            retry_delay=5.0,
            fetch_fn=lambda url, timeout=30: next(responses),
            price_lookup_fn=lambda items: ({}, None),
            sleep_fn=lambda s: sleeps.append(s),
        )
        self.assertEqual(sleeps, [5.0])
        self.assertEqual(summary['missing_price_symbols'], [])
        mstr = next(x for x in summary['items'] if x['symbol'] == 'MSTR')
        self.assertAlmostEqual(mstr['val_thb'], 22406.0, places=2)
        self.assertLess(mstr['pnl_pct'], -40.0)

    def test_fetch_complete_portfolio_uses_live_fallback_when_sheet_stays_na(self):
        csv_na = '\n'.join([
            'Ticker,Asset Class,Shares/Units,avg invest,Current Price,Current Value THB,Total invest CostTHB',
            'MSTR,Stock (US),10,120,Loading...,,40800',
            'BTCTHB,Crypto,0.1,3000000,1600000,160000,300000',
        ])
        summary = fetch_complete_portfolio(
            'https://example.com/csv',
            max_attempts=2,
            retry_delay=0.0,
            fetch_fn=lambda url, timeout=30: csv_na,
            price_lookup_fn=lambda items: ({'MSTR': 65.90}, 34.0),
            sleep_fn=lambda s: None,
        )
        self.assertEqual(summary['missing_price_symbols'], [])
        mstr = next(x for x in summary['items'] if x['symbol'] == 'MSTR')
        self.assertAlmostEqual(mstr['val_thb'], 10 * 65.90 * 34.0, places=2)
        self.assertAlmostEqual(mstr['pnl_pct'], ((22406.0 - 40800.0) / 40800.0) * 100, places=2)

    def test_flex_negative_total_pnl_includes_minus_sign(self):
        csv_loss = '\n'.join([
            'Ticker,Asset Class,Shares/Units,avg invest,Current Price,Current Value THB,Total invest CostTHB',
            'BTCTHB,Crypto,1,1000,500,500,1000',
        ])
        summary = parse_portfolio_csv(csv_loss)
        flex = build_portfolio_flex(summary, now=datetime(2026, 12, 28, 1, 0, tzinfo=timezone.utc))
        flex_str = str(flex)
        self.assertIn('-฿500 (-50.0%)', flex_str)
        self.assertIn('(-50.00%)', flex['altText'])
        self.assertNotIn('--', flex['altText'])

    def test_record_portfolio_history_and_alerts_in_flex(self):
        csv_sample = '\n'.join([
            'Ticker,Asset Class,Shares/Units,avg invest,Current Price,Current Value THB,Total invest CostTHB',
            'BTCTHB,Crypto,0.1,3000000,1600000,160000,300000',
            'NVDA,Stock (US),10,100,140,47600,34000',
        ])
        summary = parse_portfolio_csv(csv_sample)
        with tempfile.TemporaryDirectory() as tmp:
            hpath = Path(tmp) / 'history.json'
            d1 = record_portfolio_history(hpath, '2026-12-30', {**summary, 'total_value_thb': 200000.0})
            self.assertIsNone(d1)
            d2 = record_portfolio_history(hpath, '2026-12-31', summary)
            self.assertIsNotNone(d2)
            self.assertAlmostEqual(d2['delta_thb'], 7600.0, places=2)

        signals = {
            'BTC': {'price': 48000, 'suggestedStop': 50000, 'accumulationZone': 'deep-value', 'accumulationScore': 95, 'score': 0},
            'NVDA': {'price': 140, 'suggestedStop': 120, 'score': 75, 'earlyCycle': True},
        }
        alerts = evaluate_portfolio_alerts(summary, signals)
        kinds = {a['kind'] for a in alerts}
        self.assertIn('stop_breach', kinds)
        self.assertIn('deep_value', kinds)
        self.assertIn('breakout', kinds)
        self.assertIn('concentration', kinds)

        flex = build_portfolio_flex(summary, now=datetime(2026, 12, 31, 1, 0, tzinfo=timezone.utc), daily_delta=d2, alerts=alerts)
        flex_str = str(flex)
        self.assertIn('เทียบวันก่อน', flex_str)
        self.assertIn('สัญญาณเฉพาะพอร์ตคุณ', flex_str)


if __name__ == '__main__':
    unittest.main()
