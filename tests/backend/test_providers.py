"""Tests for the provider engine: failover, circuit breakers, stale labeling,
capability honesty, and AIS gating. No network access — providers are faked."""

import asyncio
import os
import time
import unittest
from datetime import datetime, timezone
from unittest import mock

os.environ.setdefault("AISSTREAM_API_KEY", "")

from backend.providers.ais import AisCache, ais_configured, ais_status
from backend.providers.base import DataEnvelope, ProviderError, aggregate_candles, us_session_key
from backend.providers.manager import ProviderManager


def candle(time, close=10.0, volume=100):
    return {"time": time, "open": close * 0.99, "high": close * 1.01, "low": close * 0.98, "close": close, "volume": volume}


def payload(symbol, interval, count=3, start=1):
    return {
        "symbol": symbol,
        "interval": interval,
        "candles": [candle(start + index * 60) for index in range(count)],
        "summary": {
            "symbol": symbol,
            "display_name": symbol,
            "current_price": 10.0,
            "regular_market_time": "2026-12-01T15:00:00+00:00",
        },
    }


class OkProvider:
    """Always succeeds with a small deterministic payload."""
    def __init__(self, result=None):
        self.result = result
        self.calls = 0

    async def chart(self, symbol, interval):
        self.calls += 1
        if isinstance(self.result, Exception):
            raise self.result
        return self.result or payload(symbol, interval)


class BoomProvider:
    def __init__(self, message="upstream down"):
        self.message = message
        self.calls = 0

    async def chart(self, symbol, interval):
        self.calls += 1
        raise ProviderError(self.message, provider="fake")


def keyless(manager):
    """Make every keyed provider unavailable (available reads api_key)."""
    for name in ("twelvedata", "massive", "finnhub"):
        getattr(manager, name).api_key = ""


class FailoverTests(unittest.TestCase):

    def test_first_provider_success_is_used(self):
        manager = ProviderManager({})
        keyless(manager)
        manager.yahoo = OkProvider()
        envelope = asyncio.run(manager.chart("AAPL", "1m"))
        self.assertEqual(envelope["meta"]["provider"], "yahoo")
        self.assertEqual(envelope["meta"]["status"], "OK")
        self.assertEqual(len(envelope["data"]["candles"]), 3)

    def test_failover_to_next_provider(self):
        manager = ProviderManager({})
        keyless(manager)
        manager.yahoo = BoomProvider()
        manager.nasdaq = OkProvider()
        envelope = asyncio.run(manager.chart("AAPL", "1D"))
        self.assertEqual(envelope["meta"]["provider"], "nasdaq")
        # Breakers are keyed by chain slot, not the error's provider tag.
        self.assertEqual(manager.breakers["yahoo"]["failures"], 1)

    def test_total_failure_raises_aggregate_error(self):
        manager = ProviderManager({})
        manager.offline = True
        with self.assertRaises(ProviderError) as context:
            asyncio.run(manager.chart("AAPL", "1m"))
        self.assertEqual(context.exception.status, 502)

    def test_stale_cache_served_when_every_provider_fails(self):
        manager = ProviderManager({})
        manager.offline = True
        manager.cache["AAPL:1m"] = {
            "stored": time.monotonic() - 5000,
            "payload": payload("AAPL", "1m"),
            "provider": "yahoo",
            "fetched_at": "2026-12-01T00:00:00+00:00",
            "attempts": 1,
        }
        envelope = asyncio.run(manager.chart("AAPL", "1m"))
        self.assertEqual(envelope["meta"]["status"], "STALE")
        self.assertTrue(envelope["meta"]["stale"])
        self.assertTrue(envelope["meta"]["cached"])
        self.assertEqual(envelope["data"]["summary"]["symbol"], "AAPL")

    def test_no_synthetic_payload_exists_anymore(self):
        import backend.providers.manager as module
        self.assertFalse(any("illustrative" in name.lower() for name in dir(module)))


class BreakerTests(unittest.TestCase):
    def test_breaker_opens_after_three_failures(self):
        manager = ProviderManager({})
        keyless(manager)
        manager.yahoo = BoomProvider()
        for _ in range(3):
            try:
                asyncio.run(manager.chart("AAPL", "1m"))
            except ProviderError:
                pass
        self.assertEqual(manager.breakers["yahoo"]["failures"], 3)
        self.assertTrue(manager._breaker_open("yahoo"))
        # Fourth request skips the provider entirely (no new call).
        try:
            asyncio.run(manager.chart("AAPL", "1m"))
        except ProviderError:
            pass
        self.assertEqual(manager.yahoo.calls, 3)

    def test_success_resets_breaker(self):
        manager = ProviderManager({})
        manager._record_failure("yahoo")
        manager._record_failure("yahoo")
        manager._record_success("yahoo")
        self.assertFalse(manager._breaker_open("yahoo"))


