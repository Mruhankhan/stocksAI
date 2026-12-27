import asyncio
import json
import logging
from math import isfinite
import os
import random
import re
import time
from dataclasses import dataclass, field
from datetime import datetime, time as dtime, timezone
from typing import Any
from zoneinfo import ZoneInfo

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
    """A provider could not serve a request.

    ``kind`` drives how the manager reacts:

    * ``not_found``   - the provider does not know the symbol. NOT a provider
      health problem: it never counts against the circuit breaker.
    * ``unsupported`` - the provider cannot serve this interval/feature. Also
      not a health problem.
    * ``blocked``     - the provider answered with an anti-bot/challenge page
      or requires a key the user has not configured.
    * ``rate_limit``, ``network``, ``upstream``, ``invalid``, ``unauthorized``
      - genuine failures that count against the breaker.
    """

    def __init__(self, message, *, provider="unknown", kind="upstream", status=502, retryable=True):
        super().__init__(message)
        self.provider = provider
        self.kind = kind
        self.status = status
        self.retryable = retryable


#: Error kinds that describe the request, not the provider's health.
NON_HEALTH_KINDS = {"not_found", "unsupported"}


def symbol_not_found(provider, symbol, detail=""):
    suffix = f": {detail}" if detail else ""
    return ProviderError(f"{provider} has no data for {symbol}{suffix}", provider=provider, kind="not_found", status=404, retryable=False)


def unsupported(provider, what):
    return ProviderError(f"{provider} does not support {what}", provider=provider, kind="unsupported", status=422, retryable=False)


def make_session(timeout_seconds=30):
    """Create the shared aiohttp session.

    ``trust_env=True`` makes aiohttp honour HTTPS_PROXY/HTTP_PROXY/NO_PROXY and
    the netrc file. Without it every request fails on networks that require a
    proxy (corporate, school and cloud sandboxes), which surfaced as
    "provider is unreachable" 502s for every symbol.
    """
    return ClientSession(timeout=ClientTimeout(total=timeout_seconds), trust_env=True)


# --------------------------------------------------------- symbol handling
_SYMBOL_ALLOWED = re.compile(r"[^A-Z0-9.^=\-]")


def normalize_symbol(value):
    """Canonical StocksAI symbol: upper case, class shares with a dot (BRK.B).

    Yahoo spells class shares ``BRK-B``; Nasdaq ``BRK/B``; Stooq ``brk-b.us``.
    Callers convert with the helpers below so the canonical symbol is the
    only one stored in caches and returned to the browser.
    """
    text = _SYMBOL_ALLOWED.sub("", str(value or "").strip().upper().replace("/", "."))
    if text.startswith("^") or "=" in text:
        return text[:20]
    # Treat BRK-B and BRK.B as the same instrument.
    if re.fullmatch(r"[A-Z]{1,6}-[A-Z]{1,2}", text):
        text = text.replace("-", ".")
    return text[:20]


def yahoo_symbol(symbol):
    if symbol == "USDJPY=X":
        return "JPY=X"
    if symbol == "DX-Y.NYB" or symbol.startswith("^") or "=" in symbol:
        return symbol
    return symbol.replace(".", "-")


def is_plain_equity_symbol(symbol):
    """True for exchange-listed tickers (not indices, futures, FX)."""
    return bool(re.fullmatch(r"[A-Z0-9]{1,6}(\.[A-Z]{1,2})?", symbol or ""))


# ------------------------------------------------------ timestamp alignment
NEW_YORK = ZoneInfo("America/New_York")
_SESSION_OPEN = dtime(9, 30)


def session_open_timestamp(trading_date):
    """Epoch seconds of 09:30 America/New_York on ``trading_date``.

    Every provider's daily/weekly/monthly bars are stamped with this one
    convention (it is also Yahoo's native convention for US listings), so
    series from different providers align exactly by timestamp and render on
    the right calendar day in every US/European browser time zone.
    """
    return int(datetime.combine(trading_date, _SESSION_OPEN, tzinfo=NEW_YORK).timestamp())


def trading_date_of(timestamp):
    """The New York calendar date a provider timestamp belongs to.

    Midnight-UTC stamps (Stooq, Nasdaq, Massive, Twelve Data) belong to the
    UTC date; session-open stamps (Yahoo) to the New York date. Both map to
    the same trading date because a UTC midnight stamp is never used for a
    bar that starts on the previous New York evening.
    """
    moment = datetime.fromtimestamp(int(timestamp), tz=timezone.utc)
    if moment.hour == 0 and moment.minute == 0 and moment.second == 0:
        return moment.date()
    return moment.astimezone(NEW_YORK).date()


