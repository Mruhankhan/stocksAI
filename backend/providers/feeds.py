"""Headline discovery via published feeds. No article scraping or generated copy."""
import asyncio
import html
import os
import re
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import quote, urlencode, urlsplit

from .base import yahoo_symbol
from .asset_context import contract
from .edgar import edgar
from .sources import combined, result, web_link, xml

ISSUERS = {
    "AAPL": ("Apple Newsroom", "https://www.apple.com/newsroom/rss-feed.rss"),
    "NVDA": ("NVIDIA Newsroom", "https://nvidianews.nvidia.com/releases.xml"),
    "AMD": ("AMD Investor Relations", "https://ir.amd.com/news-events/press-releases/rss"),
    "MRVL": ("Marvell Investor Relations", "https://investor.marvell.com/news-events/press-releases/rss"),
    "MU": ("Micron Investor Relations", "https://investors.micron.com/rss/pressrelease.aspx"),
    "ALAB": ("Astera Labs Investor Relations", "https://ir.asteralabs.com/rss/news-releases.xml"),
}
FED = ("Federal Reserve", "https://www.federalreserve.gov/feeds/press_monetary.xml")
EIA = ("U.S. EIA", "https://www.eia.gov/rss/todayinenergy.xml")
REGULATOR = ("SEC", "https://www.sec.gov/news/pressreleases.rss")
COIN = ("CoinDesk", "https://www.coindesk.com/arc/outboundfeeds/rss/")
MARKETS = ("CNBC Markets", "https://www.cnbc.com/id/100003114/device/rss/rss.html")
TECH = ("CNBC Tech", "https://www.cnbc.com/id/19854910/device/rss/rss.html")
ECONOMY = ("CNBC Economy", "https://www.cnbc.com/id/20910258/device/rss/rss.html")
TOPICS = {
    "equities": "S&P 500", "technology": "technology", "ai": "artificial intelligence",
    "chips": "semiconductor", "fed": "Federal Reserve", "inflation": "inflation",
    "rates": "interest rates", "treasury": "Treasury", "commodities": "commodities",
    "energy": "oil", "crypto": "crypto",
}
KEYWORDS = {
    "^GSPC": "S&P 500", "^NDX": "Nasdaq 100", "^DJI": "Dow Jones", "^RUT": "Russell 2000",
    "^VIX": "CBOE volatility", "GC=F": "gold", "SI=F": "silver", "CL=F": "oil",
    "NG=F": "natural gas", "DX-Y.NYB": "US dollar index", "EURUSD=X": "euro",
    "JPY=X": "yen", "GBPUSD=X": "sterling", "BTC-USD": "bitcoin", "ETH-USD": "ethereum",
    "SMH": "semiconductors", "XLY": "consumer discretionary", "XLK": "technology stocks",
}
CATEGORIES = [
    ("Breaking", r"\bbreaking\b"),
    ("Earnings", r"\b(earnings|quarterly results|eps|fiscal (year|quarter)|10-[kq]|reports .*results)\b"),
    ("M&A", r"\b(takeover|acqui\w+|merge[rs]?|buyout)\b"),
    ("Analyst updates", r"\b(analysts?|price target|upgrades?|downgrades?|ratings?)\b"),
    ("Regulation", r"\b(sec|lawsuit|regulat\w*|antitrust|8-k|doj|ftc|filing)\b"),
    ("Macroeconomics", r"\b(fomc|fed|federal reserve|economy|inflation|treasur\w+|rates|gdp|payrolls?|cpi)\b"),
    ("Industry", r"\b(industry|sector|commodities|chips|technology|energy|oil|semiconductor\w*)\b"),
]


def plain(text):
    return " ".join(html.unescape(re.sub(r"<[^>]*>", " ", str(text or ""))).split())


def timestamp(raw):
    try:
        if isinstance(raw, (int, float)):
            value = datetime.fromtimestamp(raw, timezone.utc)
        elif raw and raw[:4].isdigit():
            value = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        else:
            value = parsedate_to_datetime(raw)
        # Do not assume UTC for a provider that only reports a local date.
        return value.astimezone(timezone.utc).isoformat() if value.tzinfo else value.date().isoformat()
    except (ValueError, TypeError, IndexError, OverflowError, AttributeError, OSError):
        return None


