"""Issuer-published holdings. A fund is never the index that it tracks."""
import asyncio
import csv
import io
import re
from collections import defaultdict
from datetime import datetime
from zipfile import ZipFile

from .sources import combined, number, result, xml

STATE_STREET = {"SPY", "DIA", "XLK", "XLY", "XLC", "XLV", "XLF", "XLE", "XLI", "XLU", "XLB", "XLRE", "XLP"}
PRODUCTS = "https://www.ssga.com/library-content/products/fund-data/etfs/us/spdr-product-data-us-en.xlsx"
ISHARES = "https://www.ishares.com/us/products/"
ITOT = ISHARES + "239724/ishares-core-sp-total-us-stock-market-etf/latest-holdings.csv"
IWM = ISHARES + "239710/ishares-russell-2000-etf/latest-holdings.csv"
QQQ = "https://dng-api.invesco.com/cache/v1/accounts/en_US/shareclasses/QQQ/holdings/fund?idType=ticker&productType=ETF"
FUND_INFO = {
    "SPY": ("State Street", "S&P 500", "https://www.ssga.com/us/en/intermediary/etfs/state-street-spdr-sp-500-etf-trust-spy"),
    "DIA": ("State Street", "Dow Jones Industrial Average", "https://www.ssga.com/us/en/intermediary/etfs/state-street-spdr-dow-jones-industrial-average-etf-trust-dia"),
    "QQQ": ("Invesco", "Nasdaq-100", "https://www.invesco.com/qqq-etf/en/about.html"),
    "SMH": ("VanEck", "MVIS US Listed Semiconductor 25 Index", "https://www.vaneck.com/us/en/investments/semiconductor-etf-smh/holdings/"),
    "IWM": ("iShares", "Russell 2000", "https://www.ishares.com/us/products/239710/ishares-russell-2000-etf-iwm-us-class"),
}


def _holding(ticker, name, weight, sector=None):
    weight = number(weight)
    if weight is None or weight <= 0 or weight > 100 or not ticker or ticker in ("-", "USD", "CASH"):
        return None
    return {"asset": ticker, "name": name, "weightPercentage": weight, "sector": sector if sector != "-" else None}


def fund_snapshot(day, holdings, **extra):
    holdings = sorted(filter(None, holdings), key=lambda row: row["weightPercentage"], reverse=True)
    if not holdings or not day:
        return []
    return [{"asOf": day, "holdings": holdings, **extra}]


def workbook_cells(body):
    """Read only the two required XML parts of the issuer workbook in memory."""
    with ZipFile(io.BytesIO(body)) as archive:
        def read(path):
            if archive.getinfo(path).file_size > 4_000_000:
                raise ValueError("Oversized workbook")
            return xml(archive.read(path))
        strings = ["".join(node.itertext()) for node in read("xl/sharedStrings.xml")]
        sheet = read("xl/worksheets/sheet1.xml").find("{*}sheetData")
        cells = {}
        for line in sheet:
            values = {}
            for cell in line:
                value = cell.findtext("{*}v")
                if value is not None:
                    column = re.sub(r"\d+", "", cell.get("r", ""))
                    values[column] = strings[int(value)] if cell.get("t") == "s" else value
            cells[int(line.attrib["r"])] = values
    return cells


def product_rows(cells):
    columns = next(({label.strip(): col for col, label in row.items()} for row in cells.values()
                    if "Ticker" in row.values() and "NAV" in row.values()), {})
    if not {"Ticker", "NAV", "Gross Expense Ratio", "Total Net Assets", "Primary Index"} <= columns.keys():
        return []
    def money(raw):
        match = re.fullmatch(r"\$([0-9,.]+)\s*([MB]?)", raw)
        if not match:
            return None
        value = number(match[1].replace(",", ""))
        return value * {"": 1, "M": 1e6, "B": 1e9}[match[2]] if value is not None else None
    def percent(raw):
        return number(raw[:-1]) if raw.endswith("%") else None
    records = []
    for row in cells.values():
        def field(label):
            return row.get(columns.get(label), "").strip()
        ticker = field("Ticker").rstrip("®")
        if ticker not in STATE_STREET:
            continue
        try:
            day = datetime.strptime(field("As of**"), "%b %d %Y").date().isoformat()
        except ValueError:
            continue
        records.append({"symbol": ticker, "asOf": day, "name": field("Name"), "etfCompany": "State Street",
                        "nav": money(field("NAV")), "navCurrency": "USD", "trackingIndex": field("Primary Index"),
                        "assetsUnderManagement": money(field("Total Net Assets")),
                        "expenseRatio": percent(field("Gross Expense Ratio")), "expenseBasis": "Gross",
                        "distributionFrequency": field("Distribution Frequency"),
                        "indexDividendYieldPct": percent(field("Index Dividend Yield"))})
    return records