def align_daily_candles(candles):
    """Re-stamp daily-or-coarser candles to the session-open convention.

    Keeps order, drops duplicate dates (last write wins, which keeps the most
    recent revision of a bar) and never alters prices.
    """
    by_date = {}
    for candle in candles:
        aligned = dict(candle)
        aligned["time"] = session_open_timestamp(trading_date_of(candle["time"]))
        by_date[aligned["time"]] = aligned
    return [by_date[key] for key in sorted(by_date)]


def aggregate_calendar(candles, interval):
    """Aggregate aligned daily candles into weekly (ISO week) or monthly bars.

    The aggregate bar is stamped with its first trading day, matching Yahoo's
    ``1wk``/``1mo`` convention.
    """
    if interval not in {"1W", "1M"}:
        return candles
    groups = {}
    order = []
    for candle in sorted(candles, key=lambda item: item["time"]):
        day = datetime.fromtimestamp(candle["time"], tz=NEW_YORK).date()
        key = tuple(day.isocalendar()[:2]) if interval == "1W" else (day.year, day.month)
        current = groups.get(key)
        if current is None:
            groups[key] = dict(candle)
            order.append(key)
        else:
            current["high"] = max(current["high"], candle["high"])
            current["low"] = min(current["low"], candle["low"])
            current["close"] = candle["close"]
            current["volume"] = (current.get("volume") or 0) + (candle.get("volume") or 0)
    return [groups[key] for key in order]


def looks_like_html(body):
    head = (body or "")[:400].lstrip().lower()
    return head.startswith("<!doctype html") or head.startswith("<html") or "<script" in head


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
            self.app["http"] = make_session()
        return self.app["http"]

    async def request(self, url, *, headers=None, max_attempts=3, expect="json", timeout=None):
        """GET ``url`` with retries, backoff and error classification.

        ``expect`` is ``"json"`` or ``"text"``. HTML bodies (bot challenges,
        login walls) are never parsed as data: they raise ``kind="blocked"``.
        A per-request ``timeout`` (seconds) bounds slow providers so one dead
        source cannot stall the whole failover chain.
        """
        http = await self.session()
        error = None
        request_timeout = ClientTimeout(total=timeout or self.timeout_seconds)
        accept = "application/json" if expect == "json" else "text/csv,text/plain,*/*"
        for attempt in range(max_attempts):
            try:
                async with http.get(url, timeout=request_timeout, headers={"User-Agent": USER_AGENT, "Accept": accept, **(headers or {})}) as response:
                    body = await response.text()
                    if response.status == 429:
                        raise ProviderError(f"{self.name} rate limit reached", provider=self.name, kind="rate_limit", status=429)
                    if response.status == 404:
                        raise ProviderError(f"{self.name} returned 404", provider=self.name, kind="not_found", status=404, retryable=False)
                    if response.status in {401, 403, 451}:
                        raise ProviderError(f"{self.name} rejected the request ({response.status})", provider=self.name, kind="unauthorized", status=403, retryable=False)
                    if response.status >= 500:
                        raise ProviderError(f"{self.name} returned {response.status}", provider=self.name, kind="upstream", status=502)
                    if response.status in {301, 302, 303, 307, 308} or (response.status == 200 and looks_like_html(body)):
                        raise ProviderError(
                            f"{self.name} answered with a browser challenge/HTML page instead of data",
                            provider=self.name, kind="blocked", status=502, retryable=False,
                        )
                    if response.status != 200:
                        raise ProviderError(f"{self.name} returned {response.status}", provider=self.name, kind="invalid", status=502, retryable=False)
                    if expect == "text" or "text/csv" in (headers or {}).get("Accept", ""):
                        return body
                    try:
                        return json.loads(body)
                    except ValueError:
                        raise ProviderError(f"{self.name} returned an invalid response", provider=self.name, kind="invalid", retryable=False)
            except (ClientError, ClientResponseError, asyncio.TimeoutError) as exc:
                error = ProviderError(f"{self.name} is unreachable ({type(exc).__name__})", provider=self.name, kind="network", status=503)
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
    if not isinstance(candle, dict) or not all(type(candle.get(key)) in (int, float) and isfinite(candle[key]) for key in required):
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
    """US equity session: PRE, REGULAR, POST, or CLOSED (America/New_York).

    Weekends only; exchange holidays are not modelled (a holiday reads as the
    normal weekday session, so freshness checks may call holiday data stale).
    """
    now = now or datetime.now(NEW_YORK)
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
