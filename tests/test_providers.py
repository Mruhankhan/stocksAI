"""Tests for provider health tracking, capability honesty, and AIS gating."""

import os
import time
import unittest
from unittest import mock

os.environ.setdefault("AISSTREAM_API_KEY", "")

from providers.ais import AisCache, ais_configured, ais_status
from providers.base import DataEnvelope
from providers.manager import ProviderManager, create_illustrative_payload


class IllustrativePayloadTests(unittest.TestCase):
    def test_payload_is_deterministic_per_symbol_interval(self):
        first = create_illustrative_payload("NVDA", "5m")
        second = create_illustrative_payload("NVDA", "5m")
        self.assertEqual([c["close"] for c in first["candles"]], [c["close"] for c in second["candles"]])
        self.assertTrue(first["is_illustrative"])

    def test_payload_varies_by_symbol(self):
        self.assertNotEqual(
            create_illustrative_payload("NVDA", "5m")["candles"][10]["close"],
            create_illustrative_payload("AAPL", "5m")["candles"][10]["close"],
        )

    def test_payload_labels_itself_illustrative(self):
        payload = create_illustrative_payload("TSLA", "1D")
        self.assertEqual(payload["summary"]["full_exchange_name"], "Illustrative Data")
        self.assertTrue(payload["is_illustrative"])


class ProviderHealthTests(unittest.TestCase):
    def _manager(self):
        return ProviderManager({})

    def test_success_records_health(self):
        manager = self._manager()

        class OkProvider:
            async def chart(self, symbol, interval):
                return {"symbol": symbol, "interval": interval, "candles": [{"time": 1, "open": 1, "high": 1, "low": 1, "close": 1, "volume": 0}]}

        manager.yahoo = OkProvider()
        import asyncio
        envelope = asyncio.run(manager.chart("AAPL", "1D"))
        health = manager.health["yahoo"]
        self.assertIsNotNone(health["lastSuccessAt"])
        self.assertEqual(health["consecutiveFailures"], 0)
        self.assertEqual(envelope["meta"]["provider"], "yahoo")
        self.assertEqual(envelope["meta"]["status"], "DELAYED")

    def test_failure_then_illustrative_fallback_records_both(self):
        manager = self._manager()

        class BadProvider:
            async def chart(self, symbol, interval):
                raise RuntimeError("upstream down")

        manager.yahoo = BadProvider()
        import asyncio
        envelope = asyncio.run(manager.chart("AAPL", "1m"))
        self.assertEqual(manager.health["yahoo"]["consecutiveFailures"], 1)
        self.assertIn("upstream down", manager.health["yahoo"]["lastError"])
        self.assertEqual(envelope["meta"]["provider"], "illustrative")
        self.assertTrue(envelope["data"]["is_illustrative"])

    def test_status_reports_capabilities_honestly(self):
        status = self._manager().status()
        by_name = {provider["name"]: provider for provider in status["providers"]}
        self.assertFalse(by_name["yahoo"]["capabilities"]["level2"])
        self.assertFalse(by_name["yahoo"]["capabilities"]["depth"])
        self.assertFalse(by_name["yahoo"]["capabilities"]["trades"])
        self.assertFalse(by_name["yahoo"]["capabilities"]["aggressor"])
        self.assertFalse(by_name["yahoo"]["capabilities"]["realtime"])
        self.assertTrue(by_name["yahoo"]["capabilities"]["historical"])
        self.assertTrue(by_name["illustrative"]["capabilities"]["synthetic"])
        self.assertIn("never", status["orderFlow"]["note"].lower() or "no connected provider")


class DataEnvelopeTests(unittest.TestCase):
    def test_serialize_exposes_provenance(self):
        envelope = DataEnvelope(
            data={"candles": []},
            provider="yahoo",
            status="DELAYED",
            fetched_at="2026-12-01T00:00:00+00:00",
            source_time="2026-12-01T00:00:00+00:00",
            cached=False,
            age_seconds=0,
            capabilities={"level2": False},
        )
        serialized = envelope.serialize()
        self.assertEqual(serialized["meta"]["provider"], "yahoo")
        self.assertEqual(serialized["meta"]["status"], "DELAYED")
        self.assertFalse(serialized["meta"]["cached"])
        self.assertEqual(serialized["meta"]["capabilities"]["level2"], False)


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
        message = {
            "MetaData": {"MMSI": 123456789, "latitude": 51.9, "longitude": 4.4, "time_utc": "2026-12-01T10:00:00Z"},
            "Message": {"PositionReport": {"UserID": 123456789, "Sog": 12.5, "Cog": 270.0, "TrueHeading": 268, "NavigationalStatus": 0}},
        }
        entry = cache.apply_position_report(message)
        self.assertIsNotNone(entry)
        snapshot = cache.snapshot()
        self.assertEqual(len(snapshot), 1)
        vessel = snapshot[0]
        self.assertEqual(vessel["mmsi"], "123456789")
        self.assertEqual(vessel["latest"]["latitude"], 51.9)
        self.assertEqual(vessel["latest"]["sog"], 12.5)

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

    def test_static_data_adds_identity(self):
        cache = AisCache()
        cache.apply_vessel_static({
            "MetaData": {"MMSI": 5},
            "Message": {"ShipStaticData": {"UserID": 5, "Name": "EVER GIVEN", "CallSign": "H3RC", "Type": 79, "Destination": "ROTTERDAM", "Dimension": {"A": 50, "B": 250}}},
        })
        snapshot = cache.snapshot()
        self.assertEqual(snapshot, [])  # no positions yet: identity alone is not a position
        self.assertEqual(cache.vessels["5"]["static"]["name"], "EVER GIVEN")
        self.assertEqual(cache.vessels["5"]["static"]["category"], "tanker")

    def test_malformed_reports_are_ignored(self):
        cache = AisCache()
        self.assertIsNone(cache.apply_position_report({"MetaData": {}, "Message": {"PositionReport": {}}}))
        self.assertEqual(cache.snapshot(), [])


if __name__ == "__main__":
    unittest.main()
