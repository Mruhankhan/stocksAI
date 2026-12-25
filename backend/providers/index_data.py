"""Keep whole-index measures independent from any ETF look-through."""
import asyncio
from datetime import datetime, timedelta, timezone
from urllib.parse import quote, urlencode

from .base import NEW_YORK, is_plain_equity_symbol
from .funds import product
from .sources import combined, number, result

INDEX_FIELDS = {
    "quarterlyPeRatio": "pe", "quarterlyForwardPeRatio": "forwardPe",
    "quarterlyDividendYield": "dividendYield", "quarterlyMarketCap": "marketCap",
    "trailingNetIncome": "earnings", "trailingTotalRevenue": "revenue",
}


def parse_index(data, symbol):
    series = data["timeseries"]
    if series.get("error"):
        return []
    by_date = {}
    for column in series["result"] or []:
        meta = column["meta"]
        if meta.get("symbol") != [symbol]:
            continue
        key = meta["type"][0]
        if key not in INDEX_FIELDS:
            continue
        for item in column.get(key) or []:
            if not item or item.get("periodType") != ("TTM" if key.startswith("trailing") else "3M"):
                continue
            value = number((item.get("reportedValue") or {}).get("raw"))
            if value is None or item.get("currencyCode", "USD") != "USD":
                continue
            day = item["asOfDate"]
            by_date.setdefault(day, {"symbol": symbol, "asOf": day})[INDEX_FIELDS[key]] = value
    for day, row in by_date.items():
        row["calculated"] = []
        if row.get("pe", 0) > 0:
            row["earningsYield"] = 1 / row["pe"]
            row["calculated"].append("earningsYield")
        row["estimates"] = ["forwardPe"] if "forwardPe" in row else []
        row["estimate"] = bool(row["estimates"])
        year = str(int(day[:4]) - 1) + day[4:]
        previous = by_date.get(year, {})
        for key in ("earnings", "revenue"):
            if key in row and previous.get(key):
                row[key + "Growth"] = (row[key] - previous[key]) / abs(previous[key])
                row["calculated"].append(key + "Growth")
    return sorted(by_date.values(), key=lambda row: row["asOf"], reverse=True)


async def valuation(client, http, symbol):
    now = datetime.now(timezone.utc)
    query = urlencode({"symbol": symbol, "type": ",".join(INDEX_FIELDS),
                       "period1": int((now - timedelta(days=3653)).timestamp()), "period2": int(now.timestamp())})
    url = "https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/" + quote(symbol) + "?" + query
    return await client.request(http, "Yahoo Finance", url, lambda data: parse_index(data, symbol),
                                key=("index", symbol), personal=True, source="https://finance.yahoo.com/quote/" + quote(symbol))


def breadth_snapshot(symbol, members, rows):
    if not members or len(members) != len(set(members)):
        return []
    quotes = {r["symbol"]: r for r in rows if r.get("symbol")}
    if set(quotes) != set(members) or len(rows) != len(members):
        return []
    dates = set()
    advances = declines = flat = 0
    highs, lows = [], []
    for ticker in members:
        row = quotes[ticker]
        price, previous, stamp = [number(row.get(k)) for k in ("price", "previousClose", "timestamp")]
        if not all(n is not None and n > 0 for n in (price, previous, stamp)):
            return []
        dates.add(datetime.fromtimestamp(stamp, NEW_YORK).date().isoformat())
        advances += price > previous
        declines += price < previous
        flat += price == previous
        if all((number(row.get(k)) or 0) > 0 for k in ("dayHigh", "yearHigh")):
            highs.append(number(row["dayHigh"]) >= number(row["yearHigh"]))
        if all((number(row.get(k)) or 0) > 0 for k in ("dayLow", "yearLow")):
            lows.append(number(row["dayLow"]) <= number(row["yearLow"]))
    if len(dates) != 1:
        return []
    return [{"symbol": symbol, "asOf": dates.pop(), "advances": advances, "declines": declines, "flat": flat,
             "newHighs": sum(highs) if len(highs) == len(members) else None,
             "newLows": sum(lows) if len(lows) == len(members) else None,
             "count": len(members), "calculated": ["advances", "declines", "flat", "newHighs", "newLows"]}]


