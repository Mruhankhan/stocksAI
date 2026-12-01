"""Unified market-data engine.

Failover chain (candles):      twelvedata -> massive -> finnhub -> yahoo -> stooq*
Failover chain (live quotes):  finnhub    -> twelvedata
Chain built at runtime: only providers with configured keys are eligible, except
yahoo/stooq which are always-on keyless sources. *stooq covers 1D/1W/1M only.

Guarantees:
- Real market data only. No synthetic prices are ever generated. If every
  provider fails, the request fails with a clear 502 and the frontend shows an
  explicit error + retry. The ONLY exception is serving previously fetched
  real data from cache, labeled stale: true, status: STALE.
- Per-provider circuit breaker: 3 consecutive failures open the breaker for a
  cooldown so dead providers do not slow every request.
- Request deduplication: concurrent identical chart requests share one fetch.
- Exponential backoff retries happen inside each provider's HTTP layer.
- Stale-data detection: candles older than 3 intervals (or 15 minutes for 1m)
  during an active US session are flagged stale: true in the envelope.
"""
import asyncio
import os
import time
from datetime import datetime, timezone

from .base import (
    DataEnvelope, INTERVAL_SECONDS, ProviderError, aggregate_candles,
    session_allows_trading, us_session_key, utc_now, validate_candle,
)
from .yahoo import YahooProvider
from .stooq import StooqProvider
from .twelvedata import TwelveDataProvider
from .massive import MassiveProvider
from .finnhub import FinnhubProvider

CACHE_TTL = {"1m": 10, "5m": 20, "10m": 40, "15m": 40, "30m": 40, "1h": 90, "4h": 180, "1D": 900, "1W": 1800, "1M": 3600}
BREAKER_THRESHOLD = 3
BREAKER_COOLDOWN = 120  # seconds a provider is skipped after repeated failures


