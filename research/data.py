"""Real historical data for research experiments.

This module is the only place where the research engine touches the network.
It never generates prices: when every provider fails, the experiment fails
with an explicit error instead of falling back to synthetic candles.

Data sources (daily bars, in order of preference)
-------------------------------------------------
1. **Yahoo Finance chart API** - full daily history with ``adjclose`` and
   corporate-action events (dividends, splits). The candles are adjusted with
   the provider's adjusted-close ratio so that the price series contains no
   dividend/split gaps.
2. **Massive (Polygon)** - used when a key is configured and Yahoo failed;
   limited to about two years of daily history on the free tier.
3. **Stooq** - keyless daily CSV fallback.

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

from providers.base import HttpProvider, ProviderError, validate_candle

#: Cache lifetime for historical series (seconds).
HISTORY_CACHE_TTL = 900
#: Default maximum number of bars returned to a caller.
DEFAULT_MAX_BARS = 20000


class HistoricalDataError(RuntimeError):
    """Raised when no provider can supply the requested historical data."""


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


class _YahooHistoryProvider(HttpProvider):
    """Yahoo Finance daily history with adjusted close and corporate actions."""

    name = "yahoo-history"
    source_name = "yahoo"
    timeout_seconds = 30

    async def daily(self, symbol, start=None, end=None):
        period1 = int(start.timestamp()) if start else 0
        period2 = int(end.timestamp()) if end else int(time.time())
        url = (
            f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}"
            f"?period1={period1}&period2={period2}&interval=1d"
            "&events=div%2Csplit&includeAdjustedClose=true"
        )
        payload = await self.request(url, max_attempts=3)
        chart = payload.get("chart") or {}
        if chart.get("error"):
            raise ProviderError(
                f"Yahoo Finance rejected {symbol}: {chart['error'].get('description', 'unknown error')}",
                provider=self.name,
                kind="invalid",
                status=404,
                retryable=False,
            )
        results = chart.get("result") or []
        if not results:
            raise ProviderError(
                f"Yahoo Finance returned no history for {symbol}",
                provider=self.name,
                kind="invalid",
                status=404,
                retryable=False,
            )
        result = results[0]
        timestamps = result.get("timestamp") or []
        quote = (result.get("indicators", {}).get("quote") or [{}])[0]
        adjusted = ((result.get("indicators", {}).get("adjclose") or [{}])[0]).get("adjclose") or []
        opens = quote.get("open") or []
        highs = quote.get("high") or []
        lows = quote.get("low") or []
        closes = quote.get("close") or []
        volumes = quote.get("volume") or []

        def pick(series, index):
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

        candles = []
        for index, timestamp in enumerate(timestamps):
            open_ = pick(opens, index)
            high = pick(highs, index)
            low = pick(lows, index)
            close = pick(closes, index)
            if None in (open_, high, low, close):
                continue
            adj_close = pick(adjusted, index)
            if adj_close is not None and close > 0 and adj_close > 0:
                # Yahoo's raw close is split adjusted; adjclose additionally
                # carries the dividend adjustment. Scaling the whole bar by
                # the same factor removes dividend gaps from the series.
                factor = adj_close / close
                open_ *= factor
                high *= factor
                low *= factor
                close = adj_close
            candle = {
                "time": int(timestamp),
                "open": open_,
                "high": high,
                "low": low,
                "close": close,
                "volume": pick(volumes, index) or 0.0,
            }
            if validate_candle(candle):
                candles.append(candle)
        if not candles:
            raise ProviderError(
                f"Yahoo Finance returned no valid candles for {symbol}",
                provider=self.name,
                kind="invalid",
                status=502,
                retryable=False,
            )
        events = result.get("events") or {}
        return {
            "candles": candles,
            "url": url,
            "events": {
                "dividends": len(events.get("dividends") or {}),
                "splits": len(events.get("splits") or {}),
            },
            "adjustment": "adjusted close (dividend and split adjusted OHLC)",
        }


class _MassiveHistoryProvider(HttpProvider):
    """Massive (Polygon) daily aggregates - secondary source."""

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
                kind="unavailable",
                status=503,
                retryable=False,
            )
        api_base = os.getenv("MASSIVE_API_BASE", "https://api.massive.com")
        end_timestamp = end or datetime.now(tz=timezone.utc)
        start_timestamp = start or (end_timestamp.timestamp() - 730 * 86400)
        url = (
            f"{api_base}/v2/aggs/ticker/{symbol}/range/1/day/"
            f"{int(start_timestamp.timestamp() * 1000)}/{int(end_timestamp.timestamp() * 1000)}"
            f"?adjusted=true&sort=asc&limit=50000&apiKey={api_key}"
        )
        payload = await self.request(url, max_attempts=2)
        if payload.get("status") not in {"OK", "DELAYED"} or not payload.get("results"):
            raise ProviderError(
                "massive returned no aggregate results",
                provider=self.name,
                kind="invalid",
                status=502,
                retryable=False,
            )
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
        if not candles:
            raise ProviderError(
                "massive returned no valid candles",
                provider=self.name,
                kind="invalid",
                status=502,
                retryable=False,
            )
        candles.sort(key=lambda item: item["time"])
        return {
            "candles": candles,
            "url": url.split("apiKey=")[0] + "apiKey=***",
            "events": {"dividends": 0, "splits": 0},
            "adjustment": "provider adjusted aggregates",
        }


class _StooqHistoryProvider(HttpProvider):
    """Stooq daily CSV - keyless fallback."""

    name = "stooq-history"
    source_name = "stooq"
    timeout_seconds = 30

    async def daily(self, symbol, start=None, end=None):
        import csv
        import io

        url = f"https://stooq.com/q/d/l/?s={symbol.lower()}.us&i=d"
        text = await self.request(url, headers={"Accept": "text/csv"}, max_attempts=2)
        if not isinstance(text, str):
            raise ProviderError(
                "Stooq response was not CSV data",
                provider=self.name,
                kind="invalid",
                status=502,
                retryable=False,
            )
        if "<" in text[:200]:
            raise ProviderError(
                "Stooq returned a challenge page instead of CSV data",
                provider=self.name,
                kind="blocked",
                status=502,
                retryable=False,
            )
        candles = []
        for row in csv.DictReader(io.StringIO(text)):
            try:
                candle = {
                    "time": int(datetime.fromisoformat(row["Date"]).replace(tzinfo=timezone.utc).timestamp()),
                    "open": float(row["Open"]),
                    "high": float(row["High"]),
                    "low": float(row["Low"]),
                    "close": float(row["Close"]),
                    "volume": float(row.get("Volume") or 0),
                }
            except (KeyError, TypeError, ValueError):
                continue
            if validate_candle(candle):
                candles.append(candle)
        if not candles:
            raise ProviderError(
                "Stooq returned no valid historical candles",
                provider=self.name,
                kind="invalid",
                status=502,
                retryable=False,
            )
        return {
            "candles": candles,
            "url": url,
            "events": {"dividends": 0, "splits": 0},
            "adjustment": "provider adjusted OHLC",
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
        symbol = (symbol or "").strip().upper()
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
                failures.append({"provider": source.name, "message": str(error)[:200], "kind": error.kind})
                continue
            except Exception as error:  # defensive: never leak a traceback as data
                failures.append({"provider": source.name, "message": f"{type(error).__name__}: {error}"[:200], "kind": "unexpected"})
                continue
            series = self._build_series(symbol, {**payload, "provider": source.source_name}, failures)
            self._cache()[cache_key] = {"stored": now, "series": series}
            return self._apply_window(series, start, end, as_of, max_bars)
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
        provenance = {
            "provider": payload.get("provider", "unknown"),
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