class StaleDetectionTests(unittest.TestCase):
    def test_regular_session_flags_old_data(self):
        manager = ProviderManager({})
        with mock.patch("backend.providers.manager.us_session_key", return_value="REGULAR"):
            self.assertTrue(manager._detect_stale({"candles": [candle(int(time.time()) - 3600)]}, "1m"))
            self.assertFalse(manager._detect_stale({"candles": [candle(int(time.time()) - 30)]}, "1m"))

    def test_closed_session_allows_weekend_age(self):
        manager = ProviderManager({})
        with mock.patch("backend.providers.manager.us_session_key", return_value="CLOSED"):
            self.assertFalse(manager._detect_stale({"candles": [candle(int(time.time()) - 2 * 86400)]}, "1D"))
            self.assertTrue(manager._detect_stale({"candles": [candle(int(time.time()) - 7 * 86400)]}, "1D"))


class SummaryChainTests(unittest.TestCase):
    def test_realtime_quote_chain_first(self):
        manager = ProviderManager({})
        manager.finnhub.api_key = "test-key"
        async def fake_quote(symbol):
            return {"symbol": symbol, "current_price": 123.45, "regular_market_price": 123.45}
        manager.finnhub.quote = fake_quote
        summary, source = asyncio.run(manager.summary("AAPL"))
        self.assertEqual(summary["current_price"], 123.45)
        self.assertTrue(source["realtime"])
        self.assertFalse(summary.get("delayed", False))

    def test_chart_derived_summary_marked_delayed(self):
        manager = ProviderManager({})
        keyless(manager)
        manager.yahoo = OkProvider()   # no quote() -> quote chain falls through
        manager.nasdaq = OkProvider()
        summary, source = asyncio.run(manager.summary("AAPL"))
        self.assertEqual(summary["symbol"], "AAPL")
        self.assertFalse(source["realtime"])  # chart-derived: not a realtime quote


class StatusShapeTests(unittest.TestCase):
    def test_status_reports_capabilities_honestly(self):
        status = ProviderManager({}).status()
        self.assertIn("session", status)
        yahoo = status["providers"]["yahoo"]
        self.assertFalse(yahoo["capabilities"]["realtime"])
        self.assertTrue(yahoo["capabilities"]["historical"])
        for name in ("twelvedata", "massive", "finnhub"):
            self.assertIn("configured", status["providers"][name])
            self.assertIn("capabilities", status["providers"][name])

    def test_order_flow_note_is_honest_in_api_payload(self):
        from backend.server import handle_providers

        class FakeRequest:
            app = {}

            class query:
                pass

        response = asyncio.run(handle_providers(FakeRequest()))
        import json
        body = json.loads(response.body.decode())
        self.assertFalse(body["orderFlow"]["level2"])
        self.assertFalse(body["orderFlow"]["aggressor"])
        self.assertIn("estimates", body["orderFlow"]["note"])


class DataEnvelopeTests(unittest.TestCase):
    def test_serialize_exposes_provenance(self):
        envelope = DataEnvelope(
            data={"candles": []},
            provider="yahoo",
            status="OK",
            fetched_at="2026-12-01T00:00:00+00:00",
            source_time="2026-12-01T00:00:00+00:00",
            cached=False,
            stale=False,
            delayed=True,
            attempts=2,
            age_seconds=0,
            capabilities={"level2": False},
        )
        serialized = envelope.serialize()
        self.assertEqual(serialized["meta"]["provider"], "yahoo")
        self.assertTrue(serialized["meta"]["delayed"])
        self.assertEqual(serialized["meta"]["attempts"], 2)
        self.assertFalse(serialized["meta"]["capabilities"]["level2"])


class UtilityTests(unittest.TestCase):
    def test_aggregate_candles_buckets_and_validates(self):
        fine = [candle(60, close=10), candle(120, close=11), candle(180, close=12), candle(240, close=13)]
        aggregated = aggregate_candles(fine, "5m")
        self.assertEqual(len(aggregated), 1)
        self.assertEqual(aggregated[0]["time"], 0)
        self.assertEqual(aggregated[0]["open"], fine[0]["open"])
        self.assertEqual(aggregated[0]["close"], 13)
        self.assertEqual(aggregated[0]["volume"], 400)

    def test_us_session_key_boundaries(self):
        from datetime import datetime
        self.assertEqual(us_session_key(datetime(2026, 12, 1, 10, 30)), "REGULAR")  # Tue
        self.assertEqual(us_session_key(datetime(2026, 12, 1, 7, 0)), "PRE")
        self.assertEqual(us_session_key(datetime(2026, 12, 1, 17, 0)), "POST")
        self.assertEqual(us_session_key(datetime(2026, 12, 1, 22, 0)), "CLOSED")
        self.assertEqual(us_session_key(datetime(2026, 12, 5, 12, 0)), "CLOSED")    # Saturday