class ProviderManager:
    def __init__(self, app):
        self.app = app
        self.yahoo = YahooProvider(app)
        self.stooq = StooqProvider(app)
        self.twelvedata = TwelveDataProvider(app)
        self.massive = MassiveProvider(app)
        self.finnhub = FinnhubProvider(app)
        self.cache = {}
        self.in_flight = {}
        self.breakers = {}  # name -> {"failures": int, "opened_at": float}
        self.offline = os.getenv("STOCKSAI_OFFLINE", "") == "1"  # test hook: simulate total provider failure

    # ------------------------------------------------------------------ chain
    def _candle_chain(self, interval):
        chain = []
        if self.twelvedata.available:
            chain.append(("twelvedata", self.twelvedata))
        if self.massive.available:
            chain.append(("massive", self.massive))
        if self.finnhub.available and not self.finnhub.candles_blocked:
            chain.append(("finnhub", self.finnhub))
        chain.append(("yahoo", self.yahoo))
        if interval in {"1D", "1W", "1M"}:
            chain.append(("stooq", self.stooq))
        return chain

    def _quote_chain(self):
        chain = []
        if self.finnhub.available:
            chain.append(("finnhub", self.finnhub))
        if self.twelvedata.available:
            chain.append(("twelvedata", self.twelvedata))
        return chain

    def _breaker_open(self, name):
        breaker = self.breakers.get(name)
        if not breaker or breaker["failures"] < BREAKER_THRESHOLD:
            return False
        if time.monotonic() - breaker["opened_at"] >= BREAKER_COOLDOWN:
            self.breakers[name] = {"failures": 0, "opened_at": 0.0}  # half-open: allow retry
            return False
        return True

    def _record_failure(self, name):
        breaker = self.breakers.setdefault(name, {"failures": 0, "opened_at": 0.0})
        breaker["failures"] += 1
        if breaker["failures"] >= BREAKER_THRESHOLD:
            breaker["opened_at"] = time.monotonic()

    def _record_success(self, name):
        self.breakers[name] = {"failures": 0, "opened_at": 0.0}

    # ------------------------------------------------------------------ cache
    def _ttl(self, interval):
        return CACHE_TTL.get(interval, 60)

    def _detect_stale(self, payload, interval):
        """Flag data whose last candle is too old for the current session."""
        candles = payload.get("candles") or []
        if not candles:
            return False
        last_time = candles[-1]["time"]
        age = time.time() - last_time
        if not session_allows_trading(us_session_key()):
            # Closed sessions legitimately have old last candles.
            return age > 6 * 86400
        threshold = max(3 * INTERVAL_SECONDS.get(interval, 60), 900)
        return age > threshold

    # ----------------------------------------------------------------- public
    async def chart(self, symbol, interval):
        key = f"{symbol}:{interval}"
        ttl = self._ttl(interval)
        cached = self.cache.get(key)
        now = time.monotonic()
        if cached and now - cached["stored"] <= ttl:
            envelope = self._response(cached, from_cache=True)
            envelope["meta"]["stale"] = self._detect_stale(cached["payload"], interval)
            return envelope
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
            status="CACHED" if from_cache else "OK",
            fetched_at=cached["fetched_at"],
            source_time=payload.get("summary", {}).get("regular_market_time"),
            cached=from_cache,
            stale=False,
            delayed=bool(payload.get("delayed")) or from_cache,
            attempts=cached.get("attempts", 1),
            age_seconds=round(time.monotonic() - cached["stored"]),
            capabilities=payload.get("capabilities", {}),
        )
        return envelope.serialize()

    async def _fetch(self, symbol, interval):
        failures = []
        attempts = 0
        if not self.offline:
            for name, provider in self._candle_chain(interval):
                if self._breaker_open(name):
                    failures.append({"provider": name, "message": "circuit breaker open (recent failures)"})
                    continue
                try:
                    attempts += 1
                    payload = await provider.chart(symbol, interval)
                    self._record_success(name)
                    if interval == "10m" and name in {"yahoo", "finnhub"}:
                        # These sources return 5m/1m granularity; aggregate to 10m.
                        payload["candles"] = aggregate_candles(payload["candles"], interval)
                    payload.setdefault("capabilities", {})
                    cached = {
                        "stored": time.monotonic(),
                        "payload": payload,
                        "provider": name,
                        "fetched_at": utc_now(),
                        "attempts": attempts,
                    }
                    self.cache[f"{symbol}:{interval}"] = cached
                    envelope = self._response(cached)
                    envelope["meta"]["stale"] = self._detect_stale(payload, interval)
                    return envelope
                except ProviderError as error:
                    self._record_failure(name)
                    failures.append({"provider": name, "message": str(error)[:240], "kind": error.kind})
                except Exception as error:  # defensive: never leak a raw traceback as data
                    self._record_failure(name)
                    failures.append({"provider": name, "message": f"{type(error).__name__}: {error}"[:240], "kind": "unexpected"})

        # Total failure: serve previously fetched REAL data, explicitly stale.
        cached = self.cache.get(f"{symbol}:{interval}")
        if cached:
            envelope = self._response(cached, from_cache=True)
            envelope["meta"]["stale"] = True
            envelope["meta"]["status"] = "STALE"
            envelope["meta"]["failures"] = failures
            return envelope

        raise ProviderError(
            "Market data is unavailable from all configured providers: "
            + "; ".join(f"{item['provider']} ({item['message']})" for item in failures[-3:]),
            provider="aggregate",
            kind="unavailable",
            status=502,
        )

    # ---------------------------------------------------------------- summary
    async def summary(self, symbol):
        """Live quote chain first (real-time), else chart-derived summary."""
        if not self.offline:
            for name, provider in self._quote_chain():
                if self._breaker_open(name):
                    continue
                try:
                    quote = await provider.quote(symbol)
                    self._record_success(name)
                    quote["delayed"] = False
                    return quote, {"provider": name, "realtime": True}
                except ProviderError as error:
                    self._record_failure(name)
                except Exception:
                    self._record_failure(name)
        envelope = await self.chart(symbol, "1D")
        summary = envelope["data"].get("summary")
        if not summary:
            candles = envelope["data"]["candles"]
            latest = candles[-1]
            previous = candles[-2] if len(candles) > 1 else latest
            summary = {
                "symbol": symbol,
                "display_name": symbol,
                "current_price": latest["close"],
                "regular_market_price": latest["close"],
                "previous_close": previous["close"],
                "regular_market_previous_close": previous["close"],
                "regular_market_open": latest["open"],
                "regular_market_day_high": latest["high"],
                "regular_market_day_low": latest["low"],
                "regular_market_volume": latest["volume"],
                "full_exchange_name": "Chart provider",
                "market_state": us_session_key(),
            }
        return summary, {"provider": envelope["meta"]["provider"], "realtime": False, "delayed": envelope["meta"].get("delayed", True)}

    # ----------------------------------------------------------------- status
    def status(self):
        from . import massive, finnhub, twelvedata
        return {
            "session": us_session_key(),
            "providers": {
                "twelvedata": {"configured": self.twelvedata.available, "capabilities": twelvedata.CAPABILITIES},
                "massive": {"configured": self.massive.available, "capabilities": massive.CAPABILITIES},
                "finnhub": {"configured": self.finnhub.available, "candlesBlocked": self.finnhub.candles_blocked, "capabilities": finnhub.CAPABILITIES},
                "yahoo": {"configured": True, "capabilities": {"historical": True, "quotes": True, "websocket": False, "realtime": False}},
                "stooq": {"configured": True, "capabilities": {"historical": True, "quotes": False, "websocket": False, "realtime": False}},
            },
            "offlineHook": self.offline,
        }
