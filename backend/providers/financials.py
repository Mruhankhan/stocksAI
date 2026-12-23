"""Statement normalization. Keep reported, calculated and forecast fields separate."""
import asyncio
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urlencode

from .base import yahoo_symbol
from .edgar import edgar, INSTANTS
from .sources import combined, number, result

# Match the existing stable FMP response keys used by the terminal.
FLOW = {
    "TotalRevenue": "revenue", "CostOfRevenue": "costOfRevenue", "GrossProfit": "grossProfit",
    "OperatingExpense": "operatingExpenses", "ResearchAndDevelopment": "researchAndDevelopmentExpenses",
    "SellingGeneralAndAdministration": "sellingGeneralAndAdministrativeExpenses",
    "OperatingIncome": "operatingIncome", "InterestExpense": "interestExpense",
    "PretaxIncome": "incomeBeforeTax", "TaxProvision": "incomeTaxExpense", "NetIncome": "netIncome",
    "BasicEPS": "eps", "DilutedEPS": "epsDiluted", "EBITDA": "ebitda", "EBIT": "ebit",
    "ReconciledDepreciation": "depreciationAndAmortization", "OperatingCashFlow": "operatingCashFlow",
    "CapitalExpenditure": "capitalExpenditure", "FreeCashFlow": "freeCashFlow",
    "InvestingCashFlow": "netCashProvidedByInvestingActivities",
    "FinancingCashFlow": "netCashProvidedByFinancingActivities",
    "StockBasedCompensation": "stockBasedCompensation", "RepurchaseOfCapitalStock": "commonStockRepurchased",
    "CashDividendsPaid": "dividendsPaid", "ChangesInCash": "netChangeInCash",
    "DividendsPerShare": "dividendPerShare",
}
SNAPSHOT = {
    "CashAndCashEquivalents": "cashAndCashEquivalents", "OtherShortTermInvestments": "shortTermInvestments",
    "AccountsReceivable": "netReceivables", "Inventory": "inventory", "CurrentAssets": "totalCurrentAssets",
    "TotalAssets": "totalAssets", "CurrentLiabilities": "totalCurrentLiabilities",
    "LongTermDebt": "longTermDebt", "TotalDebt": "totalDebt",
    "TotalLiabilitiesNetMinorityInterest": "totalLiabilities", "StockholdersEquity": "totalStockholdersEquity",
    "OrdinarySharesNumber": "sharesOutstanding", "PeRatio": "pe", "PbRatio": "pb", "PsRatio": "ps",
    "ForwardPeRatio": "forwardPe", "PegRatio": "peg", "MarketCap": "marketCap",
    "EnterpriseValue": "enterpriseValue", "EnterpriseValueToEBITDA": "evEbitda",
    "EnterpriseValueToRevenue": "evRevenue", "DividendYield": "dividendYield",
}
FREQUENCIES = {"annual": "12M", "quarterly": "3M", "ttm": "TTM"}


def field_map(period):
    prefix = "trailing" if period == "ttm" else period
    identity = "quarterly" if period == "ttm" else period
    return {**{prefix + name: key for name, key in FLOW.items()},
            **{identity + name: key for name, key in SNAPSHOT.items()}}


def parse_series(data, symbol, period):
    series = data["timeseries"]
    if series.get("error"):
        return []
    mapping = field_map(period)
    records = {}
    for column in series["result"] or []:
        meta = column["meta"]
        if yahoo_symbol(symbol) not in meta["symbol"]:
            continue
        key = meta["type"][0]
        if key not in mapping:
            continue
        field = mapping[key]
        for point in column.get(key) or []:
            if not point or point.get("periodType") != ("3M" if key.startswith("quarterly") else FREQUENCIES[period]):
                continue
            val = number((point.get("reportedValue") or {}).get("raw"))
            if val is None:
                continue
            end = date.fromisoformat(point["asOfDate"]).isoformat()
            row = records.setdefault(end, {"date": end, "asOf": end, "period": period})
            currency = point.get("currencyCode")
            if currency:
                if row.get("reportedCurrency", currency) != currency:
                    continue
                row["reportedCurrency"] = currency
            row[field] = val
    return [row for _, row in sorted(records.items(), reverse=True)
            if period != "ttm" or any(key in row for key in FLOW.values())]


