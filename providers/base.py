import asyncio
import logging
import os
import random
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from aiohttp import ClientError, ClientResponseError, ClientSession, ClientTimeout


USER_AGENT = os.getenv("STOCKSAI_USER_AGENT", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
logger = logging.getLogger("stocksai.providers")

# Canonical interval sizes in seconds. All providers normalize to these keys.
INTERVAL_SECONDS = {
    "1m": 60,
    "5m": 300,
    "10m": 600,
    "15m": 900,
    "30m": 1800,
    "1h": 3600,
    "4h": 14400,
    "1D": 86400,
    "1W": 604800,
    "1M": 2592000,
}


class ProviderError(RuntimeError):
    def __init__(self, message, *, provider="unknown", kind="upstream", status=502, retryable=True):
        super().__init__(message)
        self.provider = provider
        self.kind = kind
        self.status = status
        self.retryable = retryable


@dataclass
class DataEnvelope:
    data: Any
    provider: str
    status: str
    fetched_at: str
    source_time: str | None = None
    cached: bool = False
    stale: bool = False
    delayed: bool = False
    attempts: int = 1
    age_seconds: int | None = None
    capabilities: dict = field(default_factory=dict)

    def serialize(self):
        return {
            "data": self.data,
            "meta": {
                "provider": self.provider,
                "status": self.status,
                "fetchedAt": self.fetched_at,
                "sourceTime": self.source_time,
                "cached": self.cached,
                "stale": self.stale,
                "delayed": self.delayed,
                "attempts": self.attempts,
                "ageSeconds": self.age_seconds,
                "capabilities": self.capabilities,
            },
        }


class HttpProvider:
    name = "provider"
    timeout_seconds = 15

    def __init__(self, app):
        self.app = app

    async def session(self):
        if "http" not in self.app or self.app["http"].closed:
            self.app["http"] = ClientSession(timeout=ClientTimeout(total=self.timeout_seconds))
        return self.app["http"]

    async def request(self, url, *, headers=None, max_attempts=3):
        http = await self.session()
        error = None
        for attempt in range(max_attempts):
            try:
                async with http.get(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json", **(headers or {})}) as response:
                    body = await response.text()
                    if response.status == 429:
                        raise ProviderError(f"{self.name} rate limit reached", provider=self.name, kind="rate_limit", status=429)
                    if response.status in {401, 403, 451}:
                        raise ProviderError(f"{self.name} rejected the request ({response.status})", provider=self.name, kind="unauthorized", status=403, retryable=False)
                    if response.status >= 500:
                        raise ProviderError(f"{self.name} returned {response.status}", provider=self.name, kind="upstream", status=502)
                    if response.status != 200:
                        raise ProviderError(f"{self.name} returned {response.status}", provider=self.name, kind="invalid", status=502, retryable=False)
                    try:
                        import json
                        if "text/csv" in (headers or {}).get("Accept", ""):
                            return body
                        return json.loads(body)
                    except ValueError:
                        raise ProviderError(f"{self.name} returned an invalid response", provider=self.name, kind="invalid", retryable=False)
            except (ClientError, ClientResponseError, asyncio.TimeoutError) as exc:
                error = ProviderError(f"{self.name} is unreachable", provider=self.name, kind="network", status=503)
                error.__cause__ = exc
            except ProviderError as exc:
                error = exc
            if not error.retryable or attempt + 1 >= max_attempts:
                break
            await asyncio.sleep(min(4.0, 0.5 * 2 ** attempt + random.random() * 0.25))
        raise error or ProviderError(f"{self.name} request failed", provider=self.name)


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def numeric(value, name):
    try:
        result = float(value)
    except (TypeError, ValueError):
        raise ValueError(f"Invalid {name}")
    if result != result or result in {float("inf"), float("-inf")}:
        raise ValueError(f"Invalid {name}")
    return result


def validate_candle(candle):
    required = ("time", "open", "high", "low", "close", "volume")
    if not all(isinstance(candle.get(key), (int, float)) for key in required):
        return False
    if not (candle["time"] > 0 and candle["open"] > 0 and candle["high"] > 0 and candle["low"] > 0 and candle["close"] > 0):
        return False
    if candle["volume"] < 0:
        return False
    return candle["high"] >= max(candle["open"], candle["close"], candle["low"]) and candle["low"] <= min(candle["open"], candle["close"], candle["high"])


def aggregate_candles(candles, interval):
    """Bucket finer candles into the requested interval. Used where a provider
    lacks a native 10m resolution (Twelve Data, Finnhub): fetch 5m and aggregate."""
    size = INTERVAL_SECONDS.get(interval)
    if not size:
        return candles
    groups = {}
    for candle in candles:
        if not validate_candle(candle):
            continue
        bucket = (int(candle["time"]) // size) * size
        current = groups.get(bucket)
        if current is None:
            groups[bucket] = {
                "time": bucket,
                "open": candle["open"],
                "high": candle["high"],
                "low": candle["low"],
                "close": candle["close"],
                "volume": candle["volume"] or 0,
            }
        else:
            current["high"] = max(current["high"], candle["high"])
            current["low"] = min(current["low"], candle["low"])
            current["close"] = candle["close"]
            current["volume"] += candle["volume"] or 0
    return [groups[key] for key in sorted(groups)]


def us_session_key(now=None):
    """US equity session: PRE, REGULAR, POST, or CLOSED (America/New_York)."""
    try:
        from zoneinfo import ZoneInfo
        now = now or datetime.now(ZoneInfo("America/New_York"))
    except Exception:
        now = now or datetime.now(timezone.utc)
    if now.weekday() >= 5:
        return "CLOSED"
    minutes = now.hour * 60 + now.minute
    if 240 <= minutes < 570:
        return "PRE"
    if 570 <= minutes < 960:
        return "REGULAR"
    if 960 <= minutes < 1200:
        return "POST"
    return "CLOSED"


def session_allows_trading(session_key):
    return session_key in {"PRE", "REGULAR", "POST"}
