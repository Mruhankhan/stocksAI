"""Small synthetic protocol fixtures only. Live data is tested in the Chrome suite."""
import asyncio
import io
import json
import os
from unittest import IsolatedAsyncioTestCase, TestCase
from unittest.mock import AsyncMock, patch
from zipfile import ZipFile

from backend.providers.asset_context import asset_type, company_description, policy_rates, short_interest
from backend.providers.calendar_data import bls_readings, calendar_ics, fed_meetings, licensed_calendar, new_york_calendar, treasury
from backend.providers.edgar import company_facts
from backend.providers.feeds import dedupe, parse_feed
from backend.providers.financials import derive, merge_statements, parse_series, trailing_rows
from backend.providers.funds import classified, parse_invesco, parse_nport, parse_ssga, product_rows
from backend.providers.instruments import InstrumentData
from backend.providers.index_data import breadth_snapshot, index_yield, parse_index
from backend.providers.sources import PublicData, combined, result, retry_seconds, web_link, xml


class ParsedData(TestCase):
    def test_policy_rates_are_daily_and_date_aligned(self):
        stream = io.BytesIO()
        with ZipFile(stream, "w") as archive:
            archive.writestr("WS_CBPOL_csv_col.csv",
                             "FREQ,REF_AREA,SOURCE_REF,2026-01-01,2026-01-02,2026-01,2026-01-03,2026-01-04\n"
                             "M,JP,Monthly,,,5,,\nD,JP,Daily,3,0,5,,1\nD,XX,Other,3,4,5,6,7\n")
        rows = policy_rates(stream.getvalue())
        self.assertEqual([(r["asOf"],r["currency"],r["rate"]) for r in rows],
                         [("2026-01-04","JPY",1),("2026-01-02","JPY",0)])

    def test_product_fields_use_headers_units_and_distinct_yields(self):
        cells = {2: {"A": "As of** ", "B": "Ticker", "C": "NAV", "D": "Total Net Assets",
                     "E": "Primary Index", "F": "Fund Dividend Yield", "G": "Index Dividend Yield",
                     "H": "Gross Expense Ratio"},
                 4: {"A": "Dec 21 2025", "B": "SPY", "C": "$35.61", "D": "$1,001.11 M",
                     "E": "S&P 500 Index", "F": "1%", "G": "2%", "H": "0.025%"}}
        row = product_rows(cells)[0]
        self.assertAlmostEqual(row["assetsUnderManagement"], 1001110000)
        self.assertEqual(row["nav"], 35.61)
        self.assertEqual(row["expenseRatio"], .025)
        self.assertEqual(row["indexDividendYieldPct"], 2)
        cells[4]["G"] = "-"
        self.assertIsNone(product_rows(cells)[0]["indexDividendYieldPct"])

    def test_index_rejects_etf_series_and_distinguishes_estimates(self):
        def series(symbol, key):
            return {"meta": {"symbol": [symbol], "type": [key]},
                    key: [{"periodType": "3M", "reportedValue": {"raw": 20}, "asOfDate": "2025-06-30"}]}
        payload = {"timeseries": {"result": [series("SPY", "quarterlyPeRatio")]}}
        self.assertFalse(parse_index(payload, "^GSPC"))
        payload["timeseries"]["result"].extend([series("^GSPC", key) for key in ("quarterlyPeRatio", "quarterlyForwardPeRatio")])
        row = parse_index(payload, "^GSPC")[0]
        self.assertEqual(row["earningsYield"], .05)
        self.assertEqual(row["estimates"], ["forwardPe"])

    def test_index_breadth_requires_complete_session(self):
        members = ["A", "B", "C"]
        rows = [{"symbol": symbol, "price": price, "previousClose": 10, "timestamp": 1766518800,
                 "dayHigh": 12, "yearHigh": 12, "dayLow": 8, "yearLow": 0} for symbol, price in zip(members, (9, 10, 11))]
        snapshot = breadth_snapshot("^NDX", members, rows)[0]
        self.assertEqual([snapshot[k] for k in ("advances", "declines", "flat", "newHighs", "newLows")], [1,1,1,3,None])
        self.assertFalse(breadth_snapshot("^NDX", members, rows[:-1]))
        self.assertFalse(breadth_snapshot("^NDX", members, rows + [rows[0]]))
        rows[0]["timestamp"] -= 86400
        self.assertFalse(breadth_snapshot("^NDX", members, rows))

    def test_bls_never_bridges_missing_months(self):
        values = [{"year": "2025", "period": period, "value": value}
                  for period, value in (("M01", "50"), ("M03", "100"), ("M04", "100"), ("M13", "200"))]
        data = {"status": "REQUEST_SUCCEEDED", "Results": {"series": [{"seriesID": "CUSR0000SA0", "data": values}]}}
        row = bls_readings(data)[0]
        self.assertEqual(row["actual"], 0)
        self.assertEqual(row["asOf"], "2025-04")
        self.assertIsNone(row["previous"])

    def test_forecasts_are_distinct_from_status_flags(self):
        raw = result("FMP", [{"country": "US", "event": "CPI", "date": "2025-07-01 12:30:00", "forecast": 0}])
        row = licensed_calendar(raw)["rows"][0]
        self.assertEqual(row["time"], "2025-07-01T08:30:00-04:00")
        self.assertIs(row["estimate"], True)
        self.assertEqual(row["forecast"], 0)
        self.assertIsNone(row["actual"])

    def test_types_and_aliases(self):
        for kind, values in {
            "stock": "AAPL NVDA AMD MU MRVL ALAB", "etf": "SPY QQQ SMH",
            "index": "^GSPC ^NDX ^DJI ^RUT ^VIX DX-Y.NYB", "forex": "EURUSD=X JPY=X",
            "future": "GC=F SI=F CL=F NG=F", "crypto": "BTC-USD ETH-USD",
        }.items():
            for symbol in values.split():
                self.assertEqual(asset_type(symbol), kind)
        self.assertEqual(asset_type("^NDX", "stock"), "index")

    def test_financials_never_mix_periods_tickers_or_units(self):
        def column(symbol, period, name, value, currency="USD"):
            return {"meta": {"symbol": [symbol], "type": [name]},
                    name: [{"asOfDate": "2025-12-31", "periodType": period, "currencyCode": currency,
                            "reportedValue": {"raw": value}}]}
        data = {"timeseries": {"result": [
            column("AAPL", "12M", "annualGrossProfit", 60),
            column("AAPL", "12M", "annualCostOfRevenue", 40),
            column("AAPL", "12M", "annualInterestExpense", 0),
            column("AAPL", "3M", "annualNetIncome", 2),
            column("AAPL", "12M", "annualTaxProvision", 8, "EUR"),
            column("NVDA", "12M", "annualBasicEPS", 5)]}}
        annual = parse_series(data, "AAPL", "annual")
        row = merge_statements([result("public", annual)])["rows"][0]
        self.assertEqual(row["revenue"], 100)
        self.assertEqual(row["interestExpense"], 0)
        self.assertAlmostEqual(row["grossMargin"], .6)
        self.assertIn("revenue", row["calculated"])
        for key in ("eps", "netIncome", "incomeTaxExpense", "operatingMargin"):
            self.assertNotIn(key, row)

    def test_comparisons_do_not_substitute_missing_periods(self):
        def record(end, value):
            return {"date": end, "period": "quarterly", "revenue": value, "netIncome": 0}
        data = derive(result("issuer", [record("2024-06-30", 80), record("2025-06-30", 100), record("2025-03-31", 50)]))
        latest = data["rows"][0]
        self.assertEqual(latest["yoy"]["revenue"], .25)
        self.assertEqual(latest["qoq"]["revenue"], 1)
        self.assertNotIn("netIncome", latest["yoy"])
        self.assertEqual(data["rows"][1]["qoq"], {})

    def test_sec_duration_and_filed_revision(self):
        records = [{"form": "10-Q", "end": "2025-06-30", "start": start, "val": value, "filed": filed}
                   for start, value, filed in [("2025-04-01", 40, "2025-08-01"), ("2025-01-01", 99, "2025-08-01"),
                                               ("2025-04-01", 41, "2025-08-02")]]
        raw = {"cik": 1, "facts": {"us-gaap": {"NetIncomeLoss": {"units": {"USD": records}}}}}
        self.assertEqual(company_facts(raw, "quarterly")[0]["netIncome"], 41)
        self.assertEqual(company_facts(raw, "annual"), [])

    def test_ttm_requires_four_quarters_keeps_balance_and_does_not_sum_eps(self):
        rows = [{"date": d, "epsDiluted": 1, "totalAssets": i, "revenue": 10} for i, d in enumerate(
            ("2025-12-31", "2025-09-30", "2025-06-30", "2025-03-31"), start=1)]
        window = trailing_rows(rows)[0]
        self.assertEqual(window["totalAssets"], 1)
        self.assertEqual(window["revenue"], 40)
        self.assertNotIn("epsDiluted", window)
        rows[-1]["date"] = "2024-12-31"
        self.assertEqual(trailing_rows(rows), [])

    def test_issuer_sheet_uses_cell_coordinates_and_validates_fund(self):
        dest = io.BytesIO()
        with ZipFile(dest, "w") as archive:
            archive.writestr("xl/sharedStrings.xml", "<sst><si><t>SPY</t></si></sst>")
            archive.writestr("xl/worksheets/sheet1.xml", """
                <worksheet><sheetData><row r="1"><c r="B1"><v>Fund</v></c></row>
                <row r="2"><c t="s" r="B2"><v>0</v></c></row>
                <row r="3"><c r="B3"><v>As of 01-Dec-2025</v></c></row>
                <row r="5"><c r="B5"><v>Ticker</v></c><c r="E5"><v>Weight</v></c></row>
                <row r="6"><c r="B6"><v>ABC</v></c><c r="E6"><v>2.5</v></c></row>
                </sheetData></worksheet>""")
        snapshot = parse_ssga(dest.getvalue(), "SPY")[0]
        self.assertEqual(snapshot["holdings"][0]["weightPercentage"], 2.5)
        self.assertFalse(parse_ssga(dest.getvalue(), "DIA"))
        self.assertFalse(parse_invesco({"cusip": "OTHER"}))
        reference = {"asOf": snapshot["asOf"], "holdings": [{"asset": "ABC", "sector": "Technology", "weightPercentage": 90}]}
        self.assertEqual(classified(snapshot, reference)[0]["weightPercentage"], 2.5)
        reference["asOf"] = "2025-12-02"
        self.assertEqual(classified(snapshot, reference), [])

    def test_nport_is_scoped_to_series(self):
        report = b"""<root><seriesId>S1</seriesId><repPdDate>2025-01-31</repPdDate>
        <invstOrSec><identifiers><ticker value="XYZ"/></identifiers><pctVal>2</pctVal></invstOrSec></root>"""
        self.assertFalse(parse_nport(report, "S2"))
        self.assertEqual(parse_nport(report, "S1")[0]["holdings"][0]["asset"], "XYZ")

    def test_feeds_are_dated_safe_and_deduplicated(self):
        source = b"""<rss><channel><item><title>Quarterly earnings</title><link>https://example.org/a?tracking=1</link>
        <pubDate>Tue, 22 Dec 2026 14:00:00 GMT</pubDate><description>&lt;b&gt;Short note&lt;/b&gt;</description>
        </item><item><title>invalid</title><link>javascript:alert()</link></item></channel></rss>"""
        record = parse_feed(source, "Press", "AAPL")[0]
        self.assertEqual(record["summary"], "Short note")
        self.assertEqual(record["category"], "Earnings")
        self.assertEqual(record["published"], "2026-12-22T14:00:00+00:00")
        self.assertEqual(len(dedupe([record, {**record, "url": "https://example.org/a"}])), 1)
        with self.assertRaises(ValueError):
            xml(b'<!DOCTYPE root [<!ENTITY test "value">]><root/>')
        self.assertIsNone(web_link("javascript:alert(1)"))
        with self.assertRaises(ValueError):
            parse_feed(b"<html/>", "News")

    def test_atom_and_ics_timezone(self):
        body = b"""<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>News</title>
        <link href="https://example.org/post"/><updated>2025-03-04T15:00:00Z</updated></entry></feed>"""
        self.assertEqual(parse_feed(body, "Press")[0]["title"], "News")
        calendar = b"BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:Gross Domestic\n  Product\nDTSTART:20250701T123000Z\nEND:VEVENT\nEND:VCALENDAR"
        row = calendar_ics(calendar, "https://www.bea.gov/")[0]
        self.assertEqual(row["time"], "2025-07-01T08:30:00-04:00")
        self.assertNotIn("actual", row)
        self.assertNotIn("forecast", row)

    def test_calendar_dates_and_null_auction_results(self):
        schedule = b'<td><div align="center">December 2026</div></td><div>04<br/><br/><span><a href="https://www.bls.gov/">Employment Situation</a><br/>(08:30)</span></div>'
        self.assertEqual(new_york_calendar(schedule)[0]["time"], "2026-12-04T08:30:00-05:00")
        meeting = b'2027 FOMC Meetings<div class="fomc-meeting__month"><strong>January</strong></div><div class="fomc-meeting__date">26-27</div>'
        self.assertEqual(fed_meetings(meeting)[0]["date"], "2027-01-27")
        entry = {"auction_date": "2025-01-01", "security_term": "2-Year", "security_type": "Note", "cusip": "example",
                 "closing_time_comp": "01:00 PM", "high_yield": "null"}
        self.assertIsNone(treasury({"data": [entry]})[0]["actual"])


