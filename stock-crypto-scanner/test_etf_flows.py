import unittest

from build_etf_flows import parse_farside_html, summarize_flows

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


if __name__ == '__main__':
    unittest.main()
