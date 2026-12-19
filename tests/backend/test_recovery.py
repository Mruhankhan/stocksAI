"""Regression tests for the 2026-12 recovery session.

Each test pins a defect that was found while running the app against real
providers (see docs/handoffs/PROJECT_RECOVERY_AUDIT.md). All tests are hermetic: the
provider HTTP layer is replaced by recorded-shape payloads.
"""
import asyncio
import math
import random
import sys
import time
import unittest
from datetime import date, datetime, timezone
from pathlib import Path
from unittest.mock import AsyncMock

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from backend.providers.base import (  # noqa: E402
    ProviderError, aggregate_calendar, align_daily_candles, looks_like_html, make_session,
    normalize_symbol, session_open_timestamp, trading_date_of, yahoo_symbol,
)
from backend.providers.manager import ProviderManager  # noqa: E402
from backend.providers.nasdaq import NasdaqProvider, _number  # noqa: E402
from backend.providers.stooq import StooqProvider  # noqa: E402
from backend.providers.yahoo import YahooProvider  # noqa: E402
from backend.research.data import dividend_back_adjust  # noqa: E402
from backend.research.evidence import assess_evidence  # noqa: E402
from backend.research.metrics import excess_kurtosis, kurtosis, skewness  # noqa: E402
from backend.research.strategy import CostModel, StrategyParams, run_ema_crossover  # noqa: E402
from backend.research.stress import break_even_cost  # noqa: E402
from backend.research.validation import run_walk_forward  # noqa: E402


def run(coro):
    return asyncio.run(coro)


def daily_candles(count, start=date(2024, 1, 2), seed=3, drift=0.0004):
    rng = random.Random(seed)
    candles = []
    price = 100.0
    day = start.toordinal()
    while len(candles) < count:
        current = date.fromordinal(day)
        day += 1
        if current.weekday() >= 5:
            continue
        change = drift + rng.gauss(0, 0.012)
        open_ = price
        close = max(1.0, price * (1 + change))
        high = max(open_, close) * (1 + abs(rng.gauss(0, 0.004)))
        low = min(open_, close) * (1 - abs(rng.gauss(0, 0.004)))
        candles.append({"time": session_open_timestamp(current), "open": open_, "high": high, "low": low, "close": close, "volume": 1_000_000})
        price = close
    return candles


# ---------------------------------------------------------------- providers
class SessionTests(unittest.TestCase):
    def test_sessions_honour_proxy_environment(self):
        async def scenario():
            session = make_session()
            try:
                return session.trust_env
            finally:
                await session.close()
        self.assertTrue(run(scenario()))


class SymbolTests(unittest.TestCase):
    def test_normalization_is_canonical(self):
        self.assertEqual(normalize_symbol(" brk-b "), "BRK.B")
        self.assertEqual(normalize_symbol("BRK/B"), "BRK.B")
        self.assertEqual(normalize_symbol("aapl"), "AAPL")
        self.assertEqual(normalize_symbol("^gspc"), "^GSPC")
        self.assertEqual(normalize_symbol("<script>"), "SCRIPT")
        self.assertEqual(yahoo_symbol("BRK.B"), "BRK-B")
        self.assertEqual(yahoo_symbol("^GSPC"), "^GSPC")


class AlignmentTests(unittest.TestCase):
    def test_providers_align_to_the_same_session_open_timestamp(self):
        trading_day = date(2026, 12, 4)
        expected = session_open_timestamp(trading_day)
        midnight_utc = int(datetime(2026, 12, 4, tzinfo=timezone.utc).timestamp())       # Stooq/Nasdaq/Twelve Data
        yahoo_open = expected                                                              # Yahoo
        massive_midnight_et = int(datetime(2026, 12, 4, 5, tzinfo=timezone.utc).timestamp())  # Massive
        for stamp in (midnight_utc, yahoo_open, massive_midnight_et):
            self.assertEqual(trading_date_of(stamp), trading_day)
        aligned = align_daily_candles([
            {"time": midnight_utc, "open": 1, "high": 1, "low": 1, "close": 1, "volume": 1},
        ])
        self.assertEqual(aligned[0]["time"], expected)

    def test_daylight_saving_is_respected(self):
        winter = datetime.fromtimestamp(session_open_timestamp(date(2026, 1, 5)), tz=timezone.utc)
        summer = datetime.fromtimestamp(session_open_timestamp(date(2026, 7, 6)), tz=timezone.utc)
        self.assertEqual((winter.hour, winter.minute), (14, 30))
        self.assertEqual((summer.hour, summer.minute), (13, 30))

    def test_calendar_aggregation_builds_weekly_and_monthly_bars(self):
        candles = daily_candles(45)
        weekly = aggregate_calendar(candles, "1W")
        monthly = aggregate_calendar(candles, "1M")
        self.assertEqual(sum(1 for _ in weekly), len({tuple(datetime.fromtimestamp(c["time"]).isocalendar()[:2]) for c in candles}))
        self.assertEqual(weekly[0]["open"], candles[0]["open"])
        self.assertAlmostEqual(sum(c["volume"] for c in monthly), sum(c["volume"] for c in candles))
        self.assertEqual(aggregate_calendar(weekly, "1W"), weekly)  # idempotent