async def product(client, http, ticker):
    data = await client.request(http, "State Street", PRODUCTS, lambda body: product_rows(workbook_cells(body)),
                                encoding="xlsx", personal=True)
    if not data["rows"]:
        return data
    rows = [r for r in data["rows"] if r["symbol"] == ticker]
    return result(data["provider"], rows if len(rows) == 1 else [], fetched=data["fetched"], url=PRODUCTS)


def parse_ssga(body, ticker):
    cells = workbook_cells(body)
    header = next((i for i, r in cells.items() if r.get("E") == "Weight" and r.get("B") == "Ticker"), None)
    if cells[2].get("B") != ticker or header is None:
        return []
    day = datetime.strptime(cells[3]["B"], "As of %d-%b-%Y").date().isoformat()
    return fund_snapshot(day, [_holding(r.get("B"), r.get("A"), r.get("E"), r.get("F"))
                               for i, r in cells.items() if i > header], name=cells[1].get("B"))


def parse_nport(body, series):
    root = xml(body)
    if root.findtext(".//{*}seriesId") != series:
        return []
    holdings = []
    for entry in root.findall(".//{*}invstOrSec"):
        ticker = entry.find(".//{*}ticker")
        if ticker is not None:
            holdings.append(_holding(ticker.get("value"), entry.findtext("{*}name"), entry.findtext("{*}pctVal")))
    return fund_snapshot(root.findtext(".//{*}repPdDate"), holdings,
                         name=root.findtext(".//{*}seriesName"), assetsUnderManagement=number(root.findtext(".//{*}netAssets")))


async def nport(client, http, series, cik):
    """Query the official series feed. Verify both filer and fund ID in the report."""
    name = "SEC EDGAR · N-PORT"
    url = f"https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK={series}&type=NPORT-P&count=10&output=atom"

    def filings(body):
        ids = []
        for row in xml(body).findall("{*}entry"):
            accession = row.findtext(".//{*}accession-number")
            if accession and re.fullmatch(r"\d{10}-\d{2}-\d{6}", accession):
                ids.append({"accession": accession.replace("-", "")})
        return ids

    listing = await client.request(http, name, url, filings, encoding="xml", ttl=86400)
    if not listing["rows"]:
        return listing
    accession = listing["rows"][0]["accession"]
    report = f"https://www.sec.gov/Archives/edgar/data/{int(cik)}/{accession}/primary_doc.xml"
    return await client.request(http, name, report, lambda b: parse_nport(b, series), encoding="xml", ttl=86400)


def parse_invesco(data):
    if data["cusip"] != "QQQ":
        return []
    return fund_snapshot(data["effectiveDate"],
                         [_holding(r.get("ticker"), r.get("issuerName"), r.get("percentageOfTotalNetAssets"))
                          for r in data["holdings"] if r.get("securityTypeCode") not in ("CASH", "CUR")])


def parse_ishares(body, symbol):
    reader = csv.reader(io.StringIO(body.decode("utf-8-sig")))
    name = next(reader)[0]
    if ("Russell 2000" if symbol == "IWM" else "Total U.S. Stock Market") not in name:
        return []
    metadata = {}
    for row in reader:
        if row and row[0] == "Ticker":
            headings = row
            break
        if len(row) >= 2:
            metadata[row[0]] = row[1]
    else:
        return []
    day = datetime.strptime(metadata["Fund Holdings as of"], "%b %d, %Y").date().isoformat()
    holdings = []
    for values in reader:
        record = dict(zip(headings, values))
        if record.get("Asset Class") != "Equity":
            continue
        holdings.append(_holding(record["Ticker"], record["Name"], record["Weight (%)"], record["Sector"]))
    return fund_snapshot(day, holdings, name=name,
                         sharesOutstanding=number(metadata.get("Shares Outstanding", "").replace(",", "")))


async def issuer(client, http, ticker):
    if ticker in STATE_STREET:
        url = "https://www.ssga.com/library-content/products/fund-data/etfs/us/holdings-daily-us-en-" + ticker.lower() + ".xlsx"
        return await client.request(http, "State Street", url, lambda b: parse_ssga(b, ticker),
                                    encoding="xlsx", personal=True)
    if ticker == "SMH":
        return await nport(client, http, "S000034411", 1137360)
    if ticker == "QQQ":
        return await client.request(http, "Invesco", QQQ, parse_invesco, personal=True)
    if ticker in ("IWM", "ITOT"):
        return await client.request(http, "iShares", IWM if ticker == "IWM" else ITOT,
                                    lambda body: parse_ishares(body, ticker), encoding="csv", personal=True)
    return result("Fund issuer", status="unavailable", url=FUND_INFO.get(ticker, (None,) * 3)[2])


