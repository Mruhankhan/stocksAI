"""Finnhub provider — real-time quotes (free) and optional historical candles.

Docs: https://finnhub.io/docs/api
- /quote: free real-time US equity quote {c,d,dp,h,l,o,pc,t}.
- /stock/candle: OHLCV history. Returns 403 on the free tier — the first 403
  permanently blocks this capability and the manager falls through to other
  providers. Resolutions 1,5,15,30,60,D,W,M (no 10m -> 5m aggregated x2).
- WebSocket trades (wss://ws.finnhub.io) are handled by the live quote hub in
  backend/server.py, not here.
Free tier: 60 API calls/minute, 30 req/sec global cap.
"""
import os
from datetime import datetime, timedelta, timezone

from .base import HttpProvider, ProviderError, aggregate_candles, numeric, us_session_key, utc_now, validate_candle

API_BASE = os.getenv("FINNHUB_API_BASE", "https://finnhub.io/api/v1")

RESOLUTION_MAP = {"1m": "1", "5m": "5", "10m": "5", "15m": "15", "30m": "30", "1h": "60", "1D": "D", "1W": "W", "1M": "M"}
AGGREGATE_FACTOR = {"10m": 2}
LOOKBACK = {
    "1m": timedelta(hours=6), "5m": timedelta(days=2), "10m": timedelta(days=2),
    "15m": timedelta(days=3), "30m": timedelta(days=5), "1h": timedelta(days=14),
    "1D": timedelta(days=365), "1W": timedelta(days=1095), "1M": timedelta(days=2190),
}
CAPABILITIES = {"historical": True, "quotes": True, "websocket": True, "realtime": True, "extendedHours": False, "intraday10m": False}


class FinnhubProvider(HttpProvider):
    name = "finnhub"
    timeout_seconds = 15

    def __init__(self, app):
        super().__init__(app)
        self.api_key = os.getenv("FINNHUB_API_KEY", "")
        self.candles_blocked = False  # set after the first 403 (free tier)

    @property
    def available(self):
        return bool(self.api_key)

    async def chart(self, symbol, interval):
        if not self.available:
            raise ProviderError("finnhub is not configured (missing FINNHUB_API_KEY)", provider=self.name, kind="unavailable", retryable=False)
        if self.candles_blocked:
            raise ProviderError("finnhub historical candles unavailable on this plan (403)", provider=self.name, kind="unauthorized", status=403, retryable=False)
        resolution = RESOLUTION_MAP.get(interval, "D")
        end = datetime.now(timezone.utc)
        start = end - LOOKBACK.get(interval, timedelta(days=365))
        url = (
            f"{API_BASE}/stock/candle?symbol={symbol}&resolution={resolution}"
            f"&from={int(start.timestamp())}&to={int(end.timestamp())}&token={self.api_key}"
        )
        try:
            payload = await self.request(url, max_attempts=1)
        except ProviderError as error:
            if error.status == 403:
                self.candles_blocked = True
                raise ProviderError("finnhub historical candles require a paid plan", provider=self.name, kind="unauthorized", status=403, retryable=False)
            raise
        if payload.get("s") != "ok":
            raise ProviderError(f"finnhub candles status: {payload.get('s', 'error')}", provider=self.name, kind="invalid", retryable=False)
        times = payload.get("t") or []
        opens = payload.get("o") or []
        highs = payload.get("h") or []
        lows = payload.get("l") or []
        closes = payload.get("c") or []
        volumes = payload.get("v") or []
        candles = []
        for index, timestamp in enumerate(times):
            try:
                candle = {
                    "time": int(timestamp),
                    "open": numeric(opens[index], "open"),
                    "high": numeric(highs[index], "high"),
                    "low": numeric(lows[index], "low"),
                    "close": numeric(closes[index], "close"),
                    "volume": numeric(volumes[index] if index < len(volumes) else 0, "volume"),
                }
            except (IndexError, TypeError, ValueError):
                continue
            if validate_candle(candle):
                candles.append(candle)
        if not candles:
            raise ProviderError("finnhub returned no valid candles", provider=self.name, kind="invalid", retryable=False)
        candles.sort(key=lambda item: item["time"])
        if AGGREGATE_FACTOR.get(interval, 1) > 1:
            candles = aggregate_candles(candles, interval)
        last = candles[-1]
        previous = candles[-2] if len(candles) > 1 else last
        session = us_session_key()
        summary = {
            "symbol": symbol,
            "display_name": symbol,
            "current_price": last["close"],
            "regular_market_price": last["close"],
            "previous_close": previous["close"],
            "regular_market_previous_close": previous["close"],
            "regular_market_open": last["open"],
            "regular_market_day_high": max(item["high"] for item in candles),
            "regular_market_day_low": min(item["low"] for item in candles),
            "regular_market_volume": sum(item["volume"] for item in candles),
            "full_exchange_name": "US",
            "currency": "USD",
            "market_state": session,
            "regular_market_time": datetime.fromtimestamp(last["time"], tz=timezone.utc).isoformat(),
        }
        return {"symbol": symbol, "interval": interval, "candles": candles, "summary": summary, "delayed": False}

    async def quote(self, symbol):
        if not self.available:
            raise ProviderError("finnhub is not configured", provider=self.name, kind="unavailable", retryable=False)
        url = f"{API_BASE}/quote?symbol={symbol}&token={self.api_key}"
        payload = await self.request(url, max_attempts=1)
        current = numeric(payload.get("c"), "current")
        if current <= 0:
            raise ProviderError("finnhub quote returned no price (unknown symbol or no data)", provider=self.name, kind="invalid", retryable=False)
        session = us_session_key()
        return {
            "symbol": symbol,
            "display_name": symbol,
            "current_price": current,
            "regular_market_price": current,
            "previous_close": numeric(payload.get("pc") or current, "previous_close"),
            "regular_market_previous_close": numeric(payload.get("pc") or current, "previous_close"),
            "regular_market_open": numeric(payload.get("o") or current, "open"),
            "regular_market_day_high": numeric(payload.get("h") or current, "high"),
            "regular_market_day_low": numeric(payload.get("l") or current, "low"),
            "regular_market_volume": 0,
            "full_exchange_name": "US",
            "currency": "USD",
            "market_state": session,
            "regular_market_time": datetime.fromtimestamp(payload.get("t") or utc_now().timestamp() if isinstance(payload.get("t"), (int, float)) else datetime.now(timezone.utc).timestamp(), tz=timezone.utc).isoformat(),
            "realtime": True,
        }