class HtmlChallengeTests(unittest.TestCase):
    def test_challenge_pages_are_detected(self):
        self.assertTrue(looks_like_html('<!DOCTYPE html><html><script>proof()</script>'))
        self.assertTrue(looks_like_html("  <html><body>"))
        self.assertFalse(looks_like_html("Date,Open,High,Low,Close,Volume\n"))
        self.assertFalse(looks_like_html('{"chart":{}}'))


class YahooTests(unittest.TestCase):
    def _payload(self, symbol="SPY", meta=None, timestamps=None, closes=None):
        timestamps = timestamps or [session_open_timestamp(date(2026, 12, day)) for day in (2, 3, 4)]
        closes = closes or [738.86, 739.18, 728.08]
        return {"chart": {"error": None, "result": [{
            "meta": {"symbol": symbol, "regularMarketPrice": closes[-1], "chartPreviousClose": 728.32,
                     "regularMarketTime": timestamps[-1] + 6 * 3600 + 1800, **(meta or {})},
            "timestamp": timestamps,
            "indicators": {"quote": [{"open": closes, "high": [c + 1 for c in closes], "low": [c - 1 for c in closes],
                                      "close": closes, "volume": [1, 2, 3]}]},
        }]}}

    def test_previous_close_never_uses_chart_previous_close(self):
        provider = YahooProvider({})
        provider.request = AsyncMock(return_value=self._payload())
        quote = run(provider.quote("SPY"))
        self.assertAlmostEqual(quote["previous_close"], 739.18)  # not 728.32 (range start)

    def test_unknown_symbol_is_not_found(self):
        provider = YahooProvider({})
        provider.request = AsyncMock(return_value={"chart": {"result": None, "error": {"code": "Not Found", "description": "No data found, symbol may be delisted"}}})
        with self.assertRaises(ProviderError) as context:
            run(provider.chart("ZZZZQ", "1D"))
        self.assertEqual(context.exception.kind, "not_found")

    def test_mismatched_symbol_is_rejected(self):
        provider = YahooProvider({})
        provider.request = AsyncMock(return_value=self._payload(symbol="SPYG"))
        with self.assertRaises(ProviderError) as context:
            run(provider.chart("SPY", "1D"))
        self.assertEqual(context.exception.kind, "invalid")

    def test_second_host_is_tried_when_first_fails(self):
        provider = YahooProvider({})
        provider.request = AsyncMock(side_effect=[ProviderError("down", provider="yahoo", kind="network"), self._payload()])
        payload = run(provider.chart("SPY", "1D"))
        self.assertEqual(len(payload["candles"]), 3)
        self.assertIn("query2", provider.request.call_args_list[1].args[0])

    def test_unsupported_interval(self):
        with self.assertRaises(ProviderError) as context:
            run(YahooProvider({}).chart("SPY", "7m"))
        self.assertEqual(context.exception.kind, "unsupported")


