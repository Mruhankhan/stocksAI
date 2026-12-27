"""Shared transport and provenance for the instrument adapters.

Only adapters supply URLs. Cache parsed rows, not large vendor responses or keys.
"""
import asyncio
import json
import math
import os
import re
import time
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import urlsplit
from xml.etree import ElementTree

from aiohttp import ClientError

from .base import utc_now

CONTACT = "StocksAI/1.0 (+https://github.com/Mruhankhan/stocksAI/issues)"
MAX_BYTES = 12 * 1024 * 1024


def number(value):
    if isinstance(value, bool):
        return None
    try:
        value = float(value)
        return value if math.isfinite(value) else None
    except (TypeError, ValueError, OverflowError):
        return None


def web_link(value):
    try:
        parts = urlsplit(value)
        if parts.scheme == "https" and parts.hostname and not parts.username:
            return value
    except (ValueError, TypeError, AttributeError):
        pass
    return None


def xml(body):
    # No DTDs, external entities or multi-byte encodings in our RSS/XLSX feeds.
    if b"\0" in body or re.search(br"<!\s*(?:DOCTYPE|ENTITY)", body, re.I):
        raise ValueError("Unsafe XML")
    return ElementTree.fromstring(body)


def result(provider, rows=(), *, status=None, fetched=None, delayed=True, url=None, **extra):
    fetched = fetched or utc_now()
    records = []
    for row in rows:
        if not isinstance(row, dict) or not row:
            continue
        date = row.get("asOf") or row.get("published") or row.get("reportedDate") or row.get("date")
        records.append({"provider": provider, "fetched": fetched, "delayed": delayed, "proxy": False,
                        **row, "asOf": date, "estimate": row.get("estimate") is True or bool(row.get("estimates"))})
    dates = [str(row["asOf"]) for row in records if row["asOf"]]
    state = status or ("ok" if records else "unavailable")
    return {"status": state, "provider": provider,
            "retryable": state in ("restricted", "unavailable", "timeout", "rate_limited") or bool(extra.get("issues")),
            "asOf": max(dates, default=None), "fetched": fetched, "delayed": delayed,
            "estimate": any(r["estimate"] for r in records), "proxy": any(r["proxy"] for r in records),
            "sourceUrl": web_link(url), "rows": records, **extra}


def combined(sources, rows=None):
    """Retain partial failures even when another source has useful records."""
    sources = list(sources)
    issues = []
    for part in sources:
        issues.extend(part.get("issues", []))
        if part["status"] != "ok":
            issues.append({"provider": part["provider"], "status": part["status"]})
    if rows is None:
        rows = [row for part in sources for row in part["rows"]]
    names = list(dict.fromkeys(name for item in (rows or sources) for name in item["provider"].split(" / ")))
    issues = list({(i["provider"], i["status"]): i for i in issues}.values())
    statuses = {i["status"] for i in issues}
    status = "ok" if rows else next((s for s in ("rate_limited", "restricted", "timeout", "unavailable",
                                                "unconfigured", "unsupported", "empty") if s in statuses), "unavailable")
    return result(" / ".join(names) or "StocksAI", rows, status=status, issues=issues,
                  fetched=max((s["fetched"] for s in sources), default=None),
                  delayed=any(s.get("delayed") for s in sources))


class DatasetCache:
    def __init__(self, limit=384):
        self.entries = {}
        self.pending = {}
        self.limit = limit

    async def load(self, key, ttl, fetch, *, refresh=False):
        entry = self.entries.get(key)
        now = time.monotonic()
        # A refresh can revalidate a positive response once per minute. It
        # cannot defeat a negative cache, Retry-After or an in-flight request.
        if entry and entry[0] > now and (not refresh or now - entry[1] < 60):
            return entry[2]
        if key not in self.pending:
            async def run():
                try:
                    data = await fetch()
                    if key not in self.entries and len(self.entries) >= self.limit:
                        self.entries.pop(next(iter(self.entries)))
                    stamp = time.monotonic()
                    self.entries[key] = (stamp + (ttl if data["status"] in ("ok", "empty") else 60), stamp, data)
                    return data
                finally:
                    self.pending.pop(key, None)
            self.pending[key] = asyncio.create_task(run())
        return await asyncio.shield(self.pending[key])


def retry_seconds(header):
    if str(header).isdigit():
        return max(1, int(header))
    try:
        return max(1, (parsedate_to_datetime(header) - datetime.now(timezone.utc)).total_seconds())
    except (ValueError, TypeError, OverflowError, AttributeError):
        return 60


class PublicData:
    def __init__(self):
        self.cache = DatasetCache()
        self.retry = {}
        self.slots = asyncio.Semaphore(8)
        self.sec_lock = asyncio.Lock()
        self.sec_next = 0

    async def request(self, http, provider, url, parse, *, ttl=21600, key=None, refresh=False,
                      encoding="json", delayed=True, source=None, personal=False, empty=False, post=None):
        host = urlsplit(url).hostname
        sec = host in {"data.sec.gov", "www.sec.gov"}
        headers = {"User-Agent": (os.getenv("SEC_USER_AGENT") or CONTACT) if sec else CONTACT}
        if personal and os.getenv("VERCEL") and os.getenv("INSTRUMENT_DISPLAY_LICENSED") != "1":
            return result(provider, status="restricted", url=source or url)

        async def read():
            if sec:
                # Throttle across all SEC endpoints, including different tickers.
                async with self.sec_lock:
                    await asyncio.sleep(max(0, self.sec_next - time.monotonic()))
                    self.sec_next = time.monotonic() + .3
            options = {"headers": headers, "timeout": 6, "allow_redirects": False}
            request = http.get(url, **options) if post is None else http.post(url, json=post, **options)
            async with request as response:
                if response.status == 429:
                    self.retry[host] = time.monotonic() + retry_seconds(response.headers.get("Retry-After")), "rate_limited"
                    return "rate_limited", None
                if response.status in (401, 403, 451):
                    if sec:
                        self.retry[host] = time.monotonic() + 600, "restricted"
                    return "restricted", None
                if response.status >= 500:
                    return "upstream", None
                if response.status != 200:
                    return "unavailable", None
                body = bytearray()
                async for chunk in response.content.iter_chunked(65536):
                    body.extend(chunk)
                    if len(body) > MAX_BYTES:
                        return "unavailable", None
                return "ok", bytes(body)

        async def fetch():
            def done(rows=(), status=None):
                return result(provider, rows, status=status, delayed=delayed, url=source or url)
            for attempt in range(2):
                try:
                    async with self.slots:
                        until, reason = self.retry.get(host, (0, None))
                        if until > time.monotonic():
                            return done(status=reason)
                        status, body = await read()
                    if status == "ok":
                        payload = json.loads(body) if encoding == "json" else body
                        rows = parse(payload)
                        if not rows and empty:
                            return done(status="empty")
                        return done(rows)
                    if status != "upstream":
                        return done(status=status)
                    failure = "unavailable"
                except (TimeoutError, ClientError, OSError) as error:
                    failure = "timeout" if isinstance(error, TimeoutError) else "unavailable"
                except Exception:
                    # Invalid JSON, XML, vendor schema or date. Never report
                    # a parser failure as an empty feed or expose response text.
                    return done(status="unavailable")
                if attempt == 0:
                    await asyncio.sleep(.3)
            return done(status=failure)

        return await self.cache.load((provider, key or url, json.dumps(post, sort_keys=True)), ttl, fetch, refresh=refresh)
