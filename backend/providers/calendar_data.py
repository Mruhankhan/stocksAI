"""Official release schedules, dated corporate actions and licensed comparisons."""
import asyncio
import calendar
import os
import re
from datetime import date, datetime, timezone
from urllib.parse import urlencode

from .base import NEW_YORK, ProviderError
from .edgar import edgar
from .feeds import FED, ISSUERS, feed, plain
from .sources import combined, number, result, web_link
from .yahoo import YahooProvider

BOARD = "https://www.federalreserve.gov"
FOMC = BOARD + "/monetarypolicy/fomccalendars.htm"
NY_CALENDAR = "https://www.newyorkfed.org/research/calendars/nationalecon_cal.html"
BEA = "https://www.bea.gov/news/schedule/ics/online-calendar-subscription.ics"
BLS = "https://www.bls.gov/schedule/news_release/bls.ics"
AUCTIONS = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/od/auctions_query"
MACRO = [
    (r"\b(fomc|fed interest rate|federal funds rate)\b", "Monetary policy", "Rates", "High"),
    (r"\b(consumer price index|cpi)\b", "CPI & core CPI", "Inflation", "High"),
    (r"\b(producer price index|ppi)\b", "PPI", "Inflation", "High"),
    (r"\b(personal income|personal consumption|pce)\b", "PCE & personal income", "Inflation", "High"),
    (r"\b(employment situation|nonfarm|non-farm|unemployment rate)\b", "Nonfarm payrolls & unemployment", "Labor", "High"),
    (r"\b(initial claims|jobless claims)\b", "Jobless claims", "Labor", "Medium"),
    (r"\b(gross domestic product|gdp)\b", "GDP", "Growth", "High"),
    (r"\b(retail sales|monthly sales for retail)\b", "Retail sales", "Growth", "Medium"),
    (r"\bism (services|non-manufacturing)", "ISM services", "Growth", "Medium"),
    (r"\bism manufacturing", "ISM manufacturing", "Growth", "Medium"),
    (r"\bauction\b", "Treasury auction", "Rates", "Medium"),
]


def macro_event(title, when, url, **details):
    for pattern, name, impact, importance in MACRO:
        if not re.search(pattern, title, re.I):
            continue
        if isinstance(when, datetime):
            if not when.tzinfo:
                when = when.replace(tzinfo=NEW_YORK)
            when = when.astimezone(NEW_YORK)
        return {"date": when.date().isoformat() if isinstance(when, datetime) else when.isoformat(),
                "time": when.isoformat() if isinstance(when, datetime) else None,
                "zone": "America/New_York", "country": "US", "type": "Economic", "impact": impact,
                "name": title if name in ("Monetary policy", "Treasury auction") else name,
                "description": title, "url": url, "importance": importance, "importanceSource": "StocksAI category",
                "related": ["US equities", "USD", "Treasuries"], **details}
    return None


def calendar_ics(body, link):
    data = re.sub(r"\r?\n[ \t]", "", body.decode("utf-8-sig"))
    if "BEGIN:VCALENDAR" not in data:
        raise ValueError("Invalid calendar")
    rows = []
    for event in data.split("BEGIN:VEVENT")[1:]:
        fields = {}
        for line in event.split("END:VEVENT")[0].splitlines():
            key, _, value = line.partition(":")
            fields[key.split(";")[0]] = value.replace(r"\,", ",")
        if not fields.get("DTSTART") or fields.get("STATUS") == "CANCELLED":
            continue
        stamp = fields["DTSTART"]
        when = datetime.fromisoformat(stamp) if "T" in stamp else date.fromisoformat(stamp)
        row = macro_event(fields.get("SUMMARY", ""), when, web_link(fields.get("URL")) or link)
        if row:
            rows.append(row)
    return rows


def new_york_calendar(body):
    """Only the public schedule's release labels, ET times and source links."""
    page = body.decode("utf-8")
    month = re.search(r'align="center">([A-Z][a-z]+ 20\d\d)</div>', page)
    start = datetime.strptime(month.group(1), "%B %Y")
    rows = []
    for day, releases in re.findall(r"<div>(\d{1,2})\s*<br[^>]*><br[^>]*><span[^>]*>(.*?)</span>", page, re.S):
        for link, label, hour, minute in re.findall(
                r'<a [^>]*href="([^"]+)"[^>]*>([^<]+)</a>(?:<[^>]+>|\s)*\((\d{1,2}):(\d{2})\)', releases):
            when = start.replace(day=int(day), hour=int(hour), minute=int(minute))
            row = macro_event(plain(label), when, web_link(link) or NY_CALENDAR, schedule=NY_CALENDAR)
            if row:
                rows.append(row)
    return rows