def classified(snapshot, universe=None):
    """Classify weights only. Never use the reference fund's prices or weights."""
    lookup = {}
    if universe and universe["asOf"] == snapshot["asOf"]:
        lookup = {row["asset"]: row["sector"] for row in universe["holdings"]}
    weights = defaultdict(float)
    for record in snapshot["holdings"]:
        sector = record["sector"] or lookup.get(record["asset"])
        if sector:
            weights[sector] += record["weightPercentage"]
    return [{"sector": key, "weightPercentage": weight, "asOf": snapshot["asOf"]}
            for key, weight in sorted(weights.items(), key=lambda pair: -pair[1])]


async def fund_data(licensed, http, symbol, resource):
    if resource == "fund" and symbol in STATE_STREET:
        source = await product(licensed.public, http, symbol)
    else:
        source = await issuer(licensed.public, http, symbol)
    current = next(iter(source["rows"]), {})
    name = source["provider"]
    provenance = {"fetched": source["fetched"], "url": source["sourceUrl"]}
    if resource == "fund":
        company, index, link = FUND_INFO.get(symbol, ("State Street" if symbol in STATE_STREET else None, None, None))
        info = {"name": current.get("name"), "etfCompany": company, "trackingIndex": current.get("trackingIndex") or index,
                "url": link or source["sourceUrl"], "asOf": current.get("asOf"),
                "sharesOutstanding": current.get("sharesOutstanding"),
                "assetsUnderManagement": current.get("assetsUnderManagement")}
        for field in ("nav", "navCurrency", "expenseRatio", "expenseBasis", "distributionFrequency"):
            if current.get(field) is not None:
                info[field] = current[field]
        if licensed.enabled("FMP") or licensed.enabled("FINNHUB"):
            profile = await licensed.get(http, symbol, resource)
            if profile["rows"]:
                data = profile["rows"][0]
                if current and symbol in STATE_STREET:
                    # Keep issuer values and their reporting date together.
                    for field in ("description", "website", "image", "logo"):
                        if data.get(field):
                            info[field] = data[field]
                    return result(name, [info], **provenance, profileProvider=profile["provider"])
                return {**profile, "rows": [{**info, **{k: v for k, v in data.items() if v is not None}}]}
            if not company and not current:
                return profile
        if company or current:
            return result(name if current else company, [info], **provenance, issues=[] if current else [
                {"provider": name, "status": source["status"]}])
    if resource == "holdings" and current:
        rows = [{**holding, "asOf": current["asOf"]} for holding in current["holdings"][:25]]
        return result(name, rows, **provenance)
    if resource == "sectors" and current:
        weights = classified(current)
        if weights:
            return result(name, weights, **provenance)
        if licensed.enabled("FINNHUB") or licensed.enabled("FMP"):
            disclosed = await licensed.get(http, symbol, resource)
            if disclosed["rows"]:
                return disclosed
        mapping = await issuer(licensed.public, http, "ITOT")
        weights = classified(current, next(iter(mapping["rows"]), None))
        if weights:
            return result(name + " / iShares", weights, **provenance, classified=True,
                          classificationUrl=ITOT, coverage=sum(r["weightPercentage"] for r in weights))
        return result(name + " / iShares", status="unavailable", **provenance)
    if not current and (licensed.enabled("FINNHUB") or licensed.enabled("FMP")):
        authorized = await licensed.get(http, symbol, resource)
        return authorized if authorized["rows"] else combined([source, authorized])
    return source


async def index_data(licensed, http, symbol):
    """Keep actual composition and ETF look-through in different, tagged datasets."""
    proxy = {"^GSPC": "SPY", "^NDX": "QQQ", "^DJI": "DIA", "^RUT": "IWM"}.get(symbol)
    if not proxy:
        return result("Index provider", status="unavailable")
    holdings, sectors = await asyncio.gather(*(fund_data(licensed, http, proxy, key) for key in ("holdings", "sectors")))
    parts = [holdings, sectors]
    rows = []
    for part, section in zip(parts, ("holdings", "sectors")):
        rows.extend({**r, "section": section, "proxy": True, "proxySymbol": proxy,
                     "url": part.get("sourceUrl"), "classified": bool(part.get("classified")),
                     "coverage": part.get("coverage")} for r in part["rows"])
    return {**combined(parts, rows), "proxy": True, "proxySymbol": proxy, "indexSymbol": symbol}