def article(title, url, published, publisher, *, summary=None, ticker=None, category=None, image=None):
    title = plain(title)
    published = timestamp(published)
    if not title or not published or not web_link(url):
        return None
    section = category or next((name for name, pattern in CATEGORIES if re.search(pattern, title, re.I)),
                               "Company news" if ticker else "Industry")
    description = plain(summary)
    # Bound excerpts even if a feed includes full HTML in its description.
    excerpt = " ".join(description.split()[:22])
    return {"title": title[:450], "url": url, "published": published, "publisher": plain(publisher),
            "category": section, "ticker": ticker, "image": web_link(image),
            "summary": (excerpt + ("…" if len(excerpt) < len(description) else ""))
            if excerpt and not title.startswith(excerpt) else None}


def parse_feed(body, name, ticker=None):
    root = xml(body)
    if root.tag.split("}")[-1].lower() not in ("rss", "feed", "rdf"):
        raise ValueError("Unrecognized feed")
    items = root.findall(".//{*}item") + root.findall(".//{*}entry")
    output = []
    for item in items[:65]:
        def field(key):
            return item.findtext("{*}" + key)
        href = next((n.get("href") or n.text for n in item.findall("{*}link")
                     if n.get("rel", "alternate") == "alternate"), None)
        row = article(field("title"), href,
                      field("pubDate") or field("published") or field("updated") or field("date"),
                      field("source") or name, ticker=ticker,
                      summary=(field("description") or field("summary")) if name != "Google News" else None,
                      category="Regulation" if name == "SEC" else "Macroeconomics" if name == FED[0] else None)
        if row:
            # Ticker feeds can include broad market and peer coverage.
            if name == "Yahoo Finance" and ticker:
                row["feedOnly"] = True
                if row["category"] == "Company news":
                    row["category"] = "Industry"
            output.append(row)
    if items and not output:
        raise ValueError("No valid dated links")
    return output


async def feed(client, http, source, ticker=None, refresh=False):
    name, url = source
    personal = source not in (FED, EIA, REGULATOR)
    return await client.request(http, name, url, lambda body: parse_feed(body, name, ticker),
                                encoding="xml", ttl=300, refresh=refresh, personal=personal, empty=True)


async def search(client, http, query, refresh=False):
    params = urlencode({"q": query, "quotesCount": 3, "newsCount": 12, "lang": "en-US", "region": "US"})
    url = "https://query1.finance.yahoo.com/v1/finance/search?" + params

    def parse(data):
        quotes = data["quotes"]
        news = []
        for item in data.get("news", []):
            row = article(item.get("title"), item.get("link"), item.get("providerPublishTime"), item.get("publisher"))
            if row:
                row["related"] = item.get("relatedTickers") or []
                news.append(row)
        return [{"matches": quotes, "articles": news}] if quotes or news else []
    return await client.request(http, "Yahoo Finance", url, parse, ttl=300, personal=True, refresh=refresh)


async def identity(client, http, symbol):
    ticker = yahoo_symbol(symbol)
    raw = await search(client, http, ticker)
    for item in raw["rows"]:
        for row in item["matches"]:
            if row.get("symbol") == ticker:
                return result(raw["provider"], [{"symbol": symbol, "companyName": row.get("longname") or row.get("shortname"),
                                                "sector": row.get("sector"), "industry": row.get("industry"),
                                                "exchange": row.get("exchDisp"), "quoteType": row.get("quoteType"),
                                                "isEtf": row.get("quoteType") == "ETF"}], fetched=raw["fetched"])
    return result(raw["provider"], status=raw["status"] if not raw["rows"] else "unavailable")


async def filing_news(client, http, symbol):
    filings = await edgar(client, http, symbol)
    if not filings["rows"]:
        return filings
    info = filings["rows"][0]
    rows = []
    for filing in info["filings"]:
        if filing["form"] in ("4", "4/A"):
            continue
        row = article(info["companyName"] + " · Form " + filing["form"], filing["url"],
                      filing["published"] or filing["date"], filings["provider"], ticker=symbol,
                      summary=filing["description"], category="Earnings" if "2.02" in filing["items"] else "Regulation")
        if row:
            row["filing"] = True
            rows.append(row)
    return result(filings["provider"], rows[:12], fetched=filings["fetched"], status=None if rows else "empty")


async def related_search(client, http, query, symbol, refresh):
    found = await search(client, http, query, refresh)
    if not found["rows"]:
        return found
    rows = found["rows"][0]["articles"]
    matched = []
    for row in rows:
        direct = bool(symbol and yahoo_symbol(symbol) in row["related"])
        secondary = direct and row["related"][0] != yahoo_symbol(symbol)
        category = row["category"]
        if direct and not secondary and symbol in ISSUERS and category == "Industry" and not any(
                re.search(pattern, row["title"], re.I) for _, pattern in CATEGORIES):
            category = "Company news"
        matched.append({**row, "ticker": symbol if direct else None, "topic": query, "category": category,
                        "relatedOnly": secondary})
    return result(found["provider"], matched, fetched=found["fetched"], status=None if rows else "empty")


