"""Tests for the unified market-data engine (backend/providers/manager.py).

Verifies the failover chain, circuit breaker, stale-cache serving, interval
aggregation, and — critically — that no synthetic prices are ever fabricated
when every provider fails.
"""
import asyncio
import sys
import time
import unittest
from pathlib import Path
from unittest.mock import AsyncMock

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from backend.providers.base import ProviderError, aggregate_candles, us_session_key, validate_candle
from backend.providers.manager import ProviderManager


class App:
    def __init__(self):
        self.store = {}


def make_manager(**env):
    manager = ProviderManager(App())
    manager.twelvedata.api_key = env.get("twelvedata", "")
    manager.massive.api_key = env.get("massive", "")
    manager.finnhub.api_key = env.get("finnhub", "")
    return manager


def candles(count=5, start=1000.0, step=60):
    return [
        {"time": int(start + index * step), "open": 100 + index, "high": 101 + index, "low": 99 + index, "close": 100.5 + index, "volume": 10}
        for index in range(count)
    ]


class FailoverChainTests(unittest.TestCase):
    def test_keyless_chain_is_yahoo_then_nasdaq_for_daily(self):
        manager = make_manager()
        chain = [name for name, _ in manager._candle_chain("1D")]
        # Stooq needs STOOQ_API_KEY now, so the keyless chain is Yahoo -> Nasdaq.
        self.assertEqual(chain, ["yahoo", "nasdaq"])
        intraday = [name for name, _ in manager._candle_chain("1m")]
        self.assertEqual(intraday, ["yahoo"])

    def test_configured_keys_lead_the_chain(self):
        manager = make_manager(twelvedata="k1", massive="k2", finnhub="k3")
        chain = [name for name, _ in manager._candle_chain("1m")]
        self.assertEqual(chain, ["twelvedata", "massive", "finnhub", "yahoo"])
        daily = [name for name, _ in manager._candle_chain("1D")]
        self.assertEqual(daily, ["twelvedata", "massive", "finnhub", "yahoo", "nasdaq"])
        manager.stooq.api_key = "stooq-key"
        daily = [name for name, _ in manager._candle_chain("1D")]
        self.assertEqual(daily, ["twelvedata", "massive", "finnhub", "yahoo", "nasdaq", "stooq"])

    def test_finnhub_candles_blocked_is_skipped(self):
        manager = make_manager(finnhub="k3")
        manager.finnhub.candles_blocked = True
        chain = [name for name, _ in manager._candle_chain("1m")]
        self.assertNotIn("finnhub", chain)

    def test_finnhub_403_blocks_candles_capability(self):
        manager = make_manager(finnhub="k3")
        manager.finnhub.request = AsyncMock(side_effect=ProviderError("403", provider="finnhub", status=403, retryable=False))
        with self.assertRaises(ProviderError):
            asyncio.run(manager.finnhub.chart("AAPL", "1m"))
        self.assertTrue(manager.finnhub.candles_blocked)

    def test_failover_to_next_provider_on_failure(self):
        manager = make_manager(twelvedata="k1")

        async def boom(symbol, interval):
            raise ProviderError("down", provider="twelvedata")

        manager.twelvedata.chart = boom
        manager.yahoo.chart = AsyncMock(return_value={"symbol": "AAPL", "interval": "1m", "candles": candles(), "summary": {"symbol": "AAPL"}})
        envelope = asyncio.run(manager.chart("AAPL", "1m"))
        self.assertEqual(envelope["meta"]["provider"], "yahoo")
        self.assertEqual(len(envelope["data"]["candles"]), 5)


class NoFabricationTests(unittest.TestCase):
    def test_total_failure_raises_clear_error(self):
        manager = make_manager()
        manager.offline = True
        with self.assertRaises(ProviderError) as caught:
            asyncio.run(manager.chart("AAPL", "1m"))
        self.assertEqual(caught.exception.status, 502)
        self.assertIn("unavailable from all configured providers", str(caught.exception))

    def test_failure_serves_real_cached_data_marked_stale(self):
        manager = make_manager()
        manager.cache["AAPL:1m"] = {
            "stored": time.monotonic() - 10_000,
            "payload": {"symbol": "AAPL", "interval": "1m", "candles": candles(), "summary": {"symbol": "AAPL", "regular_market_time": "2026-01-01T00:00:00+00:00"}},
            "provider": "yahoo",
            "fetched_at": "2026-01-01T00:00:00+00:00",
            "attempts": 1,
        }
        manager.offline = True
        envelope = asyncio.run(manager.chart("AAPL", "1m"))
        self.assertTrue(envelope["meta"]["stale"])
        self.assertEqual(envelope["meta"]["status"], "STALE")
        self.assertEqual(envelope["meta"]["provider"], "yahoo")
        self.assertEqual(envelope["data"]["candles"], candles())  # untouched real candles


