import asyncio
import os
from unittest import IsolatedAsyncioTestCase
from unittest.mock import patch

from backend.providers.base import yahoo_symbol
from backend.providers.instruments import InstrumentData, rows_for


class Response:
    def __init__(self, status, payload):
        self.status = status
        self.headers = {}
        self.payload = payload

    async def __aenter__(self):
        await asyncio.sleep(0)
        return self

    async def __aexit__(self, *args):
        pass

    async def json(self, **kwargs):
        return self.payload


class InstrumentTests(IsolatedAsyncioTestCase):
    def test_finnhub_profile_preserves_units(self):
        profile = rows_for("profile", {"marketCapitalization": 15.5, "shareOutstanding": 2.1}, True)[0]
        self.assertEqual(profile["marketCap"], 15500000)
        self.assertEqual(profile["sharesOutstanding"], 2100000)

    def test_provider_names(self):
        for ticker in ("^VIX", "^RUT", "DX-Y.NYB", "NG=F", "JPY=X"):
            self.assertEqual(yahoo_symbol(ticker), ticker)
        self.assertEqual(yahoo_symbol("USDJPY=X"), "JPY=X")
        self.assertEqual(yahoo_symbol("BRK.B"), "BRK-B")

    async def test_display_rights(self):
        with patch.dict(os.environ, {"VERCEL": "1", "FMP_API_KEY": "test"}, clear=True):
            service = InstrumentData()
            for symbol in ("SPY", "QQQ", "XLY"):
                self.assertEqual((await service.get(None, symbol, "fund"))["status"], "unconfigured")
            self.assertEqual((await service.get(None, "^GSPC", "income"))["status"], "unsupported")

    async def test_fallback_dedupe_and_backoff(self):
        calls = []
        class Http:
            def get(self, url, **kwargs):
                calls.append(url)
                if "finnhub" in url:
                    return Response(429, {})
                return Response(200, [{"title": "Test article"}])
        with patch.dict(os.environ, {"FMP_API_KEY": "test", "FINNHUB_API_KEY": "test"}, clear=True):
            service = InstrumentData()
            http = Http()
            results = await asyncio.gather(*(service.get(http, "AAPL", "news") for _ in range(3)))
            self.assertTrue(all(item["provider"] == "FMP" for item in results))
            await service.get(http, "AAPL", "news")
            await service.get(http, "NVDA", "news")
            self.assertEqual(len(calls), 3)
            self.assertEqual(sum("finnhub" in url for url in calls), 1)

    def test_response_shapes(self):
        self.assertEqual(rows_for("earnings", {"earningsCalendar": []}, True), [])
        self.assertEqual(rows_for("income", {"Error Message": "no access"}, False), [])
        self.assertEqual(rows_for("profile", {"marketCapitalization": 2}, True)[0]["marketCap"], 2000000)
        rows = rows_for("holdings", [{"weightPercentage": 1}, {"weightPercentage": 3}], False)
        self.assertEqual(rows[0]["weightPercentage"], 3)