def fed_calendar(data):
    rows = []
    for item in data["events"]:
        if item.get("type") != "FOMC" or not str(item.get("days", "")).isnumeric():
            continue
        when = date.fromisoformat(f"{item['month']}-{int(item['days']):02}")
        if item.get("time"):
            stamp = item["time"].replace(".", "").upper()
            try:
                when = datetime.combine(when, datetime.strptime(stamp, "%I:%M %p").time())
            except ValueError:
                pass
        row = macro_event(item["title"], when, FOMC)
        if row:
            rows.append(row)
    return rows


def fed_meetings(body):
    page = body.decode("utf8")
    sections = re.split(r"(20\d\d) FOMC Meetings", page)
    rows = []
    for year, content in zip(sections[1::2], sections[2::2]):
        for month, days in re.findall(r'fomc-meeting__month[^>]*>\s*<strong>([^<]+)</strong>.*?'
                                      r'fomc-meeting__date[^>]*>([^<]+)', content, re.S):
            name = month.split("/")[-1].strip()[:3]
            numbers = re.findall(r"\d+", days)
            if not numbers or name not in calendar.month_abbr:
                continue
            when = date(int(year), list(calendar.month_abbr).index(name), int(numbers[-1]))
            rows.append(macro_event("FOMC Meeting", when, FOMC, description=plain(month + " " + days)))
    return rows


def treasury(data):
    rows = []
    for entry in data["data"]:
        when = date.fromisoformat(entry["auction_date"])
        if entry.get("closing_time_comp") not in (None, "null", ""):
            when = datetime.combine(when, datetime.strptime(entry["closing_time_comp"], "%I:%M %p").time())
        category = f"{entry['security_term']} {entry['security_type']}"
        name = "Treasury auction · " + category
        rate = number(entry.get("high_yield"))
        rows.append(macro_event(name, when, "https://fiscaldata.treasury.gov/datasets/treasury-securities-auctions-data/",
                                actual=None if rate is None else f"{rate:g}% high yield", cusip=entry["cusip"],
                                reportedDate=entry.get("record_date")))
    return rows


def licensed_calendar(data):
    rows = []
    for entry in data["rows"]:
        if entry.get("country") != "US" or not entry.get("date"):
            continue
        # FMP's economic calendar timestamps are UTC.
        stamp = datetime.fromisoformat(entry["date"])
        if not stamp.tzinfo:
            stamp = stamp.replace(tzinfo=timezone.utc)
        title = entry.get("event") or ""
        row = macro_event(title, stamp, "https://financialmodelingprep.com/economic-calendar",
                          previous=entry.get("previous"), forecast=entry.get("forecast"), actual=entry.get("actual"),
                          unit=entry.get("unit"), estimates=["forecast"] if entry.get("forecast") is not None else [])
        if row:
            row["name"] = title
            rows.append(row)
    return result(data["provider"], rows, fetched=data["fetched"], status=data["status"] if not data["rows"] else None)


SERIES = {
    "CUSR0000SA0": ("CPI", "MoM"),
    "CUSR0000SA0L1E": ("Core CPI", "MoM"),
    "WPSFD4": ("PPI · final demand", "MoM"),
    "CES0000000001": ("Nonfarm payrolls", "thousand"),
    "LNS14000000": ("Unemployment rate", "percent"),
}


def bls_readings(data):
    if data["status"] != "REQUEST_SUCCEEDED":
        raise ValueError("BLS request unsuccessful")
    rows = []
    for series in data["Results"]["series"]:
        key = series["seriesID"]
        if key not in SERIES:
            continue
        label, unit = SERIES[key]
        values = {}
        for obs in series["data"]:
            if re.fullmatch(r"M(0[1-9]|1[0-2])", obs["period"]) and number(obs["value"]) is not None:
                values[int(obs["year"]) * 12 + int(obs["period"][1:]) - 1] = number(obs["value"])
        if not values:
            continue

        def value(month):
            current, prior = values.get(month), values.get(month - 1)
            if unit == "percent" or current is None:
                return current
            if prior is None:
                return None
            if unit == "thousand":
                return round(current - prior, 3)
            return round((current / prior - 1) * 100, 3) if prior else None

        last = max(values)
        year, month = divmod(last, 12)
        rows.append({"name": label, "unit": unit, "actual": value(last), "previous": value(last-1),
                     "series": key, "asOf": f"{year}-{month+1:02}", "url": "https://data.bls.gov/timeseries/" + key})
    return rows


