import asyncio
import time

from .base import DataEnvelope, ProviderError, utc_now
from .yahoo import YahooProvider, CAPABILITIES as YAHOO_CAPABILITIES
from .stooq import StooqProvider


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
        for name, provider in providers:
            try:
                payload = await provider.chart(symbol, interval)
                cached = {"stored": time.monotonic(), "payload": payload, "provider": name, "fetched_at": utc_now()}
                self.cache[f"{symbol}:{interval}"] = cached
                return self._response(cached)
            except Exception as error:
                failures.append({"provider": name, "message": str(error)[:240]})
        cached = self.cache.get(f"{symbol}:{interval}")
        if cached:
            return self._response(cached, from_cache=True)
        raise ProviderError("Market data is unavailable from configured providers", provider="aggregate", kind="unavailable", status=502)