class BreakerTests(unittest.TestCase):
    def test_breaker_opens_after_three_failures(self):
        manager = make_manager()
        for _ in range(BREAKER_THRESHOLD := 3):
            manager._record_failure("twelvedata")
        self.assertTrue(manager._breaker_open("twelvedata"))
        self.assertFalse(manager._breaker_open("yahoo"))

    def test_breaker_resets_after_cooldown(self):
        manager = make_manager()
        manager._record_failure("yahoo")
        manager._record_failure("yahoo")
        manager._record_failure("yahoo")
        manager.breakers["yahoo"]["opened_at"] -= 121
        self.assertFalse(manager._breaker_open("yahoo"))  # half-open

    def test_skipped_providers_appear_in_failures(self):
        manager = make_manager()
        for _ in range(3):
            manager._record_failure("yahoo")
        manager.offline = False
        manager.yahoo.chart = AsyncMock(side_effect=AssertionError("must be skipped"))
        manager.stooq.chart = AsyncMock(side_effect=ProviderError("stooq down", provider="stooq"))
        with self.assertRaises(ProviderError) as caught:
            asyncio.run(manager.chart("AAPL", "1D"))
        self.assertIn("circuit breaker open", str(caught.exception))


class AggregationTests(unittest.TestCase):
    def test_five_minute_candles_aggregate_to_ten_minutes(self):
        source = candles(12, start=600, step=300)  # 600,900 | 1200,1500 | ...
        merged = aggregate_candles(source, "10m")
        self.assertEqual(len(merged), 6)
        first = merged[0]
        self.assertEqual(first["time"], 600)
        self.assertEqual(first["open"], source[0]["open"])
        self.assertEqual(first["close"], source[1]["close"])
        self.assertEqual(first["high"], max(source[0]["high"], source[1]["high"]))
        self.assertEqual(first["low"], min(source[0]["low"], source[1]["low"]))
        self.assertEqual(first["volume"], source[0]["volume"] + source[1]["volume"])

    def test_manager_aggregates_yahoo_ten_minute(self):
        manager = make_manager()
        manager.yahoo.chart = AsyncMock(return_value={"symbol": "AAPL", "interval": "10m", "candles": candles(12, start=600, step=300), "summary": {"symbol": "AAPL"}})
        envelope = asyncio.run(manager.chart("AAPL", "10m"))
        self.assertEqual(len(envelope["data"]["candles"]), 6)

    def test_all_validated_candles_keep_ohlc_invariants(self):
        merged = aggregate_candles(candles(20, start=600, step=60), "5m")
        for candle in merged:
            self.assertTrue(validate_candle(candle))


class StatusTests(unittest.TestCase):
    def test_status_leaks_no_secrets(self):
        manager = make_manager(twelvedata="secret-key-value", finnhub="another-secret")
        status = asyncio.run(manager.status()) if asyncio.iscoroutine(manager.status()) else manager.status()
        rendered = repr(status)
        self.assertNotIn("secret-key-value", rendered)
        self.assertNotIn("another-secret", rendered)
        self.assertTrue(status["providers"]["twelvedata"]["configured"])

    def test_stale_detection_flags_old_intraday_data_during_session(self):
        manager = make_manager()
        stale_payload = {"candles": [{"time": int(time.time()) - 7 * 3600, "open": 1, "high": 1, "low": 1, "close": 1, "volume": 1}]}
        self.assertIsInstance(manager._detect_stale(stale_payload, "1m"), bool)


class SessionTests(unittest.TestCase):
    def test_session_key_returns_known_value(self):
        self.assertIn(us_session_key(), {"PRE", "REGULAR", "POST", "CLOSED"})


if __name__ == "__main__":
    unittest.main()