async def readings(client, http):
    # One batch under the keyless v1 limits. Reporting months are distinct
    # from release dates and can include revisions after the initial release.
    return await client.request(http, "BLS", "https://api.bls.gov/publicAPI/v1/timeseries/data/",
                                bls_readings, post={"seriesid": list(SERIES)}, ttl=21600,
                                source="https://www.bls.gov/developers/api_signature.htm")


async def economic(licensed, http):
    client = licensed.public
    def get(name, url, parser, encoding="json", link=None):
        return client.request(http, name, url, parser, ttl=14400, encoding=encoding, source=link)

    requests = [
        get("Federal Reserve", BOARD + "/json/calendar.json", fed_calendar, link=FOMC),
        get("Federal Reserve", FOMC, fed_meetings, "html"),
        get("New York Fed", NY_CALENDAR, new_york_calendar, "html"),
        get("BEA", BEA, lambda body: calendar_ics(body, "https://www.bea.gov/news/schedule"), "ics"),
        get("BLS", BLS, lambda body: calendar_ics(body, "https://www.bls.gov/schedule/"), "ics"),
        get("US Treasury", AUCTIONS + "?" + urlencode({"sort": "-auction_date", "page[size]": 100}), treasury),
        feed(client, http, FED),
    ]
    if licensed.enabled("FMP"):
        requests.append(licensed.get(http, "", "macro"))
    parts = list(await asyncio.gather(*requests))
    if len(parts) > 7:
        parts[-1] = licensed_calendar(parts[-1])
    releases = parts[6]
    statements = [macro_event("FOMC statement", datetime.fromisoformat(r["published"]), r["url"])
                  for r in releases["rows"] if "FOMC statement" in r["title"]]
    parts[6] = result(releases["provider"], statements, fetched=releases["fetched"],
                      status=releases["status"] if not releases["rows"] else None)
    events = {}
    for part in parts:
        for item in part["rows"]:
            key = item["date"], item["name"].strip().casefold(), item.get("cusip")
            if key not in events or (item.get("time") and not events[key].get("time")) or any(
                    item.get(k) is not None and events[key].get(k) is None for k in ("forecast", "actual")):
                events[key] = item
    return combined(parts, sorted(events.values(), key=lambda r: r["date"]))


async def archive(client, http, symbol):
    async def fetch():
        if os.getenv("VERCEL") and os.getenv("INSTRUMENT_DISPLAY_LICENSED") != "1":
            return result("Yahoo Finance", status="restricted")
        try:
            provider = YahooProvider({"http": http})
            data = await asyncio.wait_for(provider.archive(symbol), timeout=14)
            return result("Yahoo Finance", [data], url=f"https://finance.yahoo.com/quote/{symbol}/history/")
        except ProviderError as error:
            status = {"rate_limit": "rate_limited", "unauthorized": "restricted"}.get(error.kind, "unavailable")
        except TimeoutError:
            status = "timeout"
        except (ValueError, TypeError, IndexError, KeyError):
            status = "unavailable"
        return result("Yahoo Finance", status=status)
    return await client.cache.load(("archive", symbol), 3600, fetch)


def issuer_event(title):
    for label, pattern in (
        ("Earnings", r"(quarter|fiscal|financial).*results|earnings"),
        ("Shareholder meeting", r"(annual|shareholder|stockholder).*meeting"),
        ("IPO", r"initial public offering|\bIPO\b"),
        ("Dividend announcement", r"\bdividend"),
        ("Stock split", r"\bstock split"),
    ):
        if re.search(pattern, title, re.I):
            return label
    return None


