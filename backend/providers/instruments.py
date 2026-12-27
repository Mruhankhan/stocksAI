"""Read-only instrument datasets and optional authorized Finnhub / FMP adapters."""
import asyncio
import logging
import os
import time
from datetime import datetime, timedelta, timezone

from .base import is_plain_equity_symbol
from .sources import DatasetCache, PublicData, combined, result, retry_seconds
from .asset_context import asset_type, company_description, contract, crypto, currency_rates, short_interest
from .calendar_data import archive, corporate, economic, readings
from .edgar import edgar
from .feeds import TOPICS, headlines, identity
from .financials import statements
from .funds import fund_data, index_data
from .index_data import index_stats

logger = logging.getLogger(__name__)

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
    "estimates": [(FMP, "analyst-estimates"), (FINN, "stock/eps-estimate")],
    "targets": [(FMP, "price-target-consensus"), (FINN, "stock/price-target")],
    "ratings": [(FINN, "stock/recommendation"), (FMP, "grades-consensus")],
    "surprises": [(FINN, "stock/earnings")],
    "holders": [(FINN, "stock/ownership")],
    "insiders": [(FINN, "stock/insider-transactions"), (FMP, "insider-trading/search")],
    "float": [(FMP, "shares-float")],
    "macro": [(FMP, "economic-calendar")],
    "ipos": [(FMP, "ipos-calendar")],
    "sp500": [(FMP, "sp500-constituent")],
    "dow": [(FMP, "dowjones-constituent")],
    "componentQuotes": [(FMP, "batch-quote")],
    "members": [(FINN, "index/constituents")],
    "positions": [(FMP, "institutional-ownership/symbol-positions-summary")],
}


# Only the aggregation adapters may request an index universe, a batch or a calendar.
INTERNAL = {"macro", "ipos", "sp500", "dow", "componentQuotes", "members"}


def rows_for(resource, payload, finn):
    if isinstance(payload, dict):
        if payload.get("error") or payload.get("Error Message"):
            return []
        if resource == "members":
            items = payload.get("constituents") or []
            if not isinstance(items, list) or not all(isinstance(item, str) for item in items):
                return []
            return [{"symbol": item} for item in items]
        field = {"ratios": "metric", "earnings": "earningsCalendar", "holdings": "holdings",
                 "sectors": "sectorExposure", "fund": "profile", "estimates": "data",
                 "insiders": "data", "holders": "ownership"}.get(resource)
        if finn and field:
            payload = payload.get(field)
        if isinstance(payload, dict):
            payload = [payload]
    rows = [row for row in payload if isinstance(row, dict) and row] if isinstance(payload, list) else []
    if resource == "holdings":
        rows.sort(key=lambda row: float(row.get("weightPercentage") or row.get("weight") or 0), reverse=True)
        return rows[:10]
    if resource == "profile" and finn and rows:
        for key, field in (("marketCapitalization", "marketCap"), ("shareOutstanding", "sharesOutstanding")):
            value = rows[0].get(key)
            if isinstance(value, (float, int)) and value > 0:
                rows[0][field] = value * 1_000_000
    if resource == "news":
        rows = [row for row in rows if row.get("title") or row.get("headline")]
    if resource in INTERNAL:
        return rows
    return rows[:30]