async def breadth(licensed, http, symbol):
    # Only request true membership lists. A generic Nasdaq listing directory
    # would count securities outside the Nasdaq-100.
    if not licensed.enabled("FMP"):
        return result("FMP", status="unconfigured")
    key = {"^GSPC": "sp500", "^DJI": "dow"}.get(symbol, "members")
    members = await licensed.get(http, symbol, key)
    if not members["rows"]:
        return members
    tickers = [r.get("symbol", "").replace(".", "-") for r in members["rows"]]
    if (len(tickers) > 2500 or len(set(tickers)) != len(tickers)
            or not all(is_plain_equity_symbol(t.replace("-", ".")) for t in tickers)):
        return result(members["provider"], status="unavailable")
    if symbol == "^DJI" and len(tickers) != 30 or symbol == "^GSPC" and len(tickers) < 500:
        return result(members["provider"], status="unavailable")
    if symbol == "^NDX" and not 100 <= len(tickers) <= 130:
        return result(members["provider"], status="unavailable")
    if symbol == "^RUT" and len(tickers) < 1500:
        return result(members["provider"], status="unavailable")
    batches = []
    # At most two concurrent requests. Stop on the first denied or missing batch.
    for start in range(0, len(tickers), 200):
        group = await asyncio.gather(*(licensed.get(http, ",".join(tickers[i:i+100]), "componentQuotes")
                                       for i in range(start, min(start+200, len(tickers)), 100)))
        for batch in group:
            if not batch["rows"]:
                return batch
            batches.append(batch)
    records = breadth_snapshot(symbol, tickers, [r for batch in batches for r in batch["rows"]])
    name = "FMP" if key != "members" else "Finnhub / FMP"
    return result(name, records, fetched=max(part["fetched"] for part in batches))


async def index_yield(client, http, symbol):
    # The issuer separately identifies the benchmark's yield and the fund's yield.
    ticker, benchmark = {"^GSPC": ("SPY", "S&P 500 Index"), "^DJI": ("DIA", "Dow Jones Industrial Average")}[symbol]
    report = await product(client, http, ticker)
    rows = [{"symbol": symbol, "asOf": r["asOf"], "section": "indexYield", "url": report["sourceUrl"],
             "dividendYield": r["indexDividendYieldPct"] / 100} for r in report["rows"]
            if r.get("trackingIndex", "").rstrip("®") == benchmark and r.get("indexDividendYieldPct") is not None]
    return result(report["provider"], rows, fetched=report["fetched"], status=report["status"] if not report["rows"] else None)


async def index_stats(licensed, http, symbol):
    if symbol not in ("^GSPC", "^NDX", "^DJI", "^RUT"):
        return result("Index provider", status="unavailable")
    async def snapshot():
        try:
            return await asyncio.wait_for(breadth(licensed, http, symbol), timeout=17)
        except TimeoutError:
            return result("Constituent quotes", status="timeout")
        except (TypeError, KeyError, AttributeError, ValueError, OSError, OverflowError):
            return result("Constituent quotes", status="unavailable")
    jobs = [valuation(licensed.public, http, symbol), snapshot()]
    if symbol in ("^GSPC", "^DJI"):
        jobs.append(index_yield(licensed.public, http, symbol))
    values, market, *income = await asyncio.gather(*jobs)
    rows = [{**r, "section": "valuation"} for r in values["rows"]] + [{**r, "section": "breadth"} for r in market["rows"]]
    if income:
        rows.extend(income[0]["rows"])
    return {**combined([values, market, *income], rows), "valuationStatus": values["status"], "breadthStatus": market["status"]}
