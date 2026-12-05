"""Twelve Data provider — primary historical source when TWELVEDATA_API_KEY is set.

Docs: https://twelvedata.com/docs
- /time_series: OHLCV history. Intervals 1min,5min,15min,30min,1h,1day,1week,1month.
  10m is NOT native -> fetched as 5min and aggregated x2.
- /quote: latest price summary with is_market_open.
Free tier: 8 credits/min, 800/day, 1 credit per symbol per request.
prepost (extended hours) requires the Pro plan; without it bars cover regular
session only.
"""
import os
from datetime import datetime, timezone

from .base import HttpProvider, ProviderError, aggregate_candles, numeric, us_session_key, utc_now, validate_candle

API_BASE = os.getenv("TWELVEDATA_API_BASE", "https://api.twelvedata.com")

# Requested interval -> (twelvedata interval, aggregate factor)
INTERVAL_MAP = {
    "1m": ("1min", 1),
    "5m": ("5min", 1),
    "10m": ("5min", 2),   # aggregated from 5min
    "15m": ("15min", 1),
    "30m": ("30min", 1),
    "1h": ("1h", 1),
    "1D": ("1day", 1),
    "1W": ("1week", 1),
    "1M": ("1month", 1),
}
# How many bars of the source interval to request per chart interval
OUTPUT_SIZE = {"1m": 500, "5m": 1000, "10m": 1000, "15m": 800, "30m": 600, "1h": 500, "1D": 500, "1W": 500, "1M": 300}
CAPABILITIES = {"historical": True, "quotes": True, "websocket": True, "realtime": True, "extendedHours": False, "intraday10m": False}

# Credits spent per chart load (time_series=1). Tracked to respect 8/min free tier.
CREDITS_PER_MINUTE = 8


class TwelveDataProvider(HttpProvider):
    name = "twelvedata"
    timeout_seconds = 20

    def __init__(self, app):
        super().__init__(app)
        self.api_key = os.getenv("TWELVEDATA_API_KEY", "")
        self._credit_window = []

    @property
    def available(self):
        return bool(self.api_key)

    def _consume_credit(self):
        now = datetime.now(timezone.utc).timestamp()
        self._credit_window = [stamp for stamp in self._credit_window if now - stamp < 60]
        if len(self._credit_window) >= CREDITS_PER_MINUTE:
            raise ProviderError(
                "twelvedata free-tier credit budget exhausted for this minute",
                provider=self.name, kind="rate_limit", status=429,
            )
        self._credit_window.append(now)

    async def chart(self, symbol, interval):
        if not self.available:
            raise ProviderError("twelvedata is not configured (missing TWELVEDATA_API_KEY)", provider=self.name, kind="unavailable", retryable=False)
        source_interval, factor = INTERVAL_MAP.get(interval, ("5min", 1))
        self._consume_credit()
        url = (
            f"{API_BASE}/time_series?symbol={symbol}&interval={source_interval}"
            f"&outputsize={OUTPUT_SIZE.get(interval, 500)}&order=ASC&timezone=UTC"
            f"&format=JSON&apikey={self.api_key}"
        )
        payload = await self.request(url)
        if payload.get("status") == "error" or payload.get("code") in (401, 403, 429):
            message = payload.get("message") or "twelvedata rejected the request"
            kind = "rate_limit" if payload.get("code") == 429 else "unauthorized"
            raise ProviderError(f"twelvedata: {message}", provider=self.name, kind=kind, status=429 if kind == "rate_limit" else 403, retryable=kind == "rate_limit")
        values = payload.get("values") or []
        candles = []
        for row in values:
            try:
                parsed = datetime.strptime(row["datetime"], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
                candle = {
                    "time": int(parsed.timestamp()),
                    "open": numeric(row.get("open"), "open"),
                    "high": numeric(row.get("high"), "high"),
                    "low": numeric(row.get("low"), "low"),
                    "close": numeric(row.get("close"), "close"),
                    "volume": numeric(row.get("volume") or 0, "volume"),
                }
            except (KeyError, ValueError, TypeError):
                continue
            if validate_candle(candle):
                candles.append(candle)
        if not candles:
            raise ProviderError("twelvedata returned no valid candles", provider=self.name, kind="invalid", retryable=False)
        candles.sort(key=lambda item: item["time"])
        if factor > 1:
            candles = aggregate_candles(candles, interval)
        meta = payload.get("meta") or {}
        summary = self._summary_from_last(symbol, candles, meta)
        return {"symbol": symbol, "interval": interval, "candles": candles, "summary": summary, "delayed": False}

    def _summary_from_last(self, symbol, candles, meta):
        last = candles[-1]
        previous = candles[-2] if len(candles) > 1 else last
        session = us_session_key()
        return {
            "symbol": symbol,
            "display_name": meta.get("name") or symbol,
            "current_price": last["close"],
            "regular_market_price": last["close"],
            "previous_close": previous["close"],
            "regular_market_previous_close": previous["close"],
            "regular_market_open": last["open"],
            "regular_market_day_high": max(item["high"] for item in candles[-26:]) if candles else last["high"],
            "regular_market_day_low": min(item["low"] for item in candles[-26:]) if candles else last["low"],
            "regular_market_volume": sum(item["volume"] for item in candles[-26:] if item["volume"]),
            "full_exchange_name": meta.get("exchange") or "US",
            "currency": meta.get("currency") or "USD",
            "market_state": "REGULAR" if session == "REGULAR" else session,
            "regular_market_time": datetime.fromtimestamp(last["time"], tz=timezone.utc).isoformat(),
        }

    async def quote(self, symbol):
        """Fresh quote summary (1 credit). Used by the live hub when configured."""
        if not self.available:
            raise ProviderError("twelvedata is not configured", provider=self.name, kind="unavailable", retryable=False)
        self._consume_credit()
        url = f"{API_BASE}/quote?symbol={symbol}&apikey={self.api_key}"
        payload = await self.request(url)
        if payload.get("status") == "error":
            raise ProviderError(f"twelvedata: {payload.get('message', 'quote failed')}", provider=self.name, kind="invalid", retryable=False)
        session = us_session_key()
        return {
            "symbol": symbol,
            "display_name": payload.get("name") or symbol,
            "current_price": numeric(payload.get("close"), "close"),
            "regular_market_price": numeric(payload.get("close"), "close"),
            "previous_close": numeric(payload.get("previous_close"), "previous_close"),
            "regular_market_previous_close": numeric(payload.get("previous_close"), "previous_close"),
            "regular_market_open": numeric(payload.get("open"), "open"),
            "regular_market_day_high": numeric(payload.get("high"), "high"),
            "regular_market_day_low": numeric(payload.get("low"), "low"),
            "regular_market_volume": numeric(payload.get("volume") or 0, "volume"),
            "full_exchange_name": payload.get("exchange") or "US",
            "currency": payload.get("currency") or "USD",
            "market_state": session,
            "regular_market_time": utc_now(),
            "is_market_open": bool(payload.get("is_market_open")),
        }