async def yahoo_statements(client, http, symbol, period, refresh=False):
    ticker = yahoo_symbol(symbol)
    now = datetime.now(timezone.utc)
    query = urlencode({"symbol": ticker, "type": ",".join(field_map(period)),
                       "period1": int((now - timedelta(days=3653)).timestamp()), "period2": int(now.timestamp())})
    url = f"https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/{ticker}?{query}"
    return await client.request(http, "Yahoo Finance", url, lambda data: parse_series(data, symbol, period),
                                key=("financials", symbol, period), personal=True, refresh=refresh,
                                source=f"https://finance.yahoo.com/quote/{ticker}/financials/")


def comparison(rows, current, days, tolerance=15):
    end = date.fromisoformat(current["date"])
    return next((row for row in rows if abs((end - date.fromisoformat(row["date"])).days - days) <= tolerance
                 and current.get("reportedCurrency") == row.get("reportedCurrency")), None)


def trailing_rows(quarters):
    """Only add flows across four consecutive quarters. Balances are snapshots."""
    rows = []
    for index, newest in enumerate(quarters):
        window = quarters[index:index+4]
        if len(window) != 4 or not all(comparison([b], a, 91) for a, b in zip(window, window[1:])):
            continue
        row = {k: v for k, v in newest.items() if k not in FLOW.values()}
        row["period"] = "ttm"
        row["calculated"] = []
        for key in FLOW.values():
            # Quarterly per-share figures are not additive when share counts change.
            if key in ("eps", "epsDiluted") or any(number(item.get(key)) is None for item in window):
                continue
            row[key] = sum(item[key] for item in window)
            row["calculated"].append(key)
        if row["calculated"]:
            rows.append(row)
    return rows


def derive(data):
    rows = sorted(data["rows"], key=lambda r: r["date"], reverse=True)
    for row in rows:
        year = comparison(rows, row, 365)
        quarter = comparison(rows, row, 91) if row["period"] == "quarterly" else None
        prior = quarter if row["period"] == "quarterly" else year
        calculated = list(row.get("calculated", []))

        def calc(key, value):
            if number(row.get(key)) is None and number(value) is not None:
                row[key] = value
                calculated.append(key)

        def available(*keys):
            return all(number(row.get(k)) is not None for k in keys)

        if available("costOfRevenue", "grossProfit"):
            calc("revenue", row["costOfRevenue"] + row["grossProfit"])
        if available("revenue", "costOfRevenue"):
            calc("grossProfit", row["revenue"] - row["costOfRevenue"])
        if available("ebit", "depreciationAndAmortization"):
            calc("ebitda", row["ebit"] + row["depreciationAndAmortization"])
        if available("operatingCashFlow", "capitalExpenditure"):
            calc("freeCashFlow", row["operatingCashFlow"] + row["capitalExpenditure"])
        if available("totalAssets", "totalLiabilities"):
            calc("bookValue", row["totalAssets"] - row["totalLiabilities"])
        if available("totalCurrentAssets", "totalCurrentLiabilities"):
            calc("workingCapital", row["totalCurrentAssets"] - row["totalCurrentLiabilities"])
        if available("cashAndCashEquivalents", "shortTermInvestments", "netReceivables"):
            calc("quickAssets", sum(row[k] for k in ("cashAndCashEquivalents", "shortTermInvestments", "netReceivables")))
        for key, numerator, denominator in (
            ("grossMargin", "grossProfit", "revenue"), ("operatingMargin", "operatingIncome", "revenue"),
            ("netMargin", "netIncome", "revenue"), ("currentRatio", "totalCurrentAssets", "totalCurrentLiabilities"),
            ("quickRatio", "quickAssets", "totalCurrentLiabilities"), ("debtEquity", "totalDebt", "totalStockholdersEquity"),
            ("payoutRatio", "dividendsPaid", "netIncome"),
        ):
            if available(numerator, denominator) and row[denominator] > 0:
                calc(key, row[numerator] / row[denominator] * (-1 if key == "payoutRatio" else 1))
        if prior:
            for key, balance in (("roe", "totalStockholdersEquity"), ("roa", "totalAssets")):
                if available("netIncome", balance) and prior.get(balance) is not None:
                    average = (row[balance] + prior[balance]) / 2
                    if average > 0:
                        calc(key, row["netIncome"] / average)
            capital = ("totalDebt", "totalStockholdersEquity", "cashAndCashEquivalents")
            if (available("operatingIncome", "incomeTaxExpense", "incomeBeforeTax", *capital)
                    and all(prior.get(k) is not None for k in capital) and row["incomeBeforeTax"] > 0):
                invested = sum(r["totalDebt"] + r["totalStockholdersEquity"] - r["cashAndCashEquivalents"]
                               for r in (row, prior)) / 2
                if invested > 0:
                    calc("roic", row["operatingIncome"] * (1 - row["incomeTaxExpense"] / row["incomeBeforeTax"]) / invested)
        if available("pe") and row["pe"] > 0:
            calc("earningsYield", 1 / row["pe"])
        if row["period"] != "quarterly":
            for key, n, d in (("priceFcf", "marketCap", "freeCashFlow"), ("evEbitda", "enterpriseValue", "ebitda"),
                              ("evRevenue", "enterpriseValue", "revenue")):
                if available(n, d) and row[d] > 0:
                    calc(key, row[n] / row[d])
        row["calculated"] = calculated
        row["estimates"] = [k for k in ("forwardPe", "peg") if available(k)]
        row["estimate"] = bool(row["estimates"])

    for row in rows:
        for label, days in (("yoy", 365), ("qoq", 91)):
            if days == 91 and row["period"] != "quarterly":
                continue
            prior = comparison(rows, row, days)
            row[label] = {k: (v - prior[k]) / abs(prior[k]) for k, v in row.items()
                          if prior and number(v) is not None and number(prior.get(k)) not in (None, 0)
                          and isinstance(v, (int, float)) and not isinstance(v, bool)}
    return {**data, "rows": rows, "estimate": any(row["estimates"] for row in rows)}


