from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, patch

from backend.providers.digitraffic import RegionalAIS, observations


def fix(timestamp):
    return {"properties": {"mmsi": 123456789, "timestamp": 45, "timestampExternal": timestamp * 1000,
                           "sog": 102.3, "heading": 511}, "geometry": {"coordinates": [25, 60]}}


class RegionalTests(IsolatedAsyncioTestCase):
    def test_order_deduplication_and_expiration(self):
        records = observations([fix(4900), fix(4900), fix(4800), fix(5000), None], {}, {}, 5000)
        track = records["123456789"]["positions"]
        self.assertEqual([p["timestamp"] for p in track], [4900, 5000])
        self.assertEqual(track[-1]["latitude"], 60)
        self.assertIsNone(track[-1]["heading"])
        self.assertIsNone(track[-1]["sog"])
        self.assertFalse(observations([fix(1), fix(6000)], {}, records, 5000))

    async def test_cached_locations_survive_metadata_failure(self):
        feed = RegionalAIS()
        with patch("backend.providers.digitraffic.time.time", return_value=5000), patch(
            "backend.providers.digitraffic._fetch", new_callable=AsyncMock,
            side_effect=[{"features": [fix(4950)]}, TimeoutError(), TimeoutError()]
        ) as fetch:
            first = await feed.snapshot()
            self.assertEqual(first, await feed.snapshot())
            self.assertEqual(fetch.await_count, 2)
            feed.next_poll = 0
            cached = await feed.snapshot()
            self.assertTrue(cached["failed"])
            self.assertEqual(len(cached["positions"]), 1)
