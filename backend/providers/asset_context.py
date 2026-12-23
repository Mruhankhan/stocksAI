"""Non-corporate datasets. Never use these prices to replace a selected quote."""
import asyncio
import csv
import io
import os
import re
from datetime import date, timedelta
from urllib.parse import urlencode
from zipfile import ZipFile

from .base import is_plain_equity_symbol
from .funds import FUND_INFO, STATE_STREET
from .sources import combined, number, result

CONTRACTS = {"GC=F": "088691", "SI=F": "084691", "CL=F": "067651", "NG=F": "023651"}
CURRENCIES = {"EUR": "XM", "JPY": "JP", "USD": "US", "GBP": "GB"}
COINS = {"BTC-USD": "bitcoin", "ETH-USD": "ethereum"}


async def company_description(client, http, symbol, exchange):
    """One current exact exchange and ticker match. Never guess from a name."""
    market = {"NASDAQ": "Q82059", "NYSE": "Q13677"}.get((exchange or "").upper())
    if not market or not is_plain_equity_symbol(symbol):
        return result("Wikidata", status="unavailable")
    query = f"""SELECT DISTINCT ?company ?description ?countryLabel WHERE {{
      ?company p:P414 ?listing .
      ?listing ps:P414 wd:{market} ; pq:P249 "{symbol}" .
      FILTER NOT EXISTS {{ ?listing pq:P582 ?end }}
      FILTER NOT EXISTS {{ ?listing wikibase:rank wikibase:DeprecatedRank }}
      ?company schema:description ?description .
      FILTER(LANG(?description)="en")
      OPTIONAL {{ ?company wdt:P17 ?country . ?country rdfs:label ?countryLabel . FILTER(LANG(?countryLabel)="en") }}
    }} LIMIT 2"""

    def parse(data):
        matches = data["results"]["bindings"]
        if len(matches) != 1:
            return []
        match = matches[0]
        entity = match["company"]["value"].split("/")[-1]
        if not re.fullmatch(r"Q\d+", entity):
            return []
        return [{"symbol": symbol, "description": match["description"]["value"],
                 "country": match.get("countryLabel", {}).get("value"),
                 "url": "https://www.wikidata.org/wiki/" + entity}]

    url = "https://query.wikidata.org/sparql?" + urlencode({"query": query, "format": "json"})
    return await client.request(http, "Wikidata", url, parse, ttl=86400, source="https://www.wikidata.org/")


async def short_interest(client, http, symbol):
    if os.getenv("FINRA_ACCESS_ALLOWED") != "1":
        return result("FINRA", status="unconfigured")
    source = "https://www.finra.org/finra-data/browse-catalog/equity-short-interest/data"
    url = "https://api.finra.org/data/group/otcMarket/name/consolidatedShortInterest"
    filters = [{"compareType": "equal", "fieldName": "symbolCode", "fieldValue": symbol},
               {"compareType": "greater", "fieldName": "settlementDate",
                "fieldValue": str(date.today() - timedelta(days=90))}]

    def parse(data):
        rows = []
        for record in data:
            if record.get("symbolCode") != symbol:
                continue
            quantity = number(record.get("currentShortPositionQuantity"))
            if quantity is None or quantity < 0:
                continue
            rows.append({"symbol": symbol, "asOf": date.fromisoformat(record["settlementDate"]).isoformat(),
                         "shares": quantity, "daysToCover": number(record.get("daysToCoverQuantity"))})
        return sorted(rows, key=lambda row: row["asOf"], reverse=True)

    return await client.request(http, "FINRA", url, parse, personal=True, source=source,
                                post={"limit": 10, "compareFilters": filters})


def asset_type(symbol, hint=""):
    if not symbol:
        return "market"
    if symbol.startswith("^") or symbol == "DX-Y.NYB":
        return "index"
    if symbol.endswith("=X"):
        return "forex"
    if symbol.endswith("=F"):
        return "future"
    if symbol in COINS or hint == "crypto" or re.fullmatch(r"[A-Z0-9]{2,10}-(?:USD|EUR|USDT|BTC)", symbol):
        return "crypto"
    if symbol in STATE_STREET or symbol in FUND_INFO or hint == "etf":
        return "etf"
    if hint == "commodity":
        return hint
    return "stock" if is_plain_equity_symbol(symbol) else "other"