async def authorized_news(licensed, http, symbol):
    source = await licensed.get(http, symbol, "news")
    if not source["rows"]:
        return source
    rows = []
    for item in source["rows"]:
        row = article(item.get("headline") or item.get("title"), item.get("url"),
                      item.get("datetime") or item.get("publishedDate"),
                      item.get("source") or item.get("publisher") or item.get("site") or source["provider"],
                      summary=item.get("summary") or item.get("text"), ticker=symbol,
                      image=item.get("image") if os.getenv("NEWS_IMAGES_LICENSED") == "1" else None)
        if row:
            rows.append(row)
    return result(source["provider"], rows, fetched=source["fetched"])


METALS = {"GC=F": "gold", "SI=F": "silver"}
COMPANIES = {"AAPL": "Apple", "NVDA": "Nvidia", "AMD": "AMD", "MSFT": "Microsoft",
             "AMZN": "Amazon", "GOOG": "Google", "GOOGL": "Google", "TSLA": "Tesla",
             "MU": "Micron", "MRVL": "Marvell", "ALAB": "Astera Labs", "INTC": "Intel"}
PUBLISHERS = {"reuters.com", "apnews.com", "bloomberg.com", "ft.com", "wsj.com", "cnbc.com",
              "arstechnica.com", "techcrunch.com", "theverge.com", "macrumors.com",
              "appleinsider.com", "wired.com", "bbc.com", "9to5mac.com", "tomshardware.com"}


async def shared_links(client, http, symbol):
    company = COMPANIES[symbol]
    url = "https://hn.algolia.com/api/v1/search_by_date?" + urlencode({
        "query": company, "tags": "story", "hitsPerPage": 60, "restrictSearchableAttributes": "title"})

    def parse(payload):
        rows = []
        for item in payload["hits"]:
            href = web_link(item.get("url"))
            domain = urlsplit(href).hostname.removeprefix("www.") if href else None
            title = plain(item.get("title"))
            if domain not in PUBLISHERS or not re.search(rf"\b{re.escape(company)}\b", title, re.I):
                continue
            if re.match(r"(show|ask|launch) hn:", title, re.I):
                continue
            row = article(title, href, item.get("created_at"), domain, ticker=symbol)
            if row:
                rows.append({**row, "shared": True, "relatedOnly": True})
        return rows

    return await client.request(http, "Hacker News via Algolia", url, parse, ttl=900, empty=True)


async def indexed_news(client, http, symbol, asset):
    metal = METALS.get(symbol)
    term = metal or COMPANIES.get(symbol) or KEYWORDS.get(symbol, symbol)
    if metal:
        query = f'("{metal} futures" OR "{metal} prices" OR "{metal} bullion")'
    elif asset in ("stock", "etf"):
        query = f'("{term}" AND (stock OR shares OR earnings OR ETF))'
    else:
        query = f'"{term}"'
    query += " sourcelang:english"
    url = "https://api.gdeltproject.org/api/v2/doc/doc?" + urlencode({
        "query": query, "mode": "artlist", "format": "json", "maxrecords": 30,
        "timespan": "3d", "sort": "datedesc"})

    def parse(payload):
        rows = []
        for item in payload["articles"]:
            title = plain(item.get("title"))
            if not re.search(rf"(?<!\w){re.escape(term)}(?!\w)", title, re.I):
                continue
            row = article(title, item.get("url"), item.get("seendate"), item.get("domain"),
                          ticker=symbol, category=None if asset=="stock" else "Industry")
            if row:
                rows.append({**row, "topic": term, "ticker": symbol, "relatedOnly": True,
                             "indexed": True})
        return rows

    return await client.request(http, "GDELT Project", url, parse, ttl=900, empty=True,
                                source="https://www.gdeltproject.org/")


async def metal_fallback(client, http, symbol, refresh):
    # Keep the report date and indexing time distinct from publication dates.
    coverage, report, policy = await asyncio.gather(
        indexed_news(client, http, symbol, "future"), contract(client, http, symbol),
        feed(client, http, FED, refresh=refresh))
    if coverage["rows"]:
        return [coverage]
    reports = []
    for item in report["rows"]:
        row = article(item["market"], item["url"], item["asOf"], "CFTC",
                      ticker=symbol, category="Industry")
        if row:
            reports.append({**item, **row, "report": True})
    return [coverage, {**report, "rows": reports},
            {**policy, "rows": [{**r, "topic": "Monetary policy"} for r in policy["rows"][:4]]}]


