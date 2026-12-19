"""Real historical data for research experiments.

This module is the only place where the research engine touches the network.
It never generates prices: when every provider fails, the experiment fails
with an explicit error instead of falling back to synthetic candles.

Data sources (daily bars, in order of preference)
-------------------------------------------------
1. **Yahoo Finance chart API** (keyless) - full daily history with
   ``adjclose`` and corporate-action events (dividends, splits). The candles
   are adjusted with the provider's adjusted-close ratio so that the price
   series contains no dividend/split gaps.
2. **Massive (Polygon)** - only when ``MASSIVE_API_KEY`` is set; about two
   years of daily history on the free tier.
3. **Nasdaq.com historical quotes** (keyless) - about five years, NOT
   dividend adjusted (flagged in provenance and warnings).
4. **Stooq** - only when ``STOOQ_API_KEY`` is set (Stooq gates CSV downloads
   behind a CAPTCHA-issued key since 2026).

Every provider's bars are stamped 09:30 America/New_York on the trading date
(``providers.base.align_daily_candles``) so multi-symbol experiments align by
timestamp whichever provider served each symbol.

Provenance
----------
Every fetched series carries a provenance record: provider, request URL,
fetch timestamp, first/last timestamp, bar count, corporate-action counts,
the adjustment method, the SHA-256 content hash of the candle series and the
applied window filters. The content hash is what makes an experiment
reproducible: the same hash means the same numbers went in.
"""

from __future__ import annotations

import hashlib
import json
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone

from ..providers.base import (
    HttpProvider, ProviderError, align_daily_candles, normalize_symbol, symbol_not_found,
    validate_candle, yahoo_symbol,
)
from ..providers.nasdaq import NasdaqProvider
from ..providers.stooq import StooqProvider

#: Cache lifetime for historical series (seconds).
HISTORY_CACHE_TTL = 900
#: Default maximum number of bars returned to a caller.
DEFAULT_MAX_BARS = 20000


class HistoricalDataError(RuntimeError):
    """Raised when no provider can supply the requested historical data.

    ``not_found`` is true when every provider said the symbol does not exist
    (HTTP 404 at the API) as opposed to providers being down (HTTP 502).
    """

    def __init__(self, message, *, not_found=False):
        super().__init__(message)
        self.not_found = not_found


@dataclass
class HistoricalSeries:
    """A real candle series plus its provenance."""

    symbol: str
    interval: str
    candles: list = field(default_factory=list)
    provenance: dict = field(default_factory=dict)
    warnings: list = field(default_factory=list)

    @property
    def first_time(self):
        return self.candles[0]["time"] if self.candles else None

    @property
    def last_time(self):
        return self.candles[-1]["time"] if self.candles else None

    def to_payload(self, include_candles=True):
        payload = {
            "symbol": self.symbol,
            "interval": self.interval,
            "provenance": self.provenance,
            "warnings": self.warnings,
            "bars": len(self.candles),
            "firstTime": self.first_time,
            "lastTime": self.last_time,
        }
        if include_candles:
            payload["candles"] = self.candles
        return payload


def content_hash(candles):
    """SHA-256 of the canonical candle series (reproducibility anchor)."""
    canonical = json.dumps(
        [
            [
                candle["time"],
                round(float(candle["open"]), 10),
                round(float(candle["high"]), 10),
                round(float(candle["low"]), 10),
                round(float(candle["close"]), 10),
                round(float(candle.get("volume") or 0), 6),
            ]
            for candle in candles
        ],
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _iso(timestamp):
    if timestamp is None:
        return None
    return datetime.fromtimestamp(timestamp, tz=timezone.utc).isoformat()


def _as_datetime(value):
    """Coerce an ISO string / epoch number into an aware UTC datetime."""
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, (int, float)):
        return datetime.fromtimestamp(float(value), tz=timezone.utc)
    text = str(value).strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    parsed = datetime.fromisoformat(text)
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _finite(series, index):
    if index >= len(series):
        return None
    value = series[index]
    if value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if number != number or number in (float("inf"), float("-inf")):
        return None
    return number


