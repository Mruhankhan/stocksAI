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

    async def request(self, url, *, headers=None, max_attempts=2):
        http = await self.session()
        error = None
        for attempt in range(max_attempts):
            try:
                async with http.get(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json", **(headers or {})}) as response:
                    body = await response.text()
                    if response.status == 429:
                        raise ProviderError(f"{self.name} rate limit reached", provider=self.name, kind="rate_limit", status=429)
                    if response.status in {401, 403, 451}:
                        raise ProviderError(f"{self.name} rejected the request ({response.status})", provider=self.name, kind="unavailable", status=502, retryable=False)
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
            await asyncio.sleep(min(1.5, 0.25 * 2 ** attempt + random.random() * 0.15))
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