def dedupe(rows):
    seen = set()
    unique = []
    for row in rows:
        url = urlsplit(row["url"])
        path = url.netloc + url.path.rstrip("/")
        if row.get("report"):
            path += row["published"]
        if not url.path or url.path.endswith((".php", ".aspx")):
            path += "?" + url.query
        headline = re.sub(r"[\W_]+", "", row["title"].casefold()) + row["published"][:10]
        if path in seen or headline in seen:
            continue
        seen.update((path, headline))
        unique.append(row)
    return sorted(unique, key=lambda row: row["published"], reverse=True)


async def headlines(licensed, http, symbol, asset, topic, refresh):
    client = licensed.public
    jobs = []
    query = TOPICS.get(topic, "")
    if symbol:
        ticker = yahoo_symbol(symbol)
        query = KEYWORDS.get(symbol, ticker)
        url = "https://feeds.finance.yahoo.com/rss/2.0/headline?" + urlencode({"s": ticker, "region": "US", "lang": "en-US"})
        jobs.append(related_search(client, http, ticker, symbol, refresh))
        jobs.append(feed(client, http, ("Yahoo Finance", url), symbol, refresh))
        if symbol in ISSUERS:
            jobs.append(feed(client, http, ISSUERS[symbol], symbol, refresh))
        if asset == "stock":
            profile = await identity(client, http, symbol)
            company = next(iter(profile["rows"]), {})
            query = company.get("companyName") or query
            for term in {company.get("industry"), company.get("sector")} - {None, ""}:
                jobs.append(related_search(client, http, term, symbol, refresh))
            jobs.append(filing_news(client, http, symbol))
        if asset == "etf":
            # Preserve the existing fund's largest-holding coverage, labeled
            # with the actual equity ticker. Do not treat it as fund news.
            holdings = await licensed.dataset(http, symbol, "holdings", asset="etf")
            if holdings["rows"]:
                top = holdings["rows"][0].get("asset") or holdings["rows"][0].get("symbol")
                if top and top != symbol and re.fullmatch(r"[A-Z0-9.-]{1,12}", top):
                    jobs.append(related_search(client, http, top, top, refresh))
        if asset in ("stock", "etf") and (licensed.enabled("FINNHUB") or licensed.enabled("FMP")):
            jobs.append(authorized_news(licensed, http, symbol))
    elif not topic:
        jobs.extend(feed(client, http, source, refresh=refresh) for source in (MARKETS, FED, EIA, REGULATOR, COIN))
    if topic == "equities":
        jobs.append(feed(client, http, MARKETS, refresh=refresh))
    if topic == "technology":
        jobs.append(feed(client, http, TECH, refresh=refresh))
    if topic in ("inflation", "rates", "treasury"):
        jobs.append(feed(client, http, ECONOMY, refresh=refresh))
    if topic in ("fed", "rates", "inflation", "treasury") or asset == "forex":
        jobs.append(feed(client, http, FED, refresh=refresh))
    if topic in ("commodities", "energy") or symbol in ("CL=F", "NG=F"):
        jobs.append(feed(client, http, EIA, refresh=refresh))
    if topic == "crypto" or asset == "crypto":
        jobs.append(feed(client, http, COIN, refresh=refresh))
    if query and (not symbol or query != yahoo_symbol(symbol)):
        jobs.append(related_search(client, http, query, symbol, refresh))
    if os.getenv("GOOGLE_NEWS_RSS_ALLOWED") == "1":
        url = "https://news.google.com/rss/search?q=" + quote(query or "US stock market") + "&hl=en-US&gl=US&ceid=US:en"
        jobs.append(feed(client, http, ("Google News", url), refresh=refresh))
    parts = await asyncio.gather(*jobs)
    needs_news = symbol and not any(row for part in parts for row in part["rows"]
                                     if not row.get("filing") and row["provider"] not in (FED[0], EIA[0]))
    fallback = needs_news and symbol in METALS
    if fallback:
        parts.extend(await metal_fallback(client, http, symbol, refresh))
    elif needs_news:
        if symbol in COMPANIES:
            parts.append(await shared_links(client, http, symbol))
        if not any(r.get("shared") for p in parts for r in p["rows"]):
            parts.append(await indexed_news(client, http, symbol, asset))
    data = combined(parts, dedupe([row for part in parts for row in part["rows"]])[:180])
    if fallback:
        data["metal"] = METALS[symbol]
        data["contextOnly"] = not any(row.get("indexed") for row in data["rows"])
    return data