def dividend_back_adjust(candles, dividends):
    """Deterministic dividend back-adjustment of split-adjusted OHLC.

    For every ex-dividend bar ``i`` with cash amount ``D`` the bars *before*
    ``i`` are multiplied by ``1 - D / close[i-1]`` (the CRSP-style total-return
    factor). Factors compound backwards, so the last bar of the window keeps
    its raw prices.

    Why not Yahoo's ``adjclose``: it is a float32 that differs in the 7th
    significant digit between requests, and it is anchored to *today*, so
    every new dividend shifts all past prices. Both break experiment
    reproducibility. Raw closes and dividend amounts are stable, so this
    adjustment gives byte-identical series for the same window. It matches
    Yahoo's adjclose up to a constant scale (verified to ~1e-6).
    """
    amounts = {}
    for item in (dividends or {}).values():
        try:
            amounts[int(item["date"])] = float(item["amount"])
        except (KeyError, TypeError, ValueError):
            continue
    if not amounts or not candles:
        return [dict(candle) for candle in candles]
    adjusted = [dict(candle) for candle in candles]
    factor = 1.0
    for index in range(len(adjusted) - 1, -1, -1):
        candle = adjusted[index]
        if factor != 1.0:
            for key in ("open", "high", "low", "close"):
                candle[key] = candles[index][key] * factor
        amount = amounts.get(candles[index]["time"])
        if amount and index > 0 and candles[index - 1]["close"] > amount:
            factor *= 1 - amount / candles[index - 1]["close"]
    return adjusted


class _YahooHistoryProvider(HttpProvider):
    """Yahoo Finance daily history with adjusted close and corporate actions."""

    name = "yahoo-history"
    source_name = "yahoo"
    timeout_seconds = 30
    hosts = ("https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com")

    async def daily(self, symbol, start=None, end=None):
        period1 = int(start.timestamp()) if start else 0
        period2 = int(end.timestamp()) if end else int(time.time())
        query = (
            f"period1={period1}&period2={period2}&interval=1d"
            "&events=div%2Csplit&includeAdjustedClose=true"
        )
        payload = None
        url = None
        last_error = None
        for host in self.hosts:
            url = f"{host}/v8/finance/chart/{yahoo_symbol(symbol)}?{query}"
            try:
                payload = await self.request(url, max_attempts=2)
                break
            except ProviderError as error:
                if error.kind == "not_found":
                    raise symbol_not_found(self.name, symbol)
                last_error = error
        if payload is None:
            raise last_error or ProviderError("yahoo history request failed", provider=self.name)
        chart = payload.get("chart") or {}
        if chart.get("error"):
            raise symbol_not_found(self.name, symbol, chart["error"].get("description", "unknown error"))
        results = chart.get("result") or []
        if not results:
            raise symbol_not_found(self.name, symbol)
        result = results[0]
        returned = ((result.get("meta") or {}).get("symbol") or "").upper()
        if returned and returned != yahoo_symbol(symbol).upper():
            raise ProviderError(f"Yahoo Finance returned {returned} for {symbol}", provider=self.name, kind="invalid", retryable=False)
        timestamps = result.get("timestamp") or []
        quote = (result.get("indicators", {}).get("quote") or [{}])[0]
        opens = quote.get("open") or []
        highs = quote.get("high") or []
        lows = quote.get("low") or []
        closes = quote.get("close") or []
        volumes = quote.get("volume") or []
        events = result.get("events") or {}

        raw = []
        for index, timestamp in enumerate(timestamps):
            open_ = _finite(opens, index)
            high = _finite(highs, index)
            low = _finite(lows, index)
            close = _finite(closes, index)
            if None in (open_, high, low, close):
                continue
            raw.append({"time": int(timestamp), "open": open_, "high": high, "low": low, "close": close,
                        "volume": _finite(volumes, index) or 0.0})
        candles = [candle for candle in dividend_back_adjust(raw, events.get("dividends")) if validate_candle(candle)]
        candles = align_daily_candles(candles)
        if not candles:
            raise symbol_not_found(self.name, symbol, "no valid candles in the window")
        events = result.get("events") or {}
        return {
            "candles": candles,
            "url": url,
            "events": {
                "dividends": len(events.get("dividends") or {}),
                "splits": len(events.get("splits") or {}),
            },
            "adjustment": (
                "split adjusted by Yahoo; dividend back-adjusted from raw closes and Yahoo dividend "
                "events, anchored to the last bar of the requested window"
            ),
            "adjusted": True,
        }


class _NasdaqHistoryProvider(HttpProvider):
    """Nasdaq.com daily history - keyless fallback (about five years deep).

    Prices are NOT dividend adjusted, so total-return comparisons against a
    Yahoo-sourced (adjusted) series are not like-for-like. The provenance
    records this and the service emits a warning.
    """

    name = "nasdaq-history"
    source_name = "nasdaq"
    timeout_seconds = 30

    async def daily(self, symbol, start=None, end=None):
        provider = NasdaqProvider(self.app)
        candles = await provider.daily(symbol, start=start, end=end)
        return {
            "candles": candles,
            "url": f"https://api.nasdaq.com/api/quote/{symbol}/historical",
            "events": {"dividends": None, "splits": None},
            "adjustment": "unadjusted for dividends (Nasdaq historical quotes)",
            "adjusted": False,
        }


