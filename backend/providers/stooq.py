"""Stooq daily/weekly/monthly CSV — optional fallback (requires STOOQ_API_KEY).

Since early 2026 ``stooq.com/q/d/l/`` no longer returns CSV to anonymous
clients: it serves an HTML JavaScript proof-of-work page and the download
link needs an ``apikey`` that Stooq issues after a CAPTCHA on
``stooq.com/q/d/?s=<symbol>&get_apikey``. StocksAI does not try to solve or
bypass that challenge. When ``STOOQ_API_KEY`` is set the key is appended to
the request; without it the provider is simply not part of the chain.

Stooq symbols: lower case with a market suffix (``aapl.us``); class shares
use a dash (``brk-b.us``). Daily bars are stamped at midnight UTC and are
re-aligned to the session-open convention used by every StocksAI provider.
"""
import csv
import io
import os
from datetime import datetime, timezone

from .base import (
    HttpProvider, ProviderError, align_daily_candles, is_plain_equity_symbol,
    numeric, symbol_not_found, unsupported, validate_candle,
)

INTERVAL_CODES = {"1D": "d", "1W": "w", "1M": "m"}
CAPABILITIES = {"historical": True, "quotes": False, "websocket": False, "realtime": False,
                "intraday": False, "requiresKey": True}


def stooq_symbol(symbol):
    return f"{symbol.lower().replace('.', '-')}.us"


class StooqProvider(HttpProvider):
    name = "stooq"
    timeout_seconds = 15

    def __init__(self, app):
        super().__init__(app)
        self.api_key = os.getenv("STOOQ_API_KEY", "")

    @property
    def available(self):
        return bool(self.api_key)

    async def chart(self, symbol, interval):
        if interval not in INTERVAL_CODES:
            raise unsupported(self.name, f"{interval} candles (daily, weekly and monthly only)")
        if not self.available:
            raise ProviderError("stooq requires STOOQ_API_KEY (CAPTCHA-issued key)", provider=self.name, kind="blocked", retryable=False)
        if not is_plain_equity_symbol(symbol):
            raise symbol_not_found(self.name, symbol)
        url = f"https://stooq.com/q/d/l/?s={stooq_symbol(symbol)}&i={INTERVAL_CODES[interval]}&apikey={self.api_key}"
        text = await self.request(url, expect="text", max_attempts=2)
        head = text[:200].lower()
        if "exceeded the daily hits limit" in head:
            raise ProviderError("stooq daily request quota exceeded", provider=self.name, kind="rate_limit", status=429, retryable=False)
        if head.startswith("no data") or not head.startswith("date"):
            if "apikey" in head or "api key" in head:
                raise ProviderError("stooq rejected the API key", provider=self.name, kind="unauthorized", status=403, retryable=False)
            raise symbol_not_found(self.name, symbol)
        candles = []
        for row in csv.DictReader(io.StringIO(text)):
            try:
                candle = {
                    "time": int(datetime.fromisoformat(row["Date"]).replace(tzinfo=timezone.utc).timestamp()),
                    "open": numeric(row["Open"], "open"),
                    "high": numeric(row["High"], "high"),
                    "low": numeric(row["Low"], "low"),
                    "close": numeric(row["Close"], "close"),
                    "volume": numeric(row.get("Volume") or 0, "volume"),
                }
            except (ValueError, TypeError, KeyError):
                continue
            if validate_candle(candle):
                candles.append(candle)
        candles = align_daily_candles(candles)
        if not candles:
            raise symbol_not_found(self.name, symbol, "no valid rows")
        return {"symbol": symbol, "interval": interval, "sourceInterval": interval, "candles": candles, "delayed": True}