class AisStatusTests(unittest.TestCase):
    def test_unconfigured_status_is_honest(self):
        with mock.patch.dict(os.environ, {"AISSTREAM_API_KEY": ""}, clear=False):
            self.assertFalse(ais_configured())
            status = ais_status()
        self.assertFalse(status["configured"])
        self.assertEqual(status["mode"], "unavailable")
        self.assertFalse(status["capabilities"]["livePositions"])
        self.assertIn("AISSTREAM_API_KEY", status["message"])
        self.assertIn("never fabricates", status["message"].lower())

    def test_configured_status_enables_live(self):
        with mock.patch.dict(os.environ, {"AISSTREAM_API_KEY": "test-key"}):
            status = ais_status()
        self.assertTrue(status["configured"])
        self.assertEqual(status["mode"], "live-websocket")
        self.assertTrue(status["capabilities"]["livePositions"])


class AisCacheTests(unittest.TestCase):
    def test_position_report_is_cached_with_timestamp(self):
        cache = AisCache()
        now = time.time()
        recent_iso = datetime.now(timezone.utc).isoformat()
        message = {
            "MetaData": {"MMSI": 123456789, "latitude": 51.9, "longitude": 4.4, "time_utc": recent_iso},
            "Message": {"PositionReport": {"UserID": 123456789, "Sog": 12.5, "Cog": 270.0, "TrueHeading": 268, "NavigationalStatus": 0}},
        }
        entry = cache.apply_position_report(message, now=now)
        self.assertIsNotNone(entry)
        # The ISO timestamp was honored (not replaced by `now`).
        self.assertAlmostEqual(entry["positions"][0]["timestamp"], datetime.now(timezone.utc).timestamp(), delta=2)
        snapshot = cache.snapshot()
        self.assertEqual(len(snapshot), 1)
        vessel = snapshot[0]
        self.assertEqual(vessel["mmsi"], "123456789")
        self.assertEqual(vessel["latest"]["latitude"], 51.9)
        self.assertEqual(vessel["latest"]["sog"], 12.5)

    def test_old_positions_are_pruned_from_snapshot(self):
        cache = AisCache()
        cache.apply_position_report({
            "MetaData": {"MMSI": 9, "latitude": 1.0, "longitude": 2.0, "time_utc": "2020-01-01T00:00:00Z"},
            "Message": {"PositionReport": {"UserID": 9}},
        })
        self.assertEqual(cache.snapshot(), [])  # 2020 data is beyond the 6h cache TTL

    def test_position_history_is_capped(self):
        cache = AisCache()
        for index in range(700):
            cache.apply_position_report({
                "MetaData": {"MMSI": 1, "latitude": 1.0 + index * 0.001, "longitude": 2.0, "time_utc": None},
                "Message": {"PositionReport": {"UserID": 1}},
            }, now=time.time() - (700 - index))
        self.assertEqual(len(cache.vessels["1"]["positions"]), 500)

    def test_snapshot_respects_bbox_and_mmsi_filters(self):
        cache = AisCache()
        for mmsi, lat, lon in ((1, 51.9, 4.4), (2, 1.3, 103.8), (3, 29.7, -95.3)):
            cache.apply_position_report({
                "MetaData": {"MMSI": mmsi, "latitude": lat, "longitude": lon, "time_utc": None},
                "Message": {"PositionReport": {"UserID": mmsi}},
            })
        rotterdam = cache.snapshot(bbox={"west": 3.0, "south": 50.0, "east": 6.0, "north": 53.0})
        self.assertEqual([vessel["mmsi"] for vessel in rotterdam], ["1"])
        by_mmsi = cache.snapshot(mmsi="2")
        self.assertEqual([vessel["mmsi"] for vessel in by_mmsi], ["2"])

    def test_static_data_adds_identity_but_not_positions(self):
        cache = AisCache()
        cache.apply_vessel_static({
            "MetaData": {"MMSI": 5},
            "Message": {"ShipStaticData": {"UserID": 5, "Name": "STOLT SAGA", "CallSign": "C6FQ9", "Type": 80, "Destination": "ROTTERDAM", "Dimension": {"A": 50, "B": 150}}},
        })
        self.assertEqual(cache.snapshot(), [])  # identity alone is not a position
        self.assertEqual(cache.vessels["5"]["static"]["name"], "STOLT SAGA")
        self.assertEqual(cache.vessels["5"]["static"]["category"], "tanker")  # 80-89 = tanker

    def test_malformed_reports_are_ignored(self):
        cache = AisCache()
        self.assertIsNone(cache.apply_position_report({"MetaData": {}, "Message": {"PositionReport": {}}}))
        self.assertEqual(cache.snapshot(), [])


if __name__ == "__main__":
    unittest.main()
