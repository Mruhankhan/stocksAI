"""Massive provider (formerly Polygon.io) — secondary historical source when MASSIVE_API_KEY is set.

Docs: https://massive.com/docs/rest/stocks/overview
- /v2/aggs/ticker/{symbol}/range/{multiplier}/{timespan}/{from_ms}/{to_ms}: OHLCV aggregates.
  Native multipliers 1,5,10,15,30,60 over minute/hour/day/week/month spans, so every
  StocksAI interval including 10m is natively supported.
- /v3/reference/tickers/{symbol}: display name + exchange metadata.
Free tier: 5 REST requests/minute, 2 years of history, end-of-day (15-min delayed
on legacy Polygon free plans) -> data from this provider is always marked delayed.
"""
import os
from datetime import datetime, timedelta, timezone

from .base import HttpProvider, ProviderError, numeric, us_session_key, utc_now, validate_candle

API_BASE = os.getenv("MASSIVE_API_BASE", "https://api.massive.com")

# interval -> (multiplier, timespan)
INTERVAL_MAP = {
    "1m": (1, "minute"),
    "5m": (5, "minute"),
    "10m": (10, "minute"),
    "15m": (15, "minute"),
    "30m": (30, "minute"),
    "1h": (1, "hour"),
    "1D": (1, "day"),
    "1W": (1, "week"),
    "1M": (1, "month"),
}
LOOKBACK = {
    "1m": timedelta(days=2), "5m": timedelta(days=6), "10m": timedelta(days=8),
    "15m": timedelta(days=10), "30m": timedelta(days=14), "1h": timedelta(days=40),
    "1D": timedelta(days=730), "1W": timedelta(days=1825), "1M": timedelta(days=3650),
}
# Free tier allows 5 requests/minute; keep a hard budget under it.
REQUESTS_PER_MINUTE = 4
CAPABILITIES = {"historical": True, "quotes": False, "websocket": True, "realtime": False, "extendedHours": False, "intraday10m": True}


class MassiveProvider(HttpProvider):
    name = "massive"
    timeout_seconds = 20

    def __init__(self, app):
        super().__init__(app)
        self.api_key = os.getenv("MASSIVE_API_KEY", "")
        self._request_window = []
        self._ticker_meta = {}

    @property
    def available(self):
        return bool(self.api_key)

    def _consume_slot(self):
        now = datetime.now(timezone.utc).timestamp()
        self._request_window = [stamp for stamp in self._request_window if now - stamp < 60]
        if len(self._request_window) >= REQUESTS_PER_MINUTE:
            raise ProviderError(
                "massive free-tier request budget exhausted for this minute",
                provider=self.name, kind="rate_limit", status=429,
            )
        self._request_window.append(now)

    async def _ticker_details(self, symbol):
        if symbol in self._ticker_meta:
            return self._ticker_meta[symbol]
        self._consume_slot()
        url = f"{API_BASE}/v3/reference/tickers/{symbol}?apiKey={self.api_key}"
        payload = await self.request(url, max_attempts=1)
        result = payload.get("results") or {}
        self._ticker_meta[symbol] = {
            "display_name": result.get("name") or symbol,
            "full_exchange_name": (result.get("primary_exchange") or "US").upper(),
            "currency": result.get("currency_name", "usd").upper() if result.get("currency_name") else "USD",
        }
        return self._ticker_meta[symbol]

    async def chart(self, symbol, interval):
        if not self.available:
            raise ProviderError("massive is not configured (missing MASSIVE_API_KEY)", provider=self.name, kind="unavailable", retryable=False)
        multiplier, timespan = INTERVAL_MAP.get(interval, (1, "day"))
        end = datetime.now(timezone.utc)
        start = end - LOOKBACK.get(interval, timedelta(days=730))
        self._consume_slot()
        url = (
            f"{API_BASE}/v2/aggs/ticker/{symbol}/range/{multiplier}/{timespan}/"
            f"{int(start.timestamp() * 1000)}/{int(end.timestamp() * 1000)}"
            f"?adjusted=true&sort=asc&limit=50000&apiKey={self.api_key}"
        )
        payload = await self.request(url, max_attempts=1)
        if payload.get("status") not in {"OK", "DELAYED"} or not payload.get("results"):
            raise ProviderError("massive returned no aggregate results", provider=self.name, kind="invalid", retryable=False)
        candles = []
        for row in payload["results"]:
            candle = {
                "time": int(row["t"] // 1000),
                "open": numeric(row.get("o"), "open"),
                "high": numeric(row.get("h"), "high"),
                "low": numeric(row.get("l"), "low"),
                "close": numeric(row.get("c"), "close"),
                "volume": numeric(row.get("v") or 0, "volume"),
            }
            if validate_candle(candle):
                candles.append(candle)
        if not candles:
            raise ProviderError("massive returned no valid candles", provider=self.name, kind="invalid", retryable=False)
        candles.sort(key=lambda item: item["time"])
        meta = await self._ticker_details(symbol)
        session = us_session_key()
        last = candles[-1]
        previous = candles[-2] if len(candles) > 1 else last
        summary = {
            "symbol": symbol,
            "display_name": meta["display_name"],
            "current_price": last["close"],
            "regular_market_price": last["close"],
            "previous_close": previous["close"],
            "regular_market_previous_close": previous["close"],
            "regular_market_open": last["open"],
            "regular_market_day_high": max(item["high"] for item in candles),
            "regular_market_day_low": min(item["low"] for item in candles),
            "regular_market_volume": sum(item["volume"] for item in candles),
            "full_exchange_name": meta["full_exchange_name"],
            "currency": meta["currency"],
            "market_state": session,
            "regular_market_time": datetime.fromtimestamp(last["time"], tz=timezone.utc).isoformat(),
        }
        return {"symbol": symbol, "interval": interval, "candles": candles, "summary": summary, "delayed": True}

    async def quote(self, symbol):
        # Aggregates-only budget is too tight for quote polling; not supported.
        raise ProviderError("massive quotes are not used (budget reserved for history)", provider=self.name, kind="unavailable", retryable=False)
