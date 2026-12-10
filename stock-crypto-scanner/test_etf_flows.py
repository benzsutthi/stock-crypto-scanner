import unittest

from build_etf_flows import (
    _parse_usd_m,
    parse_askclash_html,
    parse_farside_html,
    parse_xrp_insights_csv,
    summarize_flows,
)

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
    <tr><td>09 Dec 2026</td><td>-</td><td>-</td><td>-</td><td>-</td><td>0.0</td></tr>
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

SAMPLE_XRP_INSIGHTS_TOTALS = """date,funds_reporting,total_xrp_holdings,total_aum_usd,net_flow_xrp,net_flow_usd,xrp_price_usd,xrp_price_source,row_status
2026-12-07,7,1180000000,636640000,-4790000,-3880000,0.81,snapshot,settled
2026-12-08,7,1151204829,633120000,-33130000,-26850000,0.81,snapshot,settled
2026-12-09,7,1151204829,633120000,0,0,0.81,snapshot,provisional
"""

SAMPLE_XRP_INSIGHTS_FLOWS = """date,ticker,issuer,xrp_holdings,xrp_flow,flow_usd,flow_status,aum_usd,close_price_usd,volume_shares,volume_usd,row_status
2026-12-08,XRP,Bitwise,400169817,-20000000,-16200000,computed,317000000,8.80,1080000,9504000,settled
2026-12-08,XRPZ,Franklin,303309073,-13130000,-10650000,computed,254300000,8.55,730350,6244492,settled
2026-12-08,GXRP,Grayscale,64836426,,,excluded,70900000,15.26,41970,640462,settled
"""


class EtfFlowsTest(unittest.TestCase):
    def test_parse_farside_html_handles_negatives_and_skips_summaries(self):
        rows = parse_farside_html(SAMPLE_FARSIDE_HTML)
        self.assertEqual(len(rows), 4)
        self.assertEqual(rows[0]['date'], '2026-12-04')
        self.assertEqual(rows[0]['total'], 130.0)
        self.assertEqual(rows[0]['funds']['GBTC'], -25.0)
        self.assertEqual(rows[2]['date'], '2026-12-08')
        self.assertEqual(rows[2]['total'], -40.0)
        self.assertEqual(rows[2]['funds']['IBIT'], -15.0)

    def test_summarize_flows_skips_trailing_unreported_zero_row(self):
        rows = parse_farside_html(SAMPLE_FARSIDE_HTML)
        summary = summarize_flows(rows)
        self.assertEqual(summary['latestDate'], '2026-12-08')
        self.assertEqual(summary['pendingDate'], '2026-12-09')
        self.assertEqual(summary['latestNetFlow'], -40.0)
        self.assertEqual(summary['flow5d'], 350.0)
        self.assertEqual(summary['streakDays'], -1)
        self.assertEqual(summary['topFunds'][0]['ticker'], 'GBTC')
        self.assertEqual(summary['topFunds'][0]['flow'], -20.0)

        inflow_summary = summarize_flows(rows[:2])
        self.assertEqual(inflow_summary['streakDays'], 2)

    def test_parse_xrp_insights_csv_and_summarize(self):
        rows = parse_xrp_insights_csv(SAMPLE_XRP_INSIGHTS_TOTALS, SAMPLE_XRP_INSIGHTS_FLOWS)
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[-1]['date'], '2026-12-08')
        self.assertEqual(rows[-1]['total'], -26.85)
        self.assertEqual(rows[-1]['funds']['XRP'], -16.2)
        self.assertEqual(rows[-1]['funds']['XRPZ'], -10.65)
        self.assertNotIn('GXRP', rows[-1]['funds'])

        summary = summarize_flows(rows, source='XRP Insights')
        self.assertEqual(summary['latestDate'], '2026-12-08')
        self.assertEqual(summary['latestNetFlow'], -26.85)
        self.assertEqual(summary['streakDays'], -2)
        self.assertEqual(summary['topFunds'][0], {'ticker': 'XRP', 'flow': -16.2})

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
