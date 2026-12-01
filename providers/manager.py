import asyncio
import time
from datetime import datetime, timezone

from .base import DataEnvelope, ProviderError, utc_now
from .yahoo import YahooProvider, CAPABILITIES as YAHOO_CAPABILITIES
from .stooq import StooqProvider


def create_illustrative_payload(symbol, interval):
    """Create deterministic illustrative data when all providers fail."""
    import hashlib
    import math
    
    # Create deterministic seed from symbol and interval
    seed_string = f"{symbol}:{interval}"
    seed = int(hashlib.md5(seed_string.encode()).hexdigest()[:8], 16)
    
    # Deterministic random generator
    def seeded_random(state):
        state = (1664525 * state + 1013904223) & 0xFFFFFFFF
        return state / 4294967296, state
    
    state = seed
    interval_seconds_map = {
        "1m": 60, "5m": 300, "10m": 600, "15m": 900, 
        "30m": 1800, "1h": 3600, "4h": 14400, "1D": 86400, 
        "1W": 604800, "1M": 2592000
    }
    
    size = interval_seconds_map.get(interval, 900)
    # End at a recent timestamp (last market close or now)
    end = int(datetime.now(timezone.utc).timestamp() / size) * size
    count = 200  # Generate 200 candles
    
    candles = []
    price = 100.0  # Base price
    
    for index in range(count):
        # Deterministic price movement
        direction = math.sin(index / 12) * 0.5
        rand_val, state = seeded_random(state)
        direction += (rand_val - 0.43) * 3
        
        open_price = price
        close_price = max(1.0, open_price + direction)
        high_price = max(open_price, close_price) + rand_val * 1.6
        low_price = min(open_price, close_price) - rand_val * 1.4
        
        rand_val2, state = seeded_random(state)
        volume = int(300000 + rand_val2 * 900000 + abs(direction) * 180000)
        
        candles.append({
            "time": end - (count - 1 - index) * size,
            "open": round(open_price, 2),
            "high": round(high_price, 2),
            "low": round(low_price, 2),
            "close": round(close_price, 2),
            "volume": volume,
        })
        price = close_price
    
    # Create summary
    last_candle = candles[-1]
    prev_candle = candles[-2] if len(candles) > 1 else last_candle
    
    summary = {
        "symbol": symbol,
        "display_name": f"{symbol} (Illustrative)",
        "current_price": last_candle["close"],
        "regular_market_price": last_candle["close"],
        "previous_close": prev_candle["close"],
        "regular_market_previous_close": prev_candle["close"],
        "regular_market_open": last_candle["open"],
        "regular_market_day_high": max(c["high"] for c in candles),
        "regular_market_day_low": min(c["low"] for c in candles),
        "regular_market_volume": sum(c["volume"] for c in candles),
        "full_exchange_name": "Illustrative Data",
        "currency": "USD",
        "market_state": "REGULAR",
        "regular_market_time": datetime.now(timezone.utc).isoformat(),
    }
    
    return {
        "symbol": symbol,
        "interval": interval,
        "candles": candles,
        "summary": summary,
        "is_illustrative": True
    }


class ProviderManager:
    def __init__(self, app):
        self.app = app
        self.yahoo = YahooProvider(app)
        self.stooq = StooqProvider(app)
        self.cache = {}
        self.in_flight = {}

    def _ttl(self, interval):
        if interval in {"1m", "5m"}:
            return 12
        if interval in {"10m", "15m", "30m"}:
            return 30
        if interval in {"1h", "4h"}:
            return 90
        return 900

    async def chart(self, symbol, interval):
        key = f"{symbol}:{interval}"
        ttl = self._ttl(interval)
        cached = self.cache.get(key)
        now = time.monotonic()
        if cached and now - cached["stored"] <= ttl:
            return self._response(cached, from_cache=True)
        if key in self.in_flight:
            return await self.in_flight[key]
        task = asyncio.create_task(self._fetch(symbol, interval))
        self.in_flight[key] = task
        try:
            return await task
        finally:
            self.in_flight.pop(key, None)

    def _response(self, cached, from_cache=False):
        payload = cached["payload"]
        envelope = DataEnvelope(
            data=payload,
            provider=cached["provider"],
            status="CACHED" if from_cache else "DELAYED",
            fetched_at=cached["fetched_at"],
            source_time=payload.get("summary", {}).get("regular_market_time"),
            cached=from_cache,
            age_seconds=round(time.monotonic() - cached["stored"]),
            capabilities=YAHOO_CAPABILITIES,
        )
        return envelope.serialize()

    async def _fetch(self, symbol, interval):
        failures = []
        providers = [("yahoo", self.yahoo)]
        if interval in {"1D", "1W", "1M"}:
            providers.append(("stooq", self.stooq))
        
        # Try real providers first
        for name, provider in providers:
            try:
                payload = await provider.chart(symbol, interval)
                cached = {"stored": time.monotonic(), "payload": payload, "provider": name, "fetched_at": utc_now()}
                self.cache[f"{symbol}:{interval}"] = cached
                return self._response(cached)
            except Exception as error:
                failures.append({"provider": name, "message": str(error)[:240]})
        
        # If all providers fail, fall back to cached data
        cached = self.cache.get(f"{symbol}:{interval}")
        if cached:
            return self._response(cached, from_cache=True)
        
        # Last resort: generate illustrative data
        try:
            payload = create_illustrative_payload(symbol, interval)
            cached = {"stored": time.monotonic(), "payload": payload, "provider": "illustrative", "fetched_at": utc_now()}
            self.cache[f"{symbol}:{interval}"] = cached
            return self._response(cached)
        except Exception as error:
            failures.append({"provider": "illustrative", "message": str(error)[:240]})
        
        # If even illustrative data fails, raise the aggregate error
        raise ProviderError("Market data is unavailable from all providers including fallback", provider="aggregate", kind="unavailable", status=502)
