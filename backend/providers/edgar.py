"""EDGAR submissions and duration-aware US GAAP company facts."""
from collections import defaultdict
from datetime import date
from functools import partial

from .base import yahoo_symbol
from .sources import number, result

SEC = "SEC EDGAR"
TICKERS = "https://www.sec.gov/files/company_tickers.json"
DURATIONS = {
    "revenue": ("RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet"),
    "costOfRevenue": ("CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold"),
    "grossProfit": ("GrossProfit",),
    "operatingExpenses": ("OperatingExpenses",),
    "researchAndDevelopmentExpenses": ("ResearchAndDevelopmentExpense",),
    "sellingGeneralAndAdministrativeExpenses": ("SellingGeneralAndAdministrativeExpense",),
    "operatingIncome": ("OperatingIncomeLoss",),
    "interestExpense": ("InterestExpenseNonOperating", "InterestExpense"),
    "incomeBeforeTax": ("IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",),
    "incomeTaxExpense": ("IncomeTaxExpenseBenefit",),
    "netIncome": ("NetIncomeLoss", "ProfitLoss"),
    "eps": ("EarningsPerShareBasic",),
    "epsDiluted": ("EarningsPerShareDiluted",),
    "operatingCashFlow": ("NetCashProvidedByUsedInOperatingActivities",),
    "capitalExpenditure": ("PaymentsToAcquirePropertyPlantAndEquipment",),
    "netCashProvidedByInvestingActivities": ("NetCashProvidedByUsedInInvestingActivities",),
    "netCashProvidedByFinancingActivities": ("NetCashProvidedByUsedInFinancingActivities",),
    "stockBasedCompensation": ("ShareBasedCompensation",),
    "commonStockRepurchased": ("PaymentsForRepurchaseOfCommonStock",),
    "dividendsPaid": ("PaymentsOfDividends", "PaymentsOfDividendsCommonStock"),
    "netChangeInCash": ("CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalentsPeriodIncreaseDecreaseIncludingExchangeRateEffect",),
    "depreciationAndAmortization": ("DepreciationDepletionAndAmortization",),
    "dividendPerShare": ("CommonStockDividendsPerShareDeclared",),
}
INSTANTS = {
    "cashAndCashEquivalents": ("CashAndCashEquivalentsAtCarryingValue",),
    "shortTermInvestments": ("ShortTermInvestments", "MarketableSecuritiesCurrent"),
    "netReceivables": ("AccountsReceivableNetCurrent",),
    "inventory": ("InventoryNet",),
    "totalCurrentAssets": ("AssetsCurrent",),
    "totalAssets": ("Assets",),
    "totalCurrentLiabilities": ("LiabilitiesCurrent",),
    "longTermDebt": ("LongTermDebtNoncurrent",),
    "totalLiabilities": ("Liabilities",),
    "totalStockholdersEquity": ("StockholdersEquity",),
    "sharesOutstanding": ("CommonStockSharesOutstanding",),
}
OUTFLOWS = {"capitalExpenditure", "commonStockRepurchased", "dividendsPaid"}


def company_facts(data, period):
    # Fiscal years need not coincide with calendar years. Match the end and
    # actual duration, never use a 6- or 9-month cumulative cash flow as a quarter.
    facts = data["facts"]["us-gaap"]
    annual = period == "annual"
    by_end = defaultdict(dict)
    for field, tags in {**DURATIONS, **INSTANTS}.items():
        unit = "USD"
        if field == "sharesOutstanding":
            unit = "shares"
        elif field in ("eps", "epsDiluted", "dividendPerShare"):
            unit = "USD/shares"
        for priority, tag in enumerate(tags):
            for record in facts.get(tag, {}).get("units", {}).get(unit, []):
                end = record.get("end")
                form = record.get("form", "").split("/")[0]
                value = number(record.get("val"))
                if not end or value is None or form not in ("10-K", "10-Q", "20-F"):
                    continue
                if annual and form not in ("10-K", "20-F"):
                    continue
                if field in DURATIONS:
                    if not record.get("start"):
                        continue
                    days = (date.fromisoformat(end) - date.fromisoformat(record["start"])).days
                    if not (349 <= days <= 379 if annual else 76 <= days <= 104):
                        continue
                if field in OUTFLOWS:
                    value = -value
                rank = (record["filed"], -priority)
                if field not in by_end[end] or rank > by_end[end][field][0]:
                    by_end[end][field] = rank, value, record.get("accn")
    rows = []
    for end, cells in sorted(by_end.items(), reverse=True):
        # Do not present Q4 balance snapshots alone as a full year of flows.
        if not set(cells).intersection(DURATIONS) and annual:
            continue
        rank, _, accession = max(cells.values(), key=lambda cell: cell[0])
        row = {field: cell[1] for field, cell in cells.items()}
        row.update(date=end, asOf=end, reportedDate=rank[0], period=period, reportedCurrency="USD",
                   url=filing_link(data["cik"], accession))
        rows.append(row)
    return rows[:12]


def filing_link(cik, accession):
    if not accession:
        return None
    return f"https://www.sec.gov/Archives/edgar/data/{int(cik)}/{accession.replace('-', '')}/{accession}-index.htm"


def submissions(data, symbol):
    if yahoo_symbol(symbol) not in data.get("tickers", []):
        return []
    recent = data["filings"]["recent"]
    filings = []
    for index, form in enumerate(recent["form"]):
        if form not in ("8-K", "8-K/A", "10-Q", "10-K", "6-K", "20-F", "DEF 14A", "S-1", "424B4", "4", "4/A"):
            continue
        def field(key):
            values = recent.get(key) or []
            return values[index] if index < len(values) else None
        filings.append({"form": form, "date": field("filingDate"), "published": field("acceptanceDateTime"),
                        "items": field("items") or "", "period": field("reportDate"),
                        "description": field("primaryDocDescription"),
                        "url": filing_link(data["cik"], field("accessionNumber"))})
        if len(filings) >= 100:
            break
    return [{"companyName": data["name"], "industry": data.get("sicDescription"),
             "country": data.get("addresses", {}).get("business", {}).get("country"),
             "exchange": next(iter(data.get("exchanges", [])), None), "filings": filings,
             "asOf": filings[0]["date"] if filings else None, "url": f"https://www.sec.gov/edgar/browse/?CIK={int(data['cik'])}"}]


async def edgar(client, http, symbol, period=None):
    def directory(data):
        return [{"tickers": {v["ticker"]: v["cik_str"] for v in data.values()}}] if data else []
    directory_data = await client.request(http, SEC, TICKERS, directory, ttl=86400)
    if not directory_data["rows"]:
        return directory_data
    cik = directory_data["rows"][0]["tickers"].get(yahoo_symbol(symbol))
    if not cik:
        return result(SEC, status="unavailable")
    if period:
        path = "api/xbrl/companyfacts"
        parser = partial(company_facts, period=period)
    else:
        path = "submissions"
        parser = partial(submissions, symbol=symbol)
    return await client.request(http, SEC, f"https://data.sec.gov/{path}/CIK{int(cik):010}.json",
                                parser, key=(cik, symbol, period), ttl=21600 if period else 1800)