class NasdaqTests(unittest.TestCase):
    ROWS = {"data": {"symbol": "SPY", "tradesTable": {"rows": [
        {"date": "12/04/2026", "close": "$728.08", "volume": "54,081,270", "open": "734.11", "high": "736.20", "low": "725.665"},
        {"date": "12/03/2026", "close": "739.18", "volume": "36,769,550", "open": "733.10", "high": "740.735", "low": "732.98"},
        {"date": "12/02/2026", "close": "N/A", "volume": "1", "open": "1", "high": "1", "low": "1"},
    ]}}, "status": {"rCode": 200}}
    MISSING = {"data": None, "status": {"rCode": 400, "bCodeMessage": [{"code": 1001, "errorMessage": "Symbol not exists."}]}}

    def test_number_parsing(self):
        self.assertEqual(_number("$1,234.50"), 1234.5)
        self.assertIsNone(_number("N/A"))

    def test_daily_rows_are_parsed_sorted_and_aligned(self):
        provider = NasdaqProvider({})
        provider.request = AsyncMock(return_value=self.ROWS)
        candles = run(provider.daily("SPY"))
        self.assertEqual([c["close"] for c in candles], [739.18, 728.08])
        self.assertEqual(candles[-1]["time"], session_open_timestamp(date(2026, 12, 4)))
        self.assertEqual(candles[-1]["volume"], 54081270)

    def test_etf_asset_class_is_retried_and_remembered(self):
        provider = NasdaqProvider({})
        provider.request = AsyncMock(side_effect=[self.MISSING, self.ROWS, self.ROWS])
        run(provider.daily("SPY"))
        self.assertIn("assetclass=stocks", provider.request.call_args_list[0].args[0])
        self.assertIn("assetclass=etf", provider.request.call_args_list[1].args[0])
        run(provider.daily("SPY"))
        self.assertIn("assetclass=etf", provider.request.call_args_list[2].args[0])

    def test_missing_symbol_is_not_found(self):
        provider = NasdaqProvider({})
        provider.request = AsyncMock(return_value=self.MISSING)
        with self.assertRaises(ProviderError) as context:
            run(provider.daily("ZZZZQ"))
        self.assertEqual(context.exception.kind, "not_found")

    def test_intraday_is_unsupported(self):
        with self.assertRaises(ProviderError) as context:
            run(NasdaqProvider({}).chart("SPY", "5m"))
        self.assertEqual(context.exception.kind, "unsupported")


class StooqTests(unittest.TestCase):
    def test_requires_key_and_maps_weekly_interval(self):
        provider = StooqProvider({})
        provider.api_key = ""
        self.assertFalse(provider.available)
        provider.api_key = "k"
        provider.request = AsyncMock(return_value="Date,Open,High,Low,Close,Volume\n2026-12-04,1,2,0.5,1.5,10\n")
        payload = run(provider.chart("BRK.B", "1W"))
        url = provider.request.call_args.args[0]
        self.assertIn("s=brk-b.us", url)
        self.assertIn("i=w", url)
        self.assertEqual(payload["candles"][0]["time"], session_open_timestamp(date(2026, 12, 4)))

    def test_quota_message_is_rate_limit(self):
        provider = StooqProvider({})
        provider.api_key = "k"
        provider.request = AsyncMock(return_value="Exceeded the daily hits limit")
        with self.assertRaises(ProviderError) as context:
            run(provider.chart("AAPL", "1D"))
        self.assertEqual(context.exception.kind, "rate_limit")


class NotFoundBreakerTests(unittest.TestCase):
    def _manager(self):
        manager = ProviderManager({})
        for name in ("twelvedata", "massive", "finnhub"):
            getattr(manager, name).api_key = ""
        manager.stooq.api_key = ""
        return manager

    def test_unknown_symbols_do_not_open_the_breaker(self):
        manager = self._manager()
        manager.yahoo.chart = AsyncMock(side_effect=ProviderError("x", provider="yahoo", kind="not_found", status=404, retryable=False))
        manager.nasdaq.chart = AsyncMock(side_effect=ProviderError("x", provider="nasdaq", kind="not_found", status=404, retryable=False))
        for symbol in ("BAD1", "BAD2", "BAD3", "BAD4"):
            with self.assertRaises(ProviderError) as context:
                run(manager.chart(symbol, "1D"))
            self.assertEqual(context.exception.status, 404)
        self.assertFalse(manager._breaker_open("yahoo"))
        self.assertFalse(manager._breaker_open("nasdaq"))

    def test_unsupported_interval_is_422(self):
        with self.assertRaises(ProviderError) as context:
            run(self._manager().chart("AAPL", "7m"))
        self.assertEqual(context.exception.status, 422)

    def test_response_labels_symbol_interval_and_freshness(self):
        manager = self._manager()
        from datetime import timedelta
        candles = [c for c in daily_candles(10, start=date.today() - timedelta(days=13)) if c["time"] <= time.time()]
        midnight = [dict(c, time=int(datetime.combine(trading_date_of(c["time"]), datetime.min.time(), tzinfo=timezone.utc).timestamp())) for c in candles]
        manager.yahoo.chart = AsyncMock(return_value={"candles": midnight, "delayed": True, "sourceInterval": "1D"})
        envelope = run(manager.chart("brk-b", "1D"))
        meta = envelope["meta"]
        self.assertEqual(meta["symbol"], "BRK.B")
        self.assertEqual(meta["freshness"], "delayed")
        self.assertEqual([c["time"] for c in envelope["data"]["candles"]], [c["time"] for c in candles])
        cached = run(manager.chart("BRK.B", "1D"))
        self.assertEqual(cached["meta"]["freshness"], "cached")

    def test_keyless_quote_chain_uses_yahoo_then_nasdaq(self):
        manager = self._manager()
        manager.yahoo.quote = AsyncMock(side_effect=ProviderError("down", provider="yahoo", kind="network"))
        manager.nasdaq.quote = AsyncMock(return_value={"current_price": 10.0, "previous_close": 9.0})
        summary, source = run(manager.summary("SPY"))
        self.assertEqual(source["provider"], "nasdaq")
        self.assertTrue(summary["delayed"])
        self.assertFalse(source["realtime"])
        _, again = run(manager.summary("SPY"))
        self.assertTrue(again["cached"])
        self.assertEqual(manager.nasdaq.quote.await_count, 1)