class TransportTests(IsolatedAsyncioTestCase):
    async def test_apple_news_without_display_rights_uses_only_relevant_publisher_links(self):
        hits = [{"title": title, "url": url, "created_at": "2026-01-10T12:34:00Z"} for title, url in (
            ("Apple results", "https://www.reuters.com/example"),
            ("Apple results", "https://reuters.com.example.org/example"),
            ("Pineapple", "https://www.bbc.com/example"),
            ("Apple", "javascript:void(0)"))]
        with patch.dict(os.environ, {"VERCEL": "1"}, clear=True), patch(
                "backend.providers.feeds.edgar", new_callable=AsyncMock,
                return_value=result("SEC EDGAR", status="restricted")):
            http = self.Http(payload={"hits": hits})
            data = await InstrumentData().dataset(http, "AAPL", "news")
        self.assertEqual(http.calls, 1)
        self.assertEqual(data["status"], "ok")
        self.assertEqual(len(data["rows"]), 1)
        self.assertTrue(data["rows"][0]["shared"])
        self.assertEqual(data["rows"][0]["publisher"], "reuters.com")
        self.assertIn({"provider": "Apple Newsroom", "status": "restricted"}, data["issues"])

    async def test_gold_news_with_yahoo_display_disabled(self):
        http = self.Http(payload={"articles": [
            {"title": "Gold futures report", "url": "https://example.org/metal",
             "domain": "example.org", "seendate": "20261221T150000Z"},
            {"title": "Silver prices", "url": "https://example.org/other",
             "domain": "example.org", "seendate": "20261221T120000Z"}]})
        with patch.dict(os.environ, {"VERCEL": "1"}, clear=True):
            data = await InstrumentData().dataset(http, "GC=F", "news")
        self.assertEqual(data["provider"], "GDELT Project")
        self.assertEqual(len(data["rows"]), 1)
        self.assertTrue(data["rows"][0]["indexed"])
        self.assertFalse(data["contextOnly"])

    async def test_metal_reports_survive_blocked_headlines(self):
        http = self.Http(429)
        reports = result("CFTC", [{"market": "GOLD", "asOf": date, "url": "https://example.org/report",
                                   "openInterest": 123} for date in ("2026-12-08", "2026-12-15")])
        with patch.dict(os.environ, {"VERCEL": "1"}, clear=True), patch(
                "backend.providers.feeds.contract", new_callable=AsyncMock, return_value=reports):
            data = await InstrumentData().dataset(http, "GC=F", "news")
        self.assertTrue(data["contextOnly"])
        self.assertEqual(len(data["rows"]), 2)
        self.assertTrue(data["rows"][0]["report"])
        self.assertEqual(data["rows"][0]["published"], "2026-12-15")
        self.assertIn({"provider": "Yahoo Finance", "status": "restricted"}, data["issues"])

    async def test_index_yield_requires_the_exact_benchmark(self):
        info = {"asOf": "2025-12-21", "trackingIndex": "S&P 500 Index", "indexDividendYieldPct": 2}
        with patch("backend.providers.index_data.product", new_callable=AsyncMock,
                   return_value=result("issuer", [info])):
            row = (await index_yield(None, None, "^GSPC"))["rows"][0]
            self.assertFalse(row["proxy"])
            self.assertEqual(row["dividendYield"], .02)
            self.assertFalse((await index_yield(None, None, "^DJI"))["rows"])

    class Http:
        def __init__(self, status=200, payload=None):
            self.status = status
            self.calls = 0
            self.payload = payload or [{"date": "2025-12-31", "value": 0}]
            self.headers = {"Retry-After": "120"}
            self.content = self

        def get(self, *args, **kwargs):
            self.calls += 1
            return self

        post = get

        async def __aenter__(self):
            await asyncio.sleep(0)
            return self

        async def __aexit__(self, *args):
            pass

        async def iter_chunked(self, _):
            yield json.dumps(self.payload).encode()

    async def test_coalescing_refresh_and_provenance(self):
        http, client = self.Http(), PublicData()
        async def fetch():
            return await client.request(http, "issuer", "https://example.org/records", list, refresh=True)
        values = await asyncio.gather(*(fetch() for _ in range(5)))
        latest = await fetch()
        self.assertEqual(http.calls, 1)
        self.assertEqual(latest, values[0])
        for value in [latest,latest["rows"][0]]:
            self.assertTrue({"asOf", "provider", "fetched", "delayed", "proxy", "estimate"} <= value.keys())
        self.assertEqual(latest["rows"][0]["value"], 0)

    async def test_description_requires_a_unique_listing(self):
        listing = {"company": {"value": "http://www.wikidata.org/entity/Q123"},
                   "description": {"value": "Company description"}}
        http = self.Http(payload={"results": {"bindings": [listing, listing]}})
        self.assertFalse((await company_description(PublicData(), http, "AAPL", "NASDAQ"))["rows"])
        http.payload["results"]["bindings"].pop()
        item = await company_description(PublicData(), http, "AAPL", "NASDAQ")
        self.assertEqual(item["rows"][0]["url"], "https://www.wikidata.org/wiki/Q123")
        self.assertFalse((await company_description(PublicData(), http, "AAPL", "UNKNOWN"))["rows"])
        self.assertEqual(http.calls, 2)

    async def test_short_interest_is_gated_and_keeps_the_settlement_date(self):
        http = self.Http(payload=[{"symbolCode": ticker, "settlementDate": "2026-01-15",
                                   "currentShortPositionQuantity": shares} for ticker, shares in (("AAA", 0), ("BBB", 15))])
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual((await short_interest(PublicData(), http, "AAA"))["status"], "unconfigured")
            self.assertEqual(http.calls, 0)
            os.environ["FINRA_ACCESS_ALLOWED"] = "1"
            data = await short_interest(PublicData(), http, "AAA")
            self.assertEqual(data["asOf"], "2026-01-15")
            self.assertEqual([r["shares"] for r in data["rows"]], [0])

    async def test_rate_limit_and_partial_failures(self):
        http, client = self.Http(429), PublicData()
        for key in ["a", "b"]:
            output = await client.request(http, "issuer", "https://example.org/"+key, list)
            self.assertEqual(output["status"], "rate_limited")
            self.assertFalse(output["rows"])
        self.assertEqual(http.calls, 1)
        self.assertEqual(retry_seconds("120"), 120)
        data = combined([output, result("other", [{"date": "2025-12-31"}])])
        self.assertEqual(data["status"], "ok")
        self.assertEqual(data["issues"][0]["provider"], "issuer")
        self.assertNotEqual(combined([output])["status"], "ok")

    async def test_server_display_gate_and_no_equity_fallback_for_index(self):
        svc, http = InstrumentData(), self.Http()
        with patch.dict(os.environ, {"VERCEL": "1"}, clear=True):
            snapshot = await svc.dataset(http, "^GSPC", "index", asset="stock")
            self.assertEqual(snapshot["symbol"], "^GSPC")
            self.assertTrue(snapshot["proxy"])
            self.assertEqual(snapshot["proxySymbol"], "SPY")
            self.assertEqual(snapshot["status"], "restricted")
            self.assertEqual((await svc.dataset(http, "GC=F", "statements"))["status"], "unsupported")
            self.assertEqual(http.calls, 0)
        with patch.dict(os.environ, {"STOCKSAI_OFFLINE": "1"}, clear=True):
            self.assertEqual((await svc.dataset(http, "EURUSD", "news"))["symbol"], "EURUSD=X")
            self.assertEqual(http.calls, 0)