class InstrumentData:
    def __init__(self):
        self.cache = DatasetCache()
        self.public = PublicData()
        self.retry = {}

    @staticmethod
    def enabled(name):
        return bool(os.getenv(name + "_API_KEY")) and (
            not os.getenv("VERCEL") or os.getenv(name + "_DISPLAY_LICENSED") == "1")

    async def get(self, http, symbol, resource, period="annual"):
        """Optional licensed data. Public defaults are resolved in dataset()."""
        if resource not in SOURCES or (resource not in INTERNAL and not is_plain_equity_symbol(symbol)):
            return result("Finnhub / FMP", status="unsupported")
        return await self.cache.load((symbol, resource, period), 300 if resource in ("news", "componentQuotes") else 21600,
                                     lambda: self.fetch(http, symbol, resource, period))

    async def fetch(self, http, symbol, resource, period):
        statuses = set()
        for base, path in SOURCES[resource]:
            finn = base == FINN
            name = "FINNHUB" if finn else "FMP"
            token = os.getenv(name + "_API_KEY")
            if not self.enabled(name):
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
                if resource == "estimates":
                    params["freq"] = "quarterly"
            else:
                params["apikey"] = token
                if resource == "news":
                    params["symbols"] = params.pop("symbol")
                if resource in ("income", "balance", "cash"):
                    params.update(period=period, limit="12")
                if resource == "estimates":
                    params.update(period="quarter", limit="8")
                if resource == "componentQuotes":
                    params["symbols"] = params.pop("symbol")
                if resource in ("sp500", "dow"):
                    params.pop("symbol")
                if resource == "positions":
                    # Use the last completed 13F reporting cycle.
                    cutoff = datetime.now(timezone.utc).date() - timedelta(days=45)
                    quarter = (cutoff.month - 1) // 3
                    params.update(year=str(cutoff.year if quarter else cutoff.year - 1), quarter=str(quarter or 4))
                if resource in ("macro", "ipos"):
                    params.pop("symbol")
                    today = datetime.now(timezone.utc).date()
                    params.update({"from": str(today - timedelta(days=14)), "to": str(today + timedelta(days=28))})
            try:
                async with http.get(base + path, params=params, headers=headers, timeout=8,
                                    allow_redirects=False) as response:
                    if response.status == 429:
                        delay = response.headers.get("Retry-After", "")
                        self.retry[name] = time.monotonic() + retry_seconds(delay)
                        statuses.add("rate_limited")
                        continue
                    if response.status != 200:
                        statuses.add({401: "unconfigured", 402: "restricted", 403: "restricted"}.get(response.status, "unavailable"))
                        continue
                    body = await response.json(content_type=None)
                    if resource == "members" and (not isinstance(body, dict) or body.get("symbol") != symbol):
                        statuses.add("unavailable")
                        continue
                    rows = rows_for(resource, body, finn)
                    if resource in ("income", "cash", "balance", "profile", "fund", "ratios", "earnings", "estimates", "float", "targets", "positions"):
                        rows = [row for row in rows if not row.get("symbol") or
                                row["symbol"].upper().replace("-", ".") == symbol.replace("-", ".")]
                    if rows:
                        for row in rows:
                            row["asOf"] = (row.get("date") or row.get("period") or row.get("publishedDate")
                                           or row.get("lastUpdated") or row.get("filingDate"))
                            if resource == "componentQuotes" and row.get("timestamp"):
                                row["asOf"] = datetime.fromtimestamp(row["timestamp"], timezone.utc).isoformat()
                            if resource in ("surprises", "macro"):
                                # Keep the numeric forecast distinct from the provenance flag.
                                row["forecast"] = row.pop("estimate", None)
                            if resource in ("targets", "estimates", "ratings"):
                                row["estimate"] = True
                        return result(name, rows)
                    statuses.add("unavailable")
            except Exception:
                # Exception URLs can contain credentials.
                statuses.add("unavailable")
        status = next(s for s in ("rate_limited", "restricted", "unavailable", "unconfigured") if s in statuses)
        return result(" / ".join("Finnhub" if u == FINN else "FMP" for u, _ in SOURCES[resource]), status=status)

    async def dataset(self, http, symbol, resource, *, asset="", period="annual", topic="", refresh=False):
        """Route by instrument before contacting an upstream. No arbitrary source parameters."""
        aliases = {"EURUSD": "EURUSD=X", "USDJPY": "JPY=X", "USDJPY=X": "JPY=X", "GBPUSD": "GBPUSD=X"}
        symbol = aliases.get(symbol, symbol)
        asset = asset_type(symbol, asset)
        if os.getenv("STOCKSAI_OFFLINE") == "1":
            return result("StocksAI", status="unavailable", symbol=symbol, asset=asset)
        if (not symbol and resource not in ("news", "economic", "readings")) or (topic and topic not in TOPICS):
            return result("StocksAI", status="unsupported", symbol=symbol, asset=asset)
        try:
            payload = await asyncio.wait_for(self._resolve(http, symbol, asset, resource, period, topic, refresh), 22)
        except TimeoutError:
            payload = result("StocksAI", status="timeout")
        except Exception as error:
            # Untrusted provider payloads must not leak secrets or crash the terminal.
            logger.warning("Instrument adapter failed for %s (%s)", resource, type(error).__name__)
            payload = result("StocksAI", status="unavailable")
        return {**payload, "symbol": symbol, "asset": asset}

    async def _resolve(self, http, symbol, asset, resource, period, topic, refresh):
        client = self.public
        if resource == "news":
            return await headlines(self, http, symbol, asset, topic, refresh)
        if resource == "readings":
            return await readings(client, http)
        if resource == "economic":
            return await economic(self, http)
        if resource == "archive":
            return await archive(client, http, symbol)
        if resource == "events" and asset in ("stock", "etf"):
            return await corporate(self, http, symbol, asset)
        if resource == "identity":
            return await identity(client, http, symbol)
        if resource == "about" and asset == "stock":
            info = await identity(client, http, symbol)
            if not info["rows"]:
                return info
            return await company_description(client, http, symbol, info["rows"][0].get("exchange"))
        if resource == "short-interest" and asset == "stock":
            return await short_interest(client, http, symbol)
        if resource == "profile" and asset == "stock":
            requests = [identity(client, http, symbol), edgar(client, http, symbol)]
            if self.enabled("FMP") or self.enabled("FINNHUB"):
                requests.append(self.get(http, symbol, resource))
            return combined(await asyncio.gather(*requests))
        if resource == "statements" and asset == "stock":
            return await statements(client, http, symbol, period, self, refresh)
        if resource in ("fund", "holdings", "sectors") and asset == "etf":
            return await fund_data(self, http, symbol, resource)
        if resource == "index" and asset == "index":
            return await index_data(self, http, symbol)
        if resource == "index-stats" and asset == "index":
            return await index_stats(self, http, symbol)
        if resource == "context":
            adapter = {"forex": currency_rates, "crypto": crypto, "future": contract, "commodity": contract}.get(asset)
            if adapter:
                return await adapter(client, http, symbol)
        if resource == "filings" and asset == "stock":
            data = await edgar(client, http, symbol)
            if data["rows"]:
                return result(data["provider"], data["rows"][0]["filings"], fetched=data["fetched"])
            return data
        if resource in ("dividends", "splits") and asset in ("stock", "etf"):
            data = await archive(client, http, symbol)
            actions = [action for item in data["rows"] for action in item["actions"] if action["type"] == resource]
            if self.enabled("FMP") or self.enabled("FINNHUB"):
                authorized = await self.get(http, symbol, resource)
                if authorized["rows"]:
                    return authorized
            if data["rows"]:
                return result(data["provider"], actions, status=None if actions else "empty", fetched=data["fetched"])
            return data
        if resource in SOURCES and resource not in INTERNAL and ((asset == "stock" and
                resource not in ("fund", "holdings", "sectors")) or (asset == "etf" and resource == "ratios")):
            return await self.get(http, symbol, resource)
        return result("StocksAI", status="unsupported")
