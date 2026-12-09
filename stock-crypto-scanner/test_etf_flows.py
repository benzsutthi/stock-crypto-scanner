import unittest

from build_etf_flows import _parse_usd_m, parse_askclash_html, parse_farside_html, summarize_flows

SAMPLE_FARSIDE_HTML = """
<html><body>
<table class="etf">
  <thead>
    <tr><th>Date</th><th>IBIT</th><th>FBTC</th><th>ARKB</th><th>GBTC</th><th>Total</th></tr>
  </thead>
  <tbody>
    <tr><td>04 Dec 2026</td><td>120.5</td><td>45.0</td><td>(10.5)</td><td>(25.0)</td><td>130.0</td></tr>
    <tr><td>07 Dec 2026</td><td>210.0</td><td>80.2</td><td>-</td><td>(30.2)</td><td>260.0</td></tr>
    <tr><td>08 Dec 2026</td><td>(15.0)</td><td>(5.0)</td><td>0.0</td><td>(20.0)</td><td>(40.0)</td></tr>
    <tr><td>Total</td><td>315.5</td><td>120.2</td><td>(10.5)</td><td>(75.2)</td><td>350.0</td></tr>
    <tr><td>Average</td><td>105.2</td><td>40.1</td><td>(3.5)</td><td>(25.1)</td><td>116.7</td></tr>
  </tbody>
</table>
</body></html>
"""

SAMPLE_ASKCLASH_XRP_HTML = """
<html><body>
<table>
  <thead><tr><th>Session</th><th>Net flow</th><th>Cumulative since launch</th></tr></thead>
  <tbody>
    <tr><td>December 4, 2026</td><td>+$2.92M</td><td>$911.59M</td></tr>
    <tr><td>December 3, 2026</td><td>$0</td><td>$908.67M</td></tr>
    <tr><td>November 30, 2026</td><td>+$2.25M</td><td>$908.67M</td></tr>
    <tr><td>November 23, 2026</td><td>-$990.0K</td><td>$902.30M</td></tr>
  </tbody>
</table>
<table>
  <thead><tr><th>Fund</th><th>Latest session</th><th>AUM</th></tr></thead>
  <tbody>
    <tr><td>XRP · Bitwise XRP ETF</td><td>—</td><td>$416.89M</td></tr>
    <tr><td>XRPZ · Franklin Templeton</td><td>+$2.92M</td><td>$248.08M</td></tr>
    <tr><td>XRPC · Canary XRP</td><td>$0</td><td>$182.32M</td></tr>
  </tbody>
</table>
</body></html>
"""


class EtfFlowsTest(unittest.TestCase):
    def test_parse_farside_html_handles_negatives_and_skips_summaries(self):
        rows = parse_farside_html(SAMPLE_FARSIDE_HTML)
        self.assertEqual(len(rows), 3)
        self.assertEqual(rows[0]['date'], '2026-12-04')
        self.assertEqual(rows[0]['total'], 130.0)
        self.assertEqual(rows[0]['funds']['GBTC'], -25.0)
        self.assertEqual(rows[2]['date'], '2026-12-08')
        self.assertEqual(rows[2]['total'], -40.0)
        self.assertEqual(rows[2]['funds']['IBIT'], -15.0)

    def test_summarize_flows_computes_streak_5d_and_top_funds(self):
        rows = parse_farside_html(SAMPLE_FARSIDE_HTML)
        summary = summarize_flows(rows)
        self.assertEqual(summary['latestDate'], '2026-12-08')
        self.assertEqual(summary['latestNetFlow'], -40.0)
        self.assertEqual(summary['flow5d'], 350.0)
        self.assertEqual(summary['streakDays'], -1)
        self.assertEqual(summary['topFunds'][0]['ticker'], 'GBTC')
        self.assertEqual(summary['topFunds'][0]['flow'], -20.0)

        inflow_summary = summarize_flows(rows[:2])
        self.assertEqual(inflow_summary['streakDays'], 2)

    def test_parse_askclash_html_xrp_flows(self):
        self.assertAlmostEqual(_parse_usd_m('+$2.92M'), 2.92)
        self.assertAlmostEqual(_parse_usd_m('-$990.0K'), -0.99)
        self.assertAlmostEqual(_parse_usd_m('$1.2B'), 1200.0)
        self.assertEqual(_parse_usd_m('$0'), 0.0)
        self.assertIsNone(_parse_usd_m('—'))

        rows = parse_askclash_html(SAMPLE_ASKCLASH_XRP_HTML)
        self.assertEqual(len(rows), 4)
        self.assertEqual(rows[0]['date'], '2026-11-23')
        self.assertEqual(rows[0]['total'], -0.99)
        self.assertEqual(rows[-1]['date'], '2026-12-04')
        self.assertEqual(rows[-1]['total'], 2.92)
        self.assertEqual(rows[-1]['funds']['XRPZ'], 2.92)

        summary = summarize_flows(rows, source='AskClash')
        self.assertEqual(summary['latestDate'], '2026-12-04')
        self.assertEqual(summary['latestNetFlow'], 2.92)
        self.assertEqual(summary['streakDays'], 1)
        self.assertEqual(summary['topFunds'][0], {'ticker': 'XRPZ', 'flow': 2.92})


if __name__ == '__main__':
    unittest.main()