async def contract(client, http, symbol):
    code = CONTRACTS.get(symbol)
    provider = "CFTC"
    source = "https://publicreporting.cftc.gov/stories/s/Legacy-Futures/yjak-hhbj/"
    if not code:
        return result(provider, status="unavailable", url=source)
    params = urlencode({"cftc_contract_market_code": code, "$limit": 2, "$order": "report_date_as_yyyy_mm_dd DESC"})
    url = "https://publicreporting.cftc.gov/resource/6dca-aqww.json?" + params

    def parse(data):
        return [{"asOf": r["report_date_as_yyyy_mm_dd"][:10], "market": r["market_and_exchange_names"],
                 "units": r.get("contract_units"), "openInterest": number(r.get("open_interest_all")),
                 "code": code, "url": source} for r in data if r.get("cftc_contract_market_code") == code]
    return await client.request(http, provider, url, parse, source=source)


def policy_rates(body):
    """Read the two most recent daily observations for each supported currency."""
    rows = []
    with ZipFile(io.BytesIO(body)) as archive:
        name = "WS_CBPOL_csv_col.csv"
        if archive.getinfo(name).file_size > 12_000_000:
            raise ValueError("Oversized policy rate table")
        with io.TextIOWrapper(archive.open(name), encoding="utf-8-sig") as stream:
            records = csv.reader(stream)
            fields = next(records)
            freq, area, source = (fields.index(key) for key in ("FREQ", "REF_AREA", "SOURCE_REF"))
            # The published table interleaves monthly and daily date columns.
            days = [i for i, value in enumerate(fields) if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value)]
            days.sort(key=fields.__getitem__, reverse=True)
            for row in records:
                if not row or row[freq] != "D" or row[area] not in CURRENCIES.values():
                    continue
                code = row[area]
                currency = next(k for k, v in CURRENCIES.items() if v == code)
                count = 0
                for i in days:
                    if i >= len(row) or number(row[i]) is None:
                        continue
                    rows.append({"asOf": fields[i], "currency": currency, "rate": number(row[i]),
                                 "name": "Central bank policy rate", "source": row[source],
                                 "url": "https://data.bis.org/topics/CBPOL/BIS%2CWS_CBPOL%2C1.0/D." + code})
                    count += 1
                    if count == 2:
                        break
    return rows


async def currency_rates(client, http, symbol):
    pair = symbol.split("=")[0]
    if len(pair) == 3:
        pair = "USD" + pair
    codes = (pair[:3], pair[3:])
    url = "https://data.bis.org/static/bulk/WS_CBPOL_csv_col.zip"
    jobs = [client.request(http, "BIS", url, policy_rates, encoding="zip", source="https://data.bis.org/topics/CBPOL",
                           ttl=21600, personal=True)]
    if "USD" in codes:
        jobs.append(client.request(http, "New York Fed", "https://markets.newyorkfed.org/api/rates/unsecured/effr/last/2.json",
            lambda data: [{"asOf": r["effectiveDate"], "currency": "USD", "name": "Effective federal funds rate",
                           "rate": number(r["percentRate"]), "url": "https://www.newyorkfed.org/markets/reference-rates/effr"}
                          for r in data["refRates"] if r["type"] == "EFFR"]))
    parts = await asyncio.gather(*jobs)
    rates_by_currency = [r for part in parts for r in part["rows"] if r["currency"] in codes]
    return combined(parts, sorted(rates_by_currency, key=lambda r: r["asOf"], reverse=True))


async def crypto(client, http, symbol):
    coin = COINS.get(symbol)
    if not coin:
        return result("CoinGecko", status="unavailable")
    source = "https://www.coingecko.com/"
    url = "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=bitcoin,ethereum"

    def parse(data):
        return [{"id": row["id"], "name": row["name"], "asOf": row["last_updated"],
                 "marketCap": number(row.get("market_cap")), "rank": number(row.get("market_cap_rank")),
                 "volume": number(row.get("total_volume")), "circulating": number(row.get("circulating_supply")),
                 "supply": number(row.get("total_supply")), "maxSupply": number(row.get("max_supply")),
                 "url": source + "en/coins/" + row["id"]} for row in data if row.get("id") in COINS.values()]
    data = await client.request(http, "CoinGecko", url, parse, source=source, ttl=600, personal=True)
    return combined([data], [row for row in data["rows"] if row["id"] == coin])