async def corporate(licensed, http, symbol, asset):
    client = licensed.public
    jobs = {"actions": archive(client, http, symbol)}
    if asset == "stock":
        jobs["edgar"] = edgar(client, http, symbol)
        if symbol in ISSUERS:
            jobs["issuer"] = feed(client, http, ISSUERS[symbol], symbol)
    if licensed.enabled("FMP") or licensed.enabled("FINNHUB"):
        for key in (("earnings", "dividends", "splits") if asset == "stock" else ("dividends", "splits")):
            jobs[key] = licensed.get(http, symbol, key)
        if asset == "stock" and licensed.enabled("FMP"):
            jobs["ipos"] = licensed.get(http, "", "ipos")
    parts = []
    for key, source in zip(jobs, await asyncio.gather(*jobs.values())):
        if not source["rows"]:
            parts.append(source)
            continue
        rows = []
        if key == "edgar":
            for entry in source["rows"][0]["filings"]:
                title = {"DEF 14A": "Proxy statement", "S-1": "Registration statement",
                         "424B4": "Final prospectus", "10-K": "Annual report", "10-Q": "Quarterly report"}.get(entry["form"])
                if "2.02" in entry["items"]:
                    title = "Earnings release filing"
                elif "5.07" in entry["items"]:
                    title = "Shareholder voting results"
                if title:
                    rows.append({"type": "Filing", "name": title, "description": entry["form"],
                                 "date": entry["date"], "time": entry["published"], "url": entry["url"]})
        elif key == "ipos":
            for entry in source["rows"]:
                if entry.get("symbol") == symbol.replace(".", "-") and entry.get("date"):
                    rows.append({"type": "IPO", "name": "IPO · " + (entry.get("actions") or "Calendar"),
                                 "description": entry.get("company"), "date": entry["date"],
                                 "estimate": entry["date"] > datetime.now(NEW_YORK).date().isoformat(),
                                 "url": "https://site.financialmodelingprep.com/developer/docs/stable/ipos-calendar"})
        elif key == "issuer":
            for entry in source["rows"]:
                kind = issuer_event(entry["title"])
                if kind:
                    rows.append({"type": "Announcement", "name": kind + " · announcement", "description": entry["title"],
                                 "date": entry["published"][:10], "time": entry["published"], "url": entry["url"]})
        else:
            actions = source["rows"][0]["actions"] if key == "actions" else source["rows"]
            for action in actions:
                kind = action.get("type") if key == "actions" else key
                day = action.get("exDate") or action.get("date")
                if not day:
                    continue
                info = {"date": day, "url": web_link(action.get("url")) or
                        ("https://finnhub.io/" if source["provider"] == "FINNHUB" else "https://financialmodelingprep.com/")}
                if kind == "dividends":
                    amount = action.get("amount", action.get("dividend"))
                    label = "distribution" if asset == "etf" else "dividend"
                    info.update(type="Distribution" if asset == "etf" else "Dividend", amount=amount, currency=action.get("currency"))
                    for field, text in (("paymentDate", " payment"), ("declarationDate", " announcement")):
                        if action.get(field):
                            rows.append({**info, "date": action[field], "name": label.title() + text})
                    rows.append({**info, "name": "Ex-" + label})
                elif kind == "splits":
                    rows.append({**info, "type": "Split", "name": "Stock split",
                                 "numerator": action.get("numerator", action.get("toFactor")),
                                 "denominator": action.get("denominator", action.get("fromFactor"))})
                elif kind == "earnings":
                    rows.append({**info, "type": "Earnings", "name": "Earnings", "actual": action.get("epsActual"),
                                 "forecast": action.get("epsEstimated", action.get("epsEstimate")),
                                 "revenueActual": action.get("revenueActual"),
                                 "revenueForecast": action.get("revenueEstimated", action.get("revenueEstimate")),
                                 "estimates": [label for label, fields in (
                                     ("forecast", ("epsEstimated", "epsEstimate")),
                                     ("revenueForecast", ("revenueEstimated", "revenueEstimate")))
                                     if any(action.get(k) is not None for k in fields)]})
        parts.append(result(source["provider"], [{**r, "related": [symbol]} for r in rows],
                            fetched=source["fetched"], status=None if rows else "empty"))
    distinct = {}
    for part in parts:
        for row in part["rows"]:
            distinct.setdefault((row["name"], row["date"]), row)
    return combined(parts, sorted(distinct.values(), key=lambda row: row["date"], reverse=True))