def merge_statements(parts):
    # Never combine different fiscal dates, currencies or reporting periods.
    records = {}
    for part in parts:
        for source in part["rows"]:
            key = source["date"], source.get("reportedCurrency"), source["period"]
            target = records.setdefault(key, {**source, "fieldSources": {}, "calculated": list(source.get("calculated", []))})
            for field in set(FLOW.values()) | set(SNAPSHOT.values()) | set(INSTANTS) | {"dividendPerShare"}:
                if target.get(field) is None and number(source.get(field)) is not None:
                    target[field] = source[field]
                    if field in source.get("calculated", []):
                        target["calculated"].append(field)
                    target["fieldSources"][field] = {"provider": source["provider"], "fetched": source["fetched"],
                                                      "url": source.get("url"), "reportedDate": source.get("reportedDate")}
    return derive(combined(parts, list(records.values())))


async def statements(client, http, symbol, period, licensed, refresh=False):
    if period not in FREQUENCIES:
        return result("StocksAI", status="unsupported")
    requests = [yahoo_statements(client, http, symbol, period, refresh),
                edgar(client, http, symbol, "quarterly" if period == "ttm" else period)]
    if period == "ttm":
        requests.append(yahoo_statements(client, http, symbol, "quarterly", refresh))
    public, sec, *extra = await asyncio.gather(*requests)
    parts = [public]
    if extra:
        quarters = extra[0]
        if quarters["rows"]:
            computed = trailing_rows(quarters["rows"])
            if computed:
                parts.append(result(quarters["provider"], computed, fetched=quarters["fetched"]))
        else:
            parts.append(quarters)
    if period == "ttm" and sec["rows"]:
        sec = result(sec["provider"], trailing_rows(sec["rows"]), fetched=sec["fetched"])
    parts.append(sec)
    if licensed.enabled("FMP"):
        tasks = [licensed.get(http, symbol, resource, "annual" if period == "annual" else "quarter")
                 for resource in ("income", "balance", "cash")]
        packages = await asyncio.gather(*tasks)
        for resource, part in zip(("income", "balance", "cash"), packages):
            rows = [{**r, "period": "annual" if period == "annual" else "quarterly", "asOf": r["date"]}
                    for r in part["rows"] if r.get("date")]
            if period == "ttm":
                if resource == "balance":
                    # Balance sheets are dated snapshots. Only attach them to a
                    # matching period of trailing flows, never add four balances.
                    ends = {r["date"] for p in parts for r in p["rows"]}
                    rows = [{**r, "period": "ttm"} for r in rows if r["date"] in ends]
                else:
                    rows = trailing_rows(rows)
            parts.append(result(part["provider"], rows, fetched=part["fetched"], status=part["status"] if not part["rows"] else None))
    return merge_statements(parts)