# ----------------------------------------------------------------- research
class MomentTests(unittest.TestCase):
    def test_kurtosis_of_a_normal_sample_is_near_three(self):
        rng = random.Random(7)
        values = [rng.gauss(0, 1) for _ in range(20000)]
        self.assertAlmostEqual(kurtosis(values), 3.0, delta=0.15)
        self.assertAlmostEqual(excess_kurtosis(values), 0.0, delta=0.15)
        self.assertAlmostEqual(skewness(values), 0.0, delta=0.05)

    def test_kurtosis_matches_hand_computed_value(self):
        # G2 for [1,2,3,4,10] computed by hand from the textbook formula.
        values = [1.0, 2.0, 3.0, 4.0, 10.0]
        n, m = 5, 4.0
        s2 = sum((v - m) ** 2 for v in values) / (n - 1)
        fourth = sum((v - m) ** 4 for v in values)
        expected = n * (n + 1) / ((n - 1) * (n - 2) * (n - 3)) * fourth / s2 ** 2 - 3 * (n - 1) ** 2 / ((n - 2) * (n - 3))
        self.assertAlmostEqual(excess_kurtosis(values), expected)
        self.assertAlmostEqual(excess_kurtosis(values), 3.152)

    def test_kurtosis_is_never_below_the_theoretical_minimum(self):
        rng = random.Random(1)
        for _ in range(20):
            values = [rng.uniform(-1, 1) for _ in range(500)]
            self.assertGreater(kurtosis(values), 1.0)


class DividendAdjustmentTests(unittest.TestCase):
    def test_back_adjustment_is_deterministic_and_anchored_to_last_bar(self):
        candles = daily_candles(6)
        dividends = {"x": {"date": candles[3]["time"], "amount": 1.0}}
        adjusted = dividend_back_adjust(candles, dividends)
        factor = 1 - 1.0 / candles[2]["close"]
        for index in range(3):
            self.assertAlmostEqual(adjusted[index]["close"], candles[index]["close"] * factor)
        for index in range(3, 6):
            self.assertEqual(adjusted[index]["close"], candles[index]["close"])
        self.assertEqual(adjusted, dividend_back_adjust(candles, dividends))
        self.assertEqual(candles[0]["close"], daily_candles(6)[0]["close"])  # input untouched


class WalkForwardTests(unittest.TestCase):
    def test_long_slow_ema_with_short_test_windows_runs(self):
        candles = daily_candles(700)
        params = StrategyParams(fast=10, slow=100)
        result = run_walk_forward(candles, CostModel(), params, grid_spec={"fastValues": [10], "slowValues": [100]},
                                  train_bars=252, test_bars=63)
        self.assertGreater(result["aggregate"]["evaluatedFolds"], 0)

    def test_warmup_never_trades_before_the_window(self):
        candles = daily_candles(400)
        params = StrategyParams(fast=5, slow=50)
        window = candles[300:]
        result = run_ema_crossover(window, params, CostModel(), warmup_candles=candles[:300])
        first = window[0]["time"]
        self.assertTrue(all(trade["entryTime"] >= first for trade in result.trades))
        self.assertEqual(result.equity[0]["time"], first)

    def test_warmup_window_does_not_depend_on_future_bars(self):
        candles = daily_candles(400)
        params = StrategyParams(fast=5, slow=50)
        short = run_ema_crossover(candles[300:350], params, CostModel(), warmup_candles=candles[:300])
        longer = run_ema_crossover(candles[300:400], params, CostModel(), warmup_candles=candles[:300])
        early = [trade for trade in longer.trades if trade["exitIndex"] < 49]
        self.assertEqual([t["entryTime"] for t in early], [t["entryTime"] for t in short.trades if t["exitReason"] != "end-of-data" and t["exitIndex"] < 49])

    def test_fold_cap_is_applied_before_aggregation(self):
        candles = daily_candles(900)
        result = run_walk_forward(candles, CostModel(), StrategyParams(fast=5, slow=20),
                                  grid_spec={"fastValues": [5], "slowValues": [20]}, train_bars=120, test_bars=20, max_folds=5)
        self.assertEqual(len(result["folds"]), 5)
        self.assertEqual(result["aggregate"]["evaluatedFolds"], 5)
        self.assertGreater(result["aggregate"]["availableFolds"], 5)
        self.assertEqual(result["folds"][-1]["test"]["endIndex"], 899 - (900 - 120) % 20)


