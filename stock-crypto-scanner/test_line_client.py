import unittest
from unittest.mock import MagicMock

import requests

from line_client import broadcast_messages, make_retry_key


class LineClientTest(unittest.TestCase):
    def test_retry_key_is_deterministic_per_scope(self):
        k1 = make_retry_key('daily-picks/2026-12-06')
        k2 = make_retry_key('/daily-picks/2026-12-06')
        k3 = make_retry_key('daily-picks/2026-12-07')
        self.assertEqual(k1, k2)
        self.assertNotEqual(k1, k3)

    def test_retries_on_5xx_and_accepts_409_with_request_id(self):
        resp_500 = MagicMock(status_code=502, headers={})
        resp_409 = MagicMock(status_code=409, headers={'x-line-accepted-request-id': 'req-42'})
        post = MagicMock(side_effect=[resp_500, resp_409])
        sleep = MagicMock()

        key = broadcast_messages(
            'tok',
            [{'type': 'text', 'text': 'hello'}],
            'watchlist/All/2026-12-06',
            post_fn=post,
            sleep_fn=sleep,
        )
        self.assertEqual(post.call_count, 2)
        self.assertEqual(sleep.call_count, 1)
        self.assertEqual(post.call_args_list[0].kwargs['headers']['X-Line-Retry-Key'], key)
        self.assertEqual(post.call_args_list[1].kwargs['headers']['X-Line-Retry-Key'], key)

    def test_retries_on_timeout_then_succeeds(self):
        resp_200 = MagicMock(status_code=200, headers={})
        post = MagicMock(side_effect=[requests.Timeout('timeout'), resp_200])
        sleep = MagicMock()

        broadcast_messages(
            'tok',
            [{'type': 'text', 'text': 'ok'}],
            'daily-portfolio/2026-12-06',
            post_fn=post,
            sleep_fn=sleep,
        )
        self.assertEqual(post.call_count, 2)
        resp_200.raise_for_status.assert_called_once()

    def test_rejects_missing_token_or_messages(self):
        with self.assertRaises(RuntimeError):
            broadcast_messages('', [{'type': 'text', 'text': 'hi'}], 'scope')
        with self.assertRaises(ValueError):
            broadcast_messages('tok', [], 'scope')


if __name__ == '__main__':
    unittest.main()
