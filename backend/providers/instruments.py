"""Optional, read-only instrument datasets. Never substitute these prices for quotes."""
import asyncio
import os
import time
from datetime import datetime, timedelta, timezone

from .base import is_plain_equity_symbol, utc_now

FMP = "https://financialmodelingprep.com/stable/"
FINN = "https://finnhub.io/api/v1/"
# Resource -> ordered providers. The browser cannot specify an upstream URL.
SOURCES = {
    "profile": [(FMP, "profile"), (FINN, "stock/profile2")],
    "fund": [(FMP, "etf/info"), (FINN, "etf/profile")],
    "holdings": [(FMP, "etf/holdings"), (FINN, "etf/holdings")],
    "sectors": [(FMP, "etf/sector-weightings"), (FINN, "etf/sector")],
    "news": [(FINN, "company-news"), (FMP, "news/stock")],
    "ratios": [(FINN, "stock/metric"), (FMP, "ratios-ttm")],
    "income": [(FMP, "income-statement")],
    "balance": [(FMP, "balance-sheet-statement")],
    "cash": [(FMP, "cash-flow-statement")],
    "earnings": [(FMP, "earnings"), (FINN, "calendar/earnings")],
    "dividends": [(FMP, "dividends"), (FINN, "stock/dividend")],
    "splits": [(FMP, "splits"), (FINN, "stock/split")],
}


def rows_for(resource, payload, finn):
    if isinstance(payload, dict):
        if payload.get("error") or payload.get("Error Message"):
            return []
        field = {"ratios": "metric", "earnings": "earningsCalendar", "holdings": "holdings",
                 "sectors": "sectorExposure", "fund": "profile"}.get(resource)
        if finn and field:
            payload = payload.get(field)
        if isinstance(payload, dict):
            payload = [payload]
    rows = [row for row in payload if isinstance(row, dict) and row] if isinstance(payload, list) else []
    if resource == "holdings":
        rows.sort(key=lambda row: float(row.get("weightPercentage") or row.get("weight") or 0), reverse=True)
        return rows[:10]
    if resource == "profile" and finn and rows and rows[0].get("marketCapitalization"):
        rows[0]["marketCap"] = rows[0]["marketCapitalization"] * 1_000_000
    if resource == "news":
        rows = [row for row in rows if row.get("title") or row.get("headline")]
    return rows[:30]


class InstrumentData:
    def __init__(self):
        self.cache = {}
        self.pending = {}
        self.retry = {}

    async def get(self, http, symbol, resource):
        if resource not in SOURCES or not is_plain_equity_symbol(symbol):
            return {"status": "unsupported"}
        key = (symbol, resource)
        now = time.monotonic()
        if key in self.cache and self.cache[key][0] > now:
            return self.cache[key][1]
        if key not in self.pending:
            async def load():
                try:
                    result = await self.fetch(http, symbol, resource)
                    ttl = 300 if resource == "news" else 21600
                    if len(self.cache) >= 512:
                        self.cache.pop(next(iter(self.cache)))
                    self.cache[key] = (time.monotonic() + (ttl if result["status"] == "ok" else 60), result)
                    return result
                finally:
                    self.pending.pop(key, None)
            self.pending[key] = asyncio.create_task(load())
        return await asyncio.shield(self.pending[key])

    async def fetch(self, http, symbol, resource):
        statuses = set()
        for base, path in SOURCES[resource]:
            finn = base == FINN
            name = "FINNHUB" if finn else "FMP"
            token = os.getenv(name + "_API_KEY")
            if not token or (os.getenv("VERCEL") and os.getenv(name + "_DISPLAY_LICENSED") != "1"):
                statuses.add("unconfigured")
                continue
            if self.retry.get(name, 0) > time.monotonic():
                statuses.add("rate_limited")
                continue
            params = {"symbol": symbol.replace(".", "-") if not finn else symbol}
            headers = {}
            if finn:
                headers["X-Finnhub-Token"] = token
                today = datetime.now(timezone.utc).date()
                if resource in ("news", "earnings", "dividends", "splits"):
                    params["from"] = str(today - timedelta(days=30 if resource == "news" else 365))
                    params["to"] = str(today + timedelta(days=90 if resource == "earnings" else 0))
                if resource == "ratios":
                    params["metric"] = "all"
            else:
                params["apikey"] = token
                if resource == "news":
                    params["symbols"] = params.pop("symbol")
                if resource in ("income", "balance", "cash"):
                    params.update(period="annual", limit="3")
            try:
                async with http.get(base + path, params=params, headers=headers, timeout=8,
                                    allow_redirects=False) as response:
                    if response.status == 429:
                        delay = response.headers.get("Retry-After", "")
                        self.retry[name] = time.monotonic() + (int(delay) if delay.isdigit() else 60)
                        statuses.add("rate_limited")
                        continue
                    if response.status != 200:
                        statuses.add({401: "unconfigured", 402: "restricted", 403: "restricted"}.get(response.status, "unavailable"))
                        continue
                    rows = rows_for(resource, await response.json(content_type=None), finn)
                    if rows:
                        return {"status": "ok", "provider": name, "fetched": utc_now(), "rows": rows}
                    statuses.add("unavailable")
            except Exception:
                # Exception URLs can contain credentials.
                statuses.add("unavailable")
        return {"status": next(s for s in ("rate_limited", "restricted", "unavailable", "unconfigured") if s in statuses)}
