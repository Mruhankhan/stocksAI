"""Unified market-data engine.

Failover chain (candles):
    twelvedata* -> massive* -> finnhub* -> yahoo -> nasdaq (1D/1W/1M) -> stooq** (1D/1W/1M)
Failover chain (quotes):
    finnhub* -> twelvedata* -> yahoo -> nasdaq -> chart-derived summary

``*`` only when the provider's API key is configured. ``**`` only when
``STOOQ_API_KEY`` is set (Stooq now gates CSV downloads behind a key).
Yahoo and Nasdaq are keyless, so basic charts, quotes and daily history work
with no configuration at all.

Guarantees:
- Real market data only. No synthetic prices are ever generated. If every
  provider fails, the request fails with a clear error and the frontend shows
  an explicit error + retry. The ONLY exception is serving previously fetched
  real data from cache, labelled ``stale: true, status: STALE``.
- The symbol in every response is the canonical symbol that was requested;
  providers that return a different instrument are rejected.
- ``not_found`` / ``unsupported`` answers describe the request, not provider
  health, so they never trip a circuit breaker. If every provider says the
  symbol does not exist the API answers 404, not 502.
- Per-provider circuit breaker: 3 consecutive genuine failures open the
  breaker for a cooldown so dead providers do not slow every request.
- Request deduplication for charts and quotes; TTL caches for both.
- Daily/weekly/monthly bars from every provider share one timestamp
  convention (09:30 America/New_York on the trading date), so multi-symbol
  research aligns by timestamp regardless of which provider served a symbol.
- Every response carries a ``freshness`` label: ``live`` (real-time feed),
  ``delayed`` (fresh fetch from a delayed source), ``cached`` (served from the
  TTL cache), ``stale`` (all providers failing, old real data) or
  ``end-of-day`` (daily-only source such as Nasdaq history).
"""
import asyncio
import os
import time

from .base import (
    DataEnvelope, INTERVAL_SECONDS, NON_HEALTH_KINDS, ProviderError, aggregate_calendar,
    aggregate_candles, align_daily_candles, normalize_symbol, session_allows_trading,
    us_session_key, utc_now, validate_candle,
)
from .yahoo import YahooProvider
from .nasdaq import NasdaqProvider
from .stooq import StooqProvider
from .twelvedata import TwelveDataProvider
from .massive import MassiveProvider
from .finnhub import FinnhubProvider

CACHE_TTL = {"1m": 10, "5m": 20, "10m": 40, "15m": 40, "30m": 40, "1h": 90, "4h": 180, "1D": 900, "1W": 1800, "1M": 3600}
QUOTE_TTL = 15            # seconds a keyless quote is reused (polling feed + overview)
BREAKER_THRESHOLD = 3
BREAKER_COOLDOWN = 120    # seconds a provider is skipped after repeated failures
DAILY_OR_COARSER = {"1D", "1W", "1M"}
SUPPORTED_INTERVALS = set(INTERVAL_SECONDS)
CHART_DEADLINE = 25       # seconds before the whole failover chain gives up