class BreakEvenTests(unittest.TestCase):
    def test_break_even_cost_removes_the_profit_exactly(self):
        candles = daily_candles(600, drift=0.0015)
        params = StrategyParams(fast=5, slow=20)
        costs = CostModel(fee_bps=1, spread_bps=4, slippage_bps=1)
        result = break_even_cost(candles, params, costs, tolerance=0.001)
        if not result["supported"]:
            self.skipTest("synthetic sample unprofitable")
        self.assertAlmostEqual(result["configuredOneWayBps"], 4 / 2 + 1)
        total = result["breakEvenOneWayBps"]
        self.assertAlmostEqual(total, result["configuredOneWayBps"] + result["additionalOneWayBps"])
        # Charging exactly the break-even per-side cost leaves ~zero net profit.
        at_break_even = run_ema_crossover(candles, params, CostModel(fee_bps=1, spread_bps=4, slippage_bps=1 + result["additionalOneWayBps"]))
        net = sum(trade["netPnl"] for trade in at_break_even.trades)
        self.assertLess(abs(net), 0.02 * result["netProfitAtBaseCost"])


class HashCanonicalizationTests(unittest.TestCase):
    def test_equal_numbers_hash_equally(self):
        from backend.research.experiment import hash_payload
        self.assertEqual(hash_payload({"fee": 5, "x": [1.0, 2]}), hash_payload({"fee": 5.0, "x": [1, 2.0]}))
        self.assertNotEqual(hash_payload({"fee": 5}), hash_payload({"fee": 5.01}))
        self.assertEqual(hash_payload({"v": 0.1 + 0.2}), hash_payload({"v": 0.3}))


class EvidenceTests(unittest.TestCase):
    def _results(self, **overrides):
        results = {
            "walkForward": {"aggregate": {"outOfSampleMetrics": {"sharpe": 0.8}, "positiveFoldRatio": 0.7, "evaluatedFolds": 10}},
            "statistics": {
                "deflatedSharpeRatio": {"supported": True, "deflatedSharpeRatio": 0.97, "nTrials": 16},
                "probabilityOfBacktestOverfitting": {"supported": True, "pbo": 0.2},
                "permutationTest": {"pValue": 0.01},
            },
            "nullStrategy": {"supported": True, "pValue": 0.01, "iterations": 500},
            "stress": {"scenarios": [{"name": "base", "metrics": {"totalReturn": 0.5}}, {"name": "worst", "metrics": {"totalReturn": 0.1}}]},
            "benchmark": {"excessTotalReturn": 0.2},
        }
        results.update(overrides)
        return results

    def test_never_claims_proof(self):
        evidence = assess_evidence(self._results(), [])
        self.assertEqual(evidence["label"], "consistent-with-edge")
        self.assertFalse(evidence["provesEdge"])
        self.assertIn("NOT proof", evidence["explanation"])

    def test_failed_null_blocks_the_positive_label(self):
        evidence = assess_evidence(self._results(nullStrategy={"supported": True, "pValue": 0.6, "iterations": 200}), [])
        self.assertEqual(evidence["label"], "no-reliable-edge")
        self.assertIn("randomEntryNull", evidence["failedChecks"])

    def test_insufficient_samples_dominate(self):
        evidence = assess_evidence(self._results(), [{"label": "trades", "sufficient": False}])
        self.assertEqual(evidence["label"], "insufficient-data")

    def test_missing_core_analysis_is_incomplete(self):
        results = self._results()
        del results["nullStrategy"]
        self.assertEqual(assess_evidence(results, [])["label"], "incomplete")


if __name__ == "__main__":
    unittest.main()
