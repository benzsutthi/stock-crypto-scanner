"""Shared LINE Messaging API broadcast helper with retry-key idempotency."""
import time
import uuid

import requests

DEFAULT_SITE = 'https://benzsutthi.github.io/stock-crypto-scanner'
LINE_BROADCAST_URL = 'https://api.line.me/v2/bot/message/broadcast'


def make_retry_key(retry_scope: str, site: str = DEFAULT_SITE) -> str:
    """Derive a deterministic UUIDv5 retry key so retries within 24h never duplicate."""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f'{site}/{retry_scope.lstrip("/")}'))


def broadcast_messages(
    token: str,
    messages: list[dict],
    retry_scope: str,
    *,
    site: str = DEFAULT_SITE,
    timeout: int = 30,
    max_attempts: int = 3,
    post_fn=None,
    sleep_fn=None,
) -> str:
    """Send a LINE broadcast request with exponential backoff and 409 idempotency handling.

    Returns the retry key used for the request.
    """
    if not token:
        raise RuntimeError('LINE_CHANNEL_ACCESS_TOKEN secret is required')
    if not messages:
        raise ValueError('At least one LINE message is required')

    post = post_fn or requests.post
    sleep = sleep_fn or time.sleep
    retry_key = make_retry_key(retry_scope, site=site)
    headers = {'Authorization': f'Bearer {token}', 'X-Line-Retry-Key': retry_key}
    payload = {'messages': messages}

    for attempt in range(max_attempts):
        try:
            response = post(LINE_BROADCAST_URL, headers=headers, json=payload, timeout=timeout)
            if response.status_code == 409 and response.headers.get('x-line-accepted-request-id'):
                return retry_key
            if isinstance(response.status_code, int) and response.status_code >= 500 and attempt < max_attempts - 1:
                sleep(2 ** (attempt + 1))
                continue
            response.raise_for_status()
            return retry_key
        except (requests.Timeout, requests.ConnectionError):
            if attempt == max_attempts - 1:
                raise
            sleep(2 ** (attempt + 1))

    return retry_key