class ProviderManager:
    def __init__(self, app):
        self.app = app
        self.yahoo = YahooProvider(app)
        self.nasdaq = NasdaqProvider(app)
        self.stooq = StooqProvider(app)
        self.twelvedata = TwelveDataProvider(app)
        self.massive = MassiveProvider(app)
        self.finnhub = FinnhubProvider(app)
        self.cache = {}
        self.quote_cache = {}
        self.in_flight = {}
        self.quote_in_flight = {}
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
        if interval in DAILY_OR_COARSER:
            chain.append(("nasdaq", self.nasdaq))
            if getattr(self.stooq, "available", True):
                chain.append(("stooq", self.stooq))
        return chain

    def _quote_chain(self):
        chain = []
        if self.finnhub.available:
            chain.append(("finnhub", self.finnhub, True))
        if self.twelvedata.available:
            chain.append(("twelvedata", self.twelvedata, True))
        chain.append(("yahoo", self.yahoo, False))
        chain.append(("nasdaq", self.nasdaq, False))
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

    def _record_error(self, name, error):
        """Count only genuine provider failures against the breaker."""
        if isinstance(error, ProviderError) and error.kind in NON_HEALTH_KINDS:
            return
        self._record_failure(name)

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
        if interval in DAILY_OR_COARSER:
            # A daily bar is stamped at the session open; allow a long weekend.
            return age > {"1D": 5, "1W": 12, "1M": 40}[interval] * 86400
        threshold = max(3 * INTERVAL_SECONDS.get(interval, 60), 900)
        return age > threshold

    # ----------------------------------------------------------------- public
    async def chart(self, symbol, interval):
        symbol = normalize_symbol(symbol)
        if not symbol:
            raise ProviderError("A ticker symbol is required.", provider="aggregate", kind="not_found", status=400, retryable=False)
        if interval not in SUPPORTED_INTERVALS:
            raise ProviderError(
                f"Interval {interval} is not supported. Use one of: {', '.join(INTERVAL_SECONDS)}.",
                provider="aggregate", kind="unsupported", status=422, retryable=False,
            )
        key = f"{symbol}:{interval}"
        ttl = self._ttl(interval)
        cached = self.cache.get(key)
        now = time.monotonic()
        if cached and now - cached["stored"] <= ttl:
            envelope = self._response(cached, from_cache=True)
            envelope["meta"]["stale"] = self._detect_stale(cached["payload"], interval)
            self._label(envelope, interval)
            return envelope
        if key in self.in_flight:
            return await asyncio.shield(self.in_flight[key])
        task = asyncio.create_task(self._fetch(symbol, interval))
        self.in_flight[key] = task
        try:
            return await asyncio.shield(task)
        finally:
            if task.done():
                self.in_flight.pop(key, None)
            else:
                task.add_done_callback(lambda _task: self.in_flight.pop(key, None))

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
            # Every keyless source is delayed; keyed sources report it per payload.
            delayed=bool(payload.get("delayed", True)) or from_cache,
            attempts=cached.get("attempts", 1),
            age_seconds=round(time.monotonic() - cached["stored"]),
            capabilities=payload.get("capabilities", {}),
        ).serialize()
        meta = envelope["meta"]
        meta["symbol"] = payload.get("symbol")
        meta["interval"] = payload.get("interval")
        meta["sourceInterval"] = payload.get("sourceInterval") or payload.get("interval")
        meta["aggregated"] = meta["sourceInterval"] != meta["interval"]
        meta["bars"] = len(payload.get("candles") or [])
        if cached.get("failures"):
            meta["failures"] = cached["failures"]
        return envelope

    @staticmethod
    def _label(envelope, interval):
        meta = envelope["meta"]
        if meta.get("stale"):
            meta["freshness"] = "stale"
        elif meta.get("cached"):
            meta["freshness"] = "cached"
        elif meta.get("provider") in {"nasdaq", "stooq"} or (interval in DAILY_OR_COARSER and meta.get("delayed")):
            meta["freshness"] = "end-of-day" if meta.get("provider") in {"nasdaq", "stooq"} else "delayed"
        elif meta.get("delayed"):
            meta["freshness"] = "delayed"
        else:
            meta["freshness"] = "live"
        return envelope

    @staticmethod
    def _normalize_payload(payload, symbol, interval):
        payload["symbol"] = symbol
        payload["interval"] = interval
        # Discard malformed revisions before selecting the last valid update.
        unique = {bar["time"]: bar for bar in payload.get("candles") or [] if validate_candle(bar)}
        candles = [unique[t] for t in sorted(unique)]
        if interval in {"10m", "4h"}:
            # Sources serve 5m/1h for these; aggregation is idempotent when a
            # provider already returned the native interval.
            candles = aggregate_candles(candles, interval)
        elif interval in DAILY_OR_COARSER:
            candles = align_daily_candles(candles)
            if interval != "1D":
                candles = aggregate_calendar(candles, interval)
        payload["candles"] = candles
        payload.setdefault("capabilities", {})
        if isinstance(payload.get("summary"), dict):
            payload["summary"]["symbol"] = symbol
        return payload

    async def _fetch(self, symbol, interval):
        failures = []
        attempts = 0
        deadline = time.monotonic() + CHART_DEADLINE
        if not self.offline:
            for name, provider in self._candle_chain(interval):
                if name != "yahoo" and (symbol.startswith("^") or "=" in symbol or symbol == "DX-Y.NYB"):
                    continue
                if self._breaker_open(name):
                    failures.append({"provider": name, "message": "circuit breaker open (recent failures)", "kind": "breaker"})
                    continue
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    failures.append({"provider": name, "message": "skipped: request deadline reached", "kind": "timeout"})
                    continue
                try:
                    attempts += 1
                    payload = await asyncio.wait_for(provider.chart(symbol, interval), timeout=remaining)
                    payload = self._normalize_payload(payload, symbol, interval)
                    if not payload["candles"]:
                        raise ProviderError(f"{name} returned no candles", provider=name, kind="not_found", status=404, retryable=False)
                    self._record_success(name)
                    cached = {
                        "stored": time.monotonic(),
                        "payload": payload,
                        "provider": name,
                        "fetched_at": utc_now(),
                        "attempts": attempts,
                        "failures": failures,
                    }
                    self.cache[f"{symbol}:{interval}"] = cached
                    envelope = self._response(cached)
                    envelope["meta"]["stale"] = self._detect_stale(payload, interval)
                    return self._label(envelope, interval)
                except ProviderError as error:
                    self._record_error(name, error)
                    failures.append({"provider": name, "message": str(error)[:240], "kind": error.kind})
                except asyncio.TimeoutError:
                    self._record_failure(name)
                    failures.append({"provider": name, "message": f"{name} timed out", "kind": "timeout"})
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
            return self._label(envelope, interval)

        kinds = {item.get("kind") for item in failures}
        detail = "; ".join(f"{item['provider']} ({item['message']})" for item in failures[-4:])
        if failures and kinds <= {"not_found"}:
            raise ProviderError(f"No market data exists for {symbol}. Check the ticker. [{detail}]",
                                provider="aggregate", kind="not_found", status=404, retryable=False)
        if failures and kinds <= {"not_found", "unsupported"} and "not_found" not in kinds:
            raise ProviderError(f"No configured provider supports {interval} candles for {symbol}. [{detail}]",
                                provider="aggregate", kind="unsupported", status=422, retryable=False)
        raise ProviderError(
            "Market data is unavailable from all configured providers: " + (detail or "offline mode"),
            provider="aggregate",
            kind="unavailable",
            status=502,
        )

    # ---------------------------------------------------------------- summary
    async def summary(self, symbol):
        """Quote chain first (keyed real-time, then keyless delayed), else chart-derived."""
        symbol = normalize_symbol(symbol)
        cached = self.quote_cache.get(symbol)
        if cached and time.monotonic() - cached["stored"] <= QUOTE_TTL:
            return dict(cached["summary"]), {**cached["source"], "cached": True}
        if symbol in self.quote_in_flight:
            return await asyncio.shield(self.quote_in_flight[symbol])
        task = asyncio.create_task(self._fetch_summary(symbol))
        self.quote_in_flight[symbol] = task
        try:
            return await asyncio.shield(task)
        finally:
            task.add_done_callback(lambda _task: self.quote_in_flight.pop(symbol, None))

    async def _fetch_summary(self, symbol):
        failures = []
        if not self.offline:
            for name, provider, realtime in self._quote_chain():
                if name != "yahoo" and (symbol.startswith("^") or "=" in symbol or symbol == "DX-Y.NYB"):
                    continue
                quote_method = getattr(provider, "quote", None)
                if quote_method is None or self._breaker_open(name):
                    continue
                try:
                    quote = await asyncio.wait_for(quote_method(symbol), timeout=15)
                    if not isinstance(quote, dict) or quote.get("current_price") in (None, 0):
                        raise ProviderError(f"{name} returned no price", provider=name, kind="not_found", status=404, retryable=False)
                    self._record_success(name)
                    quote["symbol"] = symbol
                    quote["delayed"] = not realtime
                    source = {"provider": name, "realtime": realtime, "delayed": not realtime,
                              "freshness": "live" if realtime else "delayed", "fetchedAt": utc_now()}
                    self.quote_cache[symbol] = {"stored": time.monotonic(), "summary": quote, "source": source}
                    return dict(quote), source
                except ProviderError as error:
                    self._record_error(name, error)
                    failures.append({"provider": name, "kind": error.kind, "message": str(error)[:200]})
                except Exception as error:
                    self._record_failure(name)
                    failures.append({"provider": name, "kind": "unexpected", "message": f"{type(error).__name__}"})
        envelope = await self.chart(symbol, "1D")
        summary = envelope["data"].get("summary")
        candles = envelope["data"]["candles"]
        if not summary:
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
        meta = envelope["meta"]
        return dict(summary), {"provider": meta["provider"], "realtime": False, "delayed": True,
                               "stale": meta.get("stale", False), "freshness": meta.get("freshness", "delayed"),
                               "derivedFrom": "1D candles", "failures": failures}

    # ----------------------------------------------------------------- status
    def status(self):
        from . import massive, finnhub, twelvedata, yahoo, nasdaq, stooq
        breakers = {
            name: {"failures": state["failures"], "open": self._breaker_open(name)}
            for name, state in self.breakers.items()
        }
        report = {
            "session": us_session_key(),
            "keylessReady": True,
            "providers": {
                "twelvedata": {"configured": self.twelvedata.available, "capabilities": twelvedata.CAPABILITIES},
                "massive": {"configured": self.massive.available, "capabilities": massive.CAPABILITIES},
                "finnhub": {"configured": self.finnhub.available, "candlesBlocked": self.finnhub.candles_blocked, "capabilities": finnhub.CAPABILITIES},
                "yahoo": {"configured": True, "keyless": True, "capabilities": yahoo.CAPABILITIES},
                "nasdaq": {"configured": True, "keyless": True, "capabilities": nasdaq.CAPABILITIES},
                "stooq": {"configured": self.stooq.available, "capabilities": stooq.CAPABILITIES,
                          "note": "Requires STOOQ_API_KEY since Stooq gated CSV downloads behind a CAPTCHA-issued key."},
            },
            "breakers": breakers,
            "offlineHook": self.offline,
        }

        for name, provider in report["providers"].items():
            provider["status"] = ("unconfigured" if not provider["configured"] else
                                  "unavailable" if breakers.get(name, {}).get("open") else "configured")
        return report