class _MassiveHistoryProvider(HttpProvider):
    """Massive (Polygon) daily aggregates - used only when MASSIVE_API_KEY is set."""

    name = "massive-history"
    source_name = "massive"
    timeout_seconds = 30

    async def daily(self, symbol, start=None, end=None):
        import os

        api_key = os.getenv("MASSIVE_API_KEY", "")
        if not api_key:
            raise ProviderError(
                "massive is not configured (missing MASSIVE_API_KEY)",
                provider=self.name,
                kind="unsupported",
                status=503,
                retryable=False,
            )
        api_base = os.getenv("MASSIVE_API_BASE", "https://api.massive.com")
        end_moment = end or datetime.now(tz=timezone.utc)
        start_moment = start or datetime.fromtimestamp(end_moment.timestamp() - 730 * 86400, tz=timezone.utc)
        url = (
            f"{api_base}/v2/aggs/ticker/{symbol}/range/1/day/"
            f"{int(start_moment.timestamp() * 1000)}/{int(end_moment.timestamp() * 1000)}"
            f"?adjusted=true&sort=asc&limit=50000&apiKey={api_key}"
        )
        payload = await self.request(url, max_attempts=2)
        if payload.get("status") not in {"OK", "DELAYED"} or not payload.get("results"):
            raise symbol_not_found(self.name, symbol, "no aggregate results")
        candles = []
        for row in payload["results"]:
            try:
                candle = {
                    "time": int(row["t"] // 1000),
                    "open": float(row["o"]),
                    "high": float(row["h"]),
                    "low": float(row["l"]),
                    "close": float(row["c"]),
                    "volume": float(row.get("v") or 0),
                }
            except (KeyError, TypeError, ValueError):
                continue
            if validate_candle(candle):
                candles.append(candle)
        candles = align_daily_candles(candles)
        if not candles:
            raise symbol_not_found(self.name, symbol, "no valid candles")
        return {
            "candles": candles,
            "url": url.split("apiKey=")[0] + "apiKey=***",
            "events": {"dividends": None, "splits": None},
            "adjustment": "provider adjusted aggregates (split adjusted)",
            "adjusted": True,
        }


class _StooqHistoryProvider(HttpProvider):
    """Stooq daily CSV - only when STOOQ_API_KEY is set (see backend/providers/stooq.py)."""

    name = "stooq-history"
    source_name = "stooq"
    timeout_seconds = 30

    async def daily(self, symbol, start=None, end=None):
        provider = StooqProvider(self.app)
        if not provider.available:
            raise ProviderError("stooq requires STOOQ_API_KEY", provider=self.name, kind="unsupported", retryable=False)
        payload = await provider.chart(symbol, "1D")
        return {
            "candles": payload["candles"],
            "url": f"https://stooq.com/q/d/l/?s={symbol.lower()}.us&i=d&apikey=***",
            "events": {"dividends": None, "splits": None},
            "adjustment": "provider adjusted OHLC (Stooq)",
            "adjusted": True,
        }


class HistoricalDataService:
    """Fetches real historical series and records their provenance."""

    def __init__(self, app_store: dict):
        self.app_store = app_store if isinstance(app_store, dict) else {}
        # The HTTP session is shared with the rest of the app when one exists;
        # in that case the service must not close it.
        self._owns_session = "http" not in self.app_store
        self._providers = [
            _YahooHistoryProvider(self.app_store),
            _MassiveHistoryProvider(self.app_store),
            _NasdaqHistoryProvider(self.app_store),
            _StooqHistoryProvider(self.app_store),
        ]

    async def close(self):
        """Close the HTTP session when this service created it."""
        session = self.app_store.get("http")
        if self._owns_session and session is not None and not session.closed:
            await session.close()
            self.app_store.pop("http", None)

    def _cache(self):
        return self.app_store.setdefault("research_history_cache", {})

    async def fetch_daily(
        self,
        symbol,
        start=None,
        end=None,
        as_of=None,
        provider=None,
        max_bars=DEFAULT_MAX_BARS,
    ):
        """Fetch a real daily series for ``symbol`` inside the requested window.

        ``as_of`` truncates the series at a point in time, which is how a
        point-in-time experiment is reproduced without leaking future bars.
        """
        symbol = normalize_symbol(symbol)
        if not symbol:
            raise HistoricalDataError("A symbol is required.")
        start = _as_datetime(start)
        end = _as_datetime(end)
        as_of = _as_datetime(as_of)
        cache_key = json.dumps(
            [symbol, _iso(start.timestamp()) if start else None, _iso(end.timestamp()) if end else None, provider],
            sort_keys=True,
        )
        cached = self._cache().get(cache_key)
        now = time.monotonic()
        if cached and now - cached["stored"] <= HISTORY_CACHE_TTL:
            series = cached["series"]
            return self._apply_window(series, start, end, as_of, max_bars)

        failures = []
        providers = self._providers
        if provider:
            providers = [item for item in self._providers if item.name.startswith(provider)]
            if not providers:
                raise HistoricalDataError(f"Unknown provider '{provider}'.")
        for source in providers:
            try:
                payload = await source.daily(symbol, start=start, end=end)
            except ProviderError as error:
                if error.kind == "unsupported":
                    continue  # not configured / not applicable: not a failure
                failures.append({"provider": source.name, "message": str(error)[:200], "kind": error.kind})
                continue
            except Exception as error:  # defensive: never leak a traceback as data
                failures.append({"provider": source.name, "message": f"{type(error).__name__}: {error}"[:200], "kind": "unexpected"})
                continue
            series = self._build_series(symbol, {**payload, "provider": source.source_name}, failures)
            self._cache()[cache_key] = {"stored": now, "series": series}
            return self._apply_window(series, start, end, as_of, max_bars)
        if failures and all(item.get("kind") == "not_found" for item in failures):
            raise HistoricalDataError(
                f"No historical data exists for {symbol}. Check the ticker. "
                + "; ".join(f"{item['provider']} ({item['message']})" for item in failures[-3:]),
                not_found=True,
            )
        raise HistoricalDataError(
            "Historical data is unavailable from every configured provider: "
            + "; ".join(f"{item['provider']} ({item['message']})" for item in failures[-3:])
        )

    def _build_series(self, symbol, payload, failures):
        candles = payload["candles"]
        warnings = []
        gaps = _gap_report(candles)
        if gaps["maxGapDays"] > 7:
            warnings.append(
                f"The series contains a gap of {gaps['maxGapDays']} days; the affected period is "
                "not represented by bars."
            )
        if payload.get("adjusted") is False:
            warnings.append(
                f"{payload.get('provider')} prices are not dividend adjusted; returns exclude dividends and "
                "are not like-for-like with adjusted series from other providers."
            )
        if failures:
            warnings.append(
                "Primary provider(s) failed; data came from fallback provider "
                f"{payload.get('provider')}: " + "; ".join(item["provider"] for item in failures)
            )
        provenance = {
            "provider": payload.get("provider", "unknown"),
            "adjusted": payload.get("adjusted"),
            "url": payload.get("url"),
            "fetchedAt": datetime.now(tz=timezone.utc).isoformat(),
            "interval": "1D",
            "bars": len(candles),
            "firstTime": candles[0]["time"] if candles else None,
            "lastTime": candles[-1]["time"] if candles else None,
            "firstDate": _iso(candles[0]["time"]) if candles else None,
            "lastDate": _iso(candles[-1]["time"]) if candles else None,
            "adjustment": payload.get("adjustment"),
            "corporateActions": payload.get("events", {}),
            "contentHash": content_hash(candles),
            "gaps": gaps,
            "providerFailures": failures,
            "source": "live provider",
            "dataMode": "historical",
        }
        return HistoricalSeries(
            symbol=symbol,
            interval="1D",
            candles=candles,
            provenance=provenance,
            warnings=warnings,
        )

    def _apply_window(self, series, start, end, as_of, max_bars):
        candles = series.candles
        if start is not None:
            candles = [candle for candle in candles if candle["time"] >= int(start.timestamp())]
        if end is not None:
            candles = [candle for candle in candles if candle["time"] <= int(end.timestamp())]
        if as_of is not None:
            candles = [candle for candle in candles if candle["time"] <= int(as_of.timestamp())]
        if len(candles) > max_bars:
            candles = candles[-max_bars:]
        provenance = dict(series.provenance)
        provenance["window"] = {
            "start": _iso(int(start.timestamp())) if start else None,
            "end": _iso(int(end.timestamp())) if end else None,
            "asOf": _iso(int(as_of.timestamp())) if as_of else None,
            "maxBars": max_bars,
        }
        provenance["bars"] = len(candles)
        provenance["firstTime"] = candles[0]["time"] if candles else None
        provenance["lastTime"] = candles[-1]["time"] if candles else None
        provenance["firstDate"] = _iso(candles[0]["time"]) if candles else None
        provenance["lastDate"] = _iso(candles[-1]["time"]) if candles else None
        provenance["contentHash"] = content_hash(candles)
        return HistoricalSeries(
            symbol=series.symbol,
            interval=series.interval,
            candles=candles,
            provenance=provenance,
            warnings=list(series.warnings),
        )


def _gap_report(candles):
    """Summarise missing sessions in a daily series."""
    if len(candles) < 2:
        return {"maxGapDays": 0, "gapsOver7Days": 0, "medianSpacingDays": None}
    spacings = [candles[index]["time"] - candles[index - 1]["time"] for index in range(1, len(candles))]
    median = sorted(spacings)[len(spacings) // 2]
    gaps = [spacing / 86400 for spacing in spacings if spacing > 7 * 86400]
    return {
        "maxGapDays": max((gap for gap in gaps), default=0),
        "gapsOver7Days": len(gaps),
        "medianSpacingDays": median / 86400,
    }
