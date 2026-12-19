"""Tests for the StocksAI quantitative research & validation engine.

Covers (all offline unless a test is explicitly marked as a live integration
test):

* cross-language parity with the browser backtesting engine (golden fixture),
* look-ahead protection, chronological splitting and walk-forward construction,
* parameter sensitivity, heatmaps and deterministic selection,
* bootstrap confidence intervals, permutation tests, PSR, DSR and PBO,
* Monte Carlo trade/block bootstraps and the random-entry null strategy,
* execution-cost stress testing and break-even cost,
* causal market-regime classification,
* real historical data handling (adjustment, windowing, provenance, hashing),
* the HTTP contract of ``/api/research`` (with a stubbed data service),
* reproducibility of an experiment record.

Run with:  python -m unittest discover -s tests -p "test_*.py"
"""
import asyncio
import json
import math
import os
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from backend.research import ENGINE_NAME, ENGINE_VERSION  # noqa: E402
from backend.research.api import router  # noqa: E402
from backend.research.contracts import ExperimentRequest, HistoryRequest  # noqa: E402
from backend.research.data import HistoricalDataError, HistoricalDataService, content_hash  # noqa: E402
from backend.research.experiment import ExperimentStore, hash_payload, run_experiment  # noqa: E402
from backend.research.metrics import daily_periodic_equity, periodic_returns  # noqa: E402
from backend.research.montecarlo import block_bootstrap, random_entry_null, trade_bootstrap  # noqa: E402
from backend.research.regimes import classify_regimes, performance_by_regime  # noqa: E402
from backend.research.sensitivity import build_grid, build_heatmap, evaluate_grid, select_best, stability_summary  # noqa: E402
from backend.research.splits import chronological_splits, walk_forward_folds  # noqa: E402
from backend.research.statistics import (  # noqa: E402
    bootstrap_ci,
    bootstrap_difference_ci,
    deflated_sharpe_ratio,
    expected_max_sharpe,
    permutation_test,
    probability_of_backtest_overfitting,
    probabilistic_sharpe_ratio,
)
from backend.research.strategy import CostModel, ResearchInputError, StrategyParams, run_buy_and_hold, run_ema_crossover  # noqa: E402
from backend.research.stress import break_even_cost, default_scenarios, run_stress  # noqa: E402
from backend.research.validation import (  # noqa: E402
    benchmark_comparison,
    run_cross_asset,
    run_cross_period,
    run_split_validation,
    run_walk_forward,
)

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"


def load_fixture(name):
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


def make_candles(count=260, start=1_500_000_000, drift=0.0004, seed=7):
    """Deterministic pseudo-random daily candles (test data, never research data)."""
    import random

    rng = random.Random(seed)
    candles = []
    price = 100.0
    for index in range(count):
        change = drift + (rng.random() - 0.5) * 0.03
        open_ = price
        close = max(5.0, open_ * (1 + change))
        high = max(open_, close) * (1 + rng.random() * 0.008)
        low = min(open_, close) * (1 - rng.random() * 0.008)
        candles.append(
            {
                "time": start + index * 86400,
                "open": open_,
                "high": high,
                "low": low,
                "close": close,
                "volume": 1_000_000 + rng.random() * 500_000,
            }
        )
        price = close
    return candles


def run_async(coroutine):
    return asyncio.run(coroutine)


# --------------------------------------------------------------------- parity
class EngineParityTests(unittest.TestCase):
    """The research engine must agree with the browser engine bar for bar."""

    def setUp(self):
        self.fixture = load_fixture("ema_parity.json")
        self.params = self.fixture["params"]
        self.candles = self.fixture["candles"]

    def _run(self):
        return run_ema_crossover(
            self.candles,
            StrategyParams(
                fast=self.params["fast"],
                slow=self.params["slow"],
                stop_loss=self.params["stopLoss"],
                take_profit=self.params["takeProfit"],
                position_size=self.params["positionSize"],
                initial_capital=self.params["initialCapital"],
                annualization=self.params["annualization"],
            ),
            CostModel(fee_bps=self.params["feeBps"], slippage_bps=self.params["slippageBps"]),
        )

    def test_trade_ledger_matches_the_golden_fixture(self):
        expected = self.fixture["expected"]
        result = self._run()
        self.assertEqual(len(result.trades), len(expected["trades"]))
        for trade, reference in zip(result.trades, expected["trades"]):
            self.assertEqual(trade["entryIndex"], reference["entryIndex"])
            self.assertEqual(trade["exitIndex"], reference["exitIndex"])
            self.assertEqual(trade["exitReason"], reference["exitReason"])
            self.assertAlmostEqual(trade["entryPrice"], reference["entryPrice"], places=9)
            self.assertAlmostEqual(trade["exitPrice"], reference["exitPrice"], places=9)
            self.assertAlmostEqual(trade["netPnl"], reference["netPnl"], places=6)
            self.assertAlmostEqual(trade["return"], reference["return"], places=9)

    def test_equity_curve_matches_the_golden_fixture(self):
        expected = self.fixture["expected"]
        result = self._run()
        self.assertEqual(len(result.equity), len(expected["equity"]))
        for point, reference in zip(result.equity, expected["equity"]):
            self.assertAlmostEqual(point["value"], reference, places=6)

    def test_metrics_match_the_golden_fixture(self):
        expected = self.fixture["expected"]["metrics"]
        result = self._run()
        for key, reference in expected.items():
            self.assertAlmostEqual(result.metrics[key], reference, places=9, msg=key)

    def test_fixture_covers_every_exit_path(self):
        reasons = {trade["exitReason"] for trade in self._run().trades}
        self.assertIn("stop-loss", reasons)
        self.assertIn("take-profit", reasons)
        self.assertIn("crossover", reasons)
        self.assertIn("end-of-data", reasons)


# ------------------------------------------------------------------- strategy
class StrategyTests(unittest.TestCase):
    def test_signals_never_use_future_bars(self):
        candles = make_candles(200)
        base = run_ema_crossover(candles, StrategyParams(fast=5, slow=20), CostModel())
        mutated = [dict(candle) for candle in candles]
        for candle in mutated[100:]:
            candle["open"] *= 1.5
            candle["high"] *= 1.5
            candle["low"] *= 1.5
            candle["close"] *= 1.5
        changed = run_ema_crossover(mutated, StrategyParams(fast=5, slow=20), CostModel())
        for index in range(0, 100):
            self.assertAlmostEqual(base.equity[index]["value"], changed.equity[index]["value"], places=8)
        for index, trade in enumerate(base.trades):
            if trade["exitIndex"] < 100:
                self.assertEqual(changed.trades[index]["entryIndex"], trade["entryIndex"])
                self.assertEqual(changed.trades[index]["exitIndex"], trade["exitIndex"])

    def test_costs_reduce_the_result(self):
        candles = make_candles(300)
        cheap = run_ema_crossover(candles, StrategyParams(fast=5, slow=20), CostModel(fee_bps=0, slippage_bps=0))
        expensive = run_ema_crossover(candles, StrategyParams(fast=5, slow=20), CostModel(fee_bps=25, slippage_bps=25))
        self.assertLess(expensive.metrics["totalReturn"], cheap.metrics["totalReturn"])
        self.assertGreater(sum(trade["fees"] for trade in expensive.trades), 0)

    def test_spread_is_charged_on_both_sides(self):
        candles = make_candles(200)
        plain = run_ema_crossover(candles, StrategyParams(fast=5, slow=20), CostModel(fee_bps=0, slippage_bps=0, spread_bps=0))
        spread = run_ema_crossover(candles, StrategyParams(fast=5, slow=20), CostModel(fee_bps=0, slippage_bps=0, spread_bps=20))
        self.assertLess(spread.metrics["totalReturn"], plain.metrics["totalReturn"])
        if plain.trades and spread.trades:
            self.assertGreater(spread.trades[0]["entryPrice"], plain.trades[0]["entryPrice"])
            self.assertLess(spread.trades[0]["exitPrice"], plain.trades[0]["exitPrice"])

    def test_liquidity_cap_triggers_partial_fills(self):
        candles = make_candles(300, seed=11)
        capped = run_ema_crossover(
            candles,
            StrategyParams(fast=5, slow=20),
            CostModel(participation_rate=0.00005, partial_fill_bars=3),
        )
        self.assertTrue(capped.trades)
        self.assertTrue(any(trade["partialFill"] for trade in capped.trades))
        self.assertTrue(any(len(trade["entryFills"]) > 1 for trade in capped.trades))

    def test_invalid_inputs_are_rejected(self):
        candles = make_candles(60)
        with self.assertRaises(ResearchInputError):
            run_ema_crossover(candles, StrategyParams(fast=20, slow=5), CostModel())
        with self.assertRaises(ResearchInputError):
            run_ema_crossover(candles[:3], StrategyParams(fast=1, slow=2), CostModel())
        with self.assertRaises(ResearchInputError):
            run_ema_crossover(candles, StrategyParams(fast=5, slow=20), CostModel(fee_bps=-1))
        broken = [dict(candle) for candle in candles]
        broken[10]["close"] = math.nan
        with self.assertRaises(ResearchInputError):
            run_ema_crossover(broken, StrategyParams(fast=5, slow=20), CostModel())

    def test_buy_and_hold_benchmark_is_calculated(self):
        candles = make_candles(120)
        params = StrategyParams(position_size=1.0)
        result = run_buy_and_hold(candles, params, CostModel(fee_bps=0, slippage_bps=0))
        expected = candles[-1]["close"] / candles[0]["open"] - 1
        self.assertAlmostEqual(result.metrics["totalReturn"], expected, places=6)
        self.assertEqual(result.metrics["totalTrades"], 1)

    def test_buy_and_hold_keeps_the_uninvested_cash(self):
        candles = make_candles(120)
        result = run_buy_and_hold(candles, StrategyParams(position_size=0.5), CostModel(fee_bps=0, slippage_bps=0))
        expected = 0.5 + 0.5 * candles[-1]["close"] / candles[0]["open"] - 1
        self.assertAlmostEqual(result.metrics["totalReturn"], expected, places=6)

    def test_runs_are_deterministic(self):
        candles = make_candles(150)
        first = run_ema_crossover(candles, StrategyParams(fast=5, slow=20), CostModel())
        second = run_ema_crossover(candles, StrategyParams(fast=5, slow=20), CostModel())
        self.assertEqual(json.dumps(first.to_payload(), default=str), json.dumps(second.to_payload(), default=str))


# --------------------------------------------------------------------- splits
class SplitTests(unittest.TestCase):
    def test_splits_are_contiguous_and_chronological(self):
        candles = make_candles(300)
        split = chronological_splits(candles, 0.6, 0.2, 0.2)
        segments = split["segments"]
        self.assertEqual([item["name"] for item in segments], ["in_sample", "validation", "out_of_sample"])
        self.assertEqual(segments[0]["startIndex"], 0)
        self.assertEqual(segments[-1]["endIndex"], len(candles) - 1)
        for previous, current in zip(segments, segments[1:]):
            self.assertEqual(previous["endIndex"] + 1, current["startIndex"])
            self.assertLess(previous["endTime"], current["startTime"])
        self.assertEqual(sum(item["bars"] for item in segments), len(candles))

    def test_split_fractions_must_sum_to_one(self):
        with self.assertRaises(ResearchInputError):
            chronological_splits(make_candles(100), 0.5, 0.2, 0.2)

    def test_rolling_and_anchored_folds_never_overlap(self):
        candles = make_candles(400)
        rolling = walk_forward_folds(candles, train_bars=100, test_bars=50, step=50, anchored=False)
        anchored = walk_forward_folds(candles, train_bars=100, test_bars=50, step=50, anchored=True)
        self.assertTrue(rolling["folds"])
        self.assertTrue(anchored["folds"])
        for folds in (rolling["folds"], anchored["folds"]):
            previous_end = -1
            for fold in folds:
                self.assertLess(fold["train"]["endIndex"], fold["test"]["startIndex"])
                self.assertGreater(fold["test"]["startIndex"], previous_end)
                previous_end = fold["test"]["endIndex"]
        self.assertEqual(rolling["folds"][0]["train"]["startIndex"], 0)
        self.assertEqual(rolling["folds"][1]["train"]["startIndex"], 50)
        self.assertEqual(anchored["folds"][0]["train"]["startIndex"], 0)
        self.assertEqual(anchored["folds"][1]["train"]["endIndex"], rolling["folds"][1]["train"]["endIndex"])

    def test_walk_forward_requires_a_reasonable_window(self):
        with self.assertRaises(ResearchInputError):
            walk_forward_folds(make_candles(100), train_bars=1, test_bars=10)


# ---------------------------------------------------------------- sensitivity
class SensitivityTests(unittest.TestCase):
    def test_grid_skips_invalid_period_combinations(self):
        built = build_grid([5, 20], [10, 30])
        self.assertEqual(len(built["grid"]), 3)
        self.assertEqual(built["skippedCombinations"], 1)

    def test_heatmap_axes_and_values_line_up(self):
        candles = make_candles(220)
        grid = build_grid([5, 9], [20, 30])["grid"]
        cells = evaluate_grid(candles, grid, CostModel(), StrategyParams())
        heatmap = build_heatmap(cells)
        self.assertEqual(heatmap["xAxis"]["values"], [20, 30])
        self.assertEqual(heatmap["yAxis"]["values"], [5, 9])
        self.assertEqual(len(heatmap["values"]), 2)
        self.assertEqual(len(heatmap["values"][0]), 2)
        self.assertEqual(len(heatmap["cells"]), 4)

    def test_selection_is_deterministic_and_ties_break_consistently(self):
        candles = make_candles(220)
        grid = build_grid([5, 9], [20, 30])["grid"]
        first = select_best(evaluate_grid(candles, grid, CostModel(), StrategyParams()))
        second = select_best(evaluate_grid(candles, grid, CostModel(), StrategyParams()))
        self.assertEqual(first["params"], second["params"])
        self.assertIsNotNone(first["value"])

    def test_stability_summary_reports_dispersion(self):
        candles = make_candles(220)
        grid = build_grid([5, 9], [20, 30])["grid"]
        summary = stability_summary(evaluate_grid(candles, grid, CostModel(), StrategyParams()))
        self.assertEqual(summary["cells"], 4)
        self.assertGreaterEqual(summary["plateauFraction"], 0)
        self.assertLessEqual(summary["plateauFraction"], 1)
        self.assertIsNotNone(summary["stdDev"])


# ----------------------------------------------------------------- statistics
class StatisticsTests(unittest.TestCase):
    def test_probabilistic_sharpe_ratio_is_half_at_the_null(self):
        value = probabilistic_sharpe_ratio(0.0, 0.0, 500, 0.0, 3.0)
        self.assertAlmostEqual(value, 0.5, places=9)

    def test_probabilistic_sharpe_ratio_rewards_a_higher_sharpe(self):
        low = probabilistic_sharpe_ratio(0.02, 0.0, 500, 0.0, 3.0)
        high = probabilistic_sharpe_ratio(0.05, 0.0, 500, 0.0, 3.0)
        self.assertGreater(high, low)

    def test_expected_max_sharpe_grows_with_the_number_of_trials(self):
        self.assertLess(expected_max_sharpe(2, 0.1), expected_max_sharpe(50, 0.1))

    def test_deflated_sharpe_ratio_is_unsupported_without_data_or_trials(self):
        without_data = deflated_sharpe_ratio(1.0, 10, 20, 0.1, 0.0, 3.0)
        self.assertFalse(without_data["supported"])
        self.assertIn("observation", without_data["reason"])
        without_trials = deflated_sharpe_ratio(1.0, 100, 1, 0.1, 0.0, 3.0)
        self.assertFalse(without_trials["supported"])
        self.assertIn("trial", without_trials["reason"])

    def test_deflated_sharpe_ratio_penalises_many_trials(self):
        few = deflated_sharpe_ratio(0.8, 1000, 2, 0.05, 0.0, 3.0)
        many = deflated_sharpe_ratio(0.8, 1000, 200, 0.05, 0.0, 3.0)
        self.assertTrue(few["supported"] and many["supported"])
        self.assertLess(many["deflatedSharpeRatio"], few["deflatedSharpeRatio"])
        self.assertGreater(many["expectedMaxSharpe"], few["expectedMaxSharpe"])

    def test_pbo_is_low_when_the_in_sample_winner_is_the_true_winner(self):
        rows = []
        for index in range(100):
            row = [0.0] * 5
            row[0] = 0.01 + (index % 5) * 0.0001  # strategy 0 is genuinely best
            for strategy in range(1, 5):
                row[strategy] = 0.001 * ((index + strategy) % 7 - 3)
            rows.append(row)
        result = probability_of_backtest_overfitting(rows, blocks=8)
        self.assertTrue(result["supported"])
        self.assertLess(result["pbo"], 0.2)

    def test_pbo_is_high_when_the_winner_is_random(self):
        import random

        rng = random.Random(11)
        rows = [[rng.gauss(0, 0.01) for _ in range(12)] for _ in range(200)]
        result = probability_of_backtest_overfitting(rows, blocks=8)
        self.assertTrue(result["supported"])
        self.assertGreater(result["pbo"], 0.2)

    def test_pbo_reports_unsupported_cases(self):
        self.assertFalse(probability_of_backtest_overfitting([[0.1]], blocks=8)["supported"])
        self.assertFalse(probability_of_backtest_overfitting([[0.1, 0.2]] * 5, blocks=8)["supported"])

    def test_bootstrap_interval_is_reproducible_and_brackets_the_mean(self):
        values = [0.01, -0.02, 0.03, 0.005, -0.01, 0.02, 0.0, 0.015, -0.005, 0.01] * 4
        first = bootstrap_ci(values, iterations=500, seed=99)
        second = bootstrap_ci(values, iterations=500, seed=99)
        self.assertEqual(first["lower"], second["lower"])
        self.assertEqual(first["upper"], second["upper"])
        self.assertLessEqual(first["lower"], first["point"])
        self.assertGreaterEqual(first["upper"], first["point"])

    def test_bootstrap_interval_reports_insufficient_samples(self):
        result = bootstrap_ci([0.1, 0.2], iterations=500, seed=1)
        self.assertFalse(result["supported"])
        self.assertIsNone(result["lower"])
        self.assertIn("observation", result["reason"])

    def test_bootstrap_difference_interval_detects_a_real_gap(self):
        left = [0.02 + 0.001 * index for index in range(40)]
        right = [0.0] * 40
        result = bootstrap_difference_ci(left, right, iterations=500, seed=3)
        self.assertTrue(result["supported"])
        self.assertGreater(result["lower"], 0)

    def test_permutation_test_p_value_is_a_probability(self):
        left = [0.02 + 0.001 * index for index in range(40)]
        right = [0.0] * 40
        result = permutation_test(left, right, iterations=500, seed=5)
        self.assertTrue(result["supported"])
        self.assertGreaterEqual(result["pValue"], 0)
        self.assertLessEqual(result["pValue"], 1)
        self.assertLess(result["pValue"], 0.05)

    def test_permutation_test_cannot_beat_its_own_sample_size(self):
        result = permutation_test([0.1, 0.2], [0.3], iterations=100)
        self.assertFalse(result["supported"])


# ---------------------------------------------------------------- monte carlo
class MonteCarloTests(unittest.TestCase):
    def _trades(self, count=40):
        return [
            {"return": 0.01 + (index % 5) * 0.005, "barsHeld": 10 + (index % 4), "netPnl": 100.0}
            for index in range(count)
        ]

    def test_trade_bootstrap_is_reproducible(self):
        first = trade_bootstrap(self._trades(), iterations=500, seed=42)
        second = trade_bootstrap(self._trades(), iterations=500, seed=42)
        self.assertEqual(first["terminalReturn"], second["terminalReturn"])
        other = trade_bootstrap(self._trades(), iterations=500, seed=43)
        self.assertNotEqual(first["terminalReturn"], other["terminalReturn"])

    def test_trade_bootstrap_probabilities_are_bounded(self):
        result = trade_bootstrap(self._trades(), iterations=500, seed=1)
        self.assertTrue(result["supported"])
        self.assertGreaterEqual(result["probabilityOfLoss"], 0)
        self.assertLessEqual(result["probabilityOfLoss"], 1)

    def test_trade_bootstrap_reports_insufficient_trades(self):
        result = trade_bootstrap(self._trades(2), iterations=100, seed=1)
        self.assertFalse(result["supported"])
        self.assertIn("trade", result["reason"])

    def test_block_bootstrap_needs_enough_observations(self):
        result = block_bootstrap([0.01] * 10, iterations=100, seed=1)
        self.assertFalse(result["supported"])
        good = block_bootstrap([0.01, -0.005] * 20, iterations=200, seed=1)
        self.assertTrue(good["supported"])

    def test_random_entry_null_produces_a_p_value(self):
        candles = make_candles(300)
        result = run_ema_crossover(candles, StrategyParams(fast=5, slow=20), CostModel())
        null = random_entry_null(candles, result.trades, CostModel(), iterations=200, seed=8)
        self.assertTrue(null["supported"])
        self.assertGreaterEqual(null["pValue"], 0)
        self.assertLessEqual(null["pValue"], 1)
        self.assertIn("randomises entry bars", null["assumption"])

    def test_random_entry_null_is_reproducible(self):
        candles = make_candles(300)
        result = run_ema_crossover(candles, StrategyParams(fast=5, slow=20), CostModel())
        first = random_entry_null(candles, result.trades, CostModel(), iterations=100, seed=8)
        second = random_entry_null(candles, result.trades, CostModel(), iterations=100, seed=8)
        self.assertEqual(first["pValue"], second["pValue"])


# --------------------------------------------------------------------- stress
class StressTests(unittest.TestCase):
    def test_every_scenario_is_cheaper_than_the_base_case(self):
        candles = make_candles(300)
        params = StrategyParams(fast=5, slow=20)
        costs = CostModel(fee_bps=5, slippage_bps=2)
        report = run_stress(candles, params, costs, default_scenarios())
        base = report["scenarios"][0]["metrics"]["totalReturn"]
        for scenario in report["scenarios"][1:]:
            self.assertLessEqual(scenario["metrics"]["totalReturn"], base + 1e-9)

    def test_break_even_cost_is_reported_for_a_profitable_strategy(self):
        candles = make_candles(400, drift=0.002)
        result = break_even_cost(candles, StrategyParams(fast=5, slow=20), CostModel(fee_bps=1, slippage_bps=0))
        self.assertTrue(result["supported"])
        self.assertGreater(result["breakEvenOneWayBps"], 0)

    def test_break_even_cost_is_refused_for_a_losing_strategy(self):
        candles = make_candles(400, drift=-0.0015)
        result = break_even_cost(candles, StrategyParams(fast=5, slow=20), CostModel(fee_bps=1, slippage_bps=0))
        self.assertFalse(result["supported"])
        self.assertIsNone(result["breakEvenOneWayBps"])


# -------------------------------------------------------------------- regimes
class RegimeTests(unittest.TestCase):
    def test_regime_labels_are_causal(self):
        candles = make_candles(200)
        baseline = classify_regimes(candles)
        mutated = [dict(candle) for candle in candles]
        for candle in mutated[120:]:
            candle["close"] *= 1.4
            candle["high"] *= 1.4
            candle["low"] *= 1.4
        changed = classify_regimes(mutated)
        for index in range(120):
            self.assertEqual(baseline["labels"][index]["label"], changed["labels"][index]["label"])

    def test_regimes_cover_every_bar(self):
        candles = make_candles(120)
        regimes = classify_regimes(candles)
        self.assertEqual(len(regimes["labels"]), len(candles))
        self.assertEqual(sum(regimes["counts"].values()), len(candles))

    def test_performance_by_regime_attributes_trades(self):
        candles = make_candles(260)
        result = run_ema_crossover(candles, StrategyParams(fast=5, slow=20), CostModel())
        buckets = performance_by_regime(result, classify_regimes(candles))
        self.assertTrue(buckets)
        self.assertEqual(sum(item["trades"] for item in buckets), len(result.trades))


# ------------------------------------------------------------------ validation
class ValidationTests(unittest.TestCase):
    def test_split_validation_reports_every_segment(self):
        candles = make_candles(600)
        report = run_split_validation(candles, StrategyParams(fast=5, slow=20), CostModel())
        self.assertEqual(len(report["segments"]), 3)
        for segment in report["segments"]:
            self.assertTrue(segment["supported"])
            self.assertIn("metrics", segment)
        self.assertIn("outOfSampleDegradation", report)

    def test_walk_forward_selects_on_training_data_only(self):
        candles = make_candles(600)
        report = run_walk_forward(
            candles,
            CostModel(),
            StrategyParams(fast=5, slow=20),
            grid_spec={"fastValues": [5, 9], "slowValues": [20, 30]},
            train_bars=200,
            test_bars=100,
            step=100,
        )
        self.assertTrue(report["folds"])
        for fold in report["folds"]:
            self.assertLess(fold["train"]["endIndex"], fold["test"]["startIndex"])
            self.assertIsNotNone(fold["selectedParams"])
        self.assertIn("outOfSampleMetrics", report["aggregate"])

    def test_cross_asset_reports_every_symbol(self):
        candles = make_candles(300)
        report = run_cross_asset({"AAPL": {"candles": candles}, "MSFT": {"candles": candles}}, StrategyParams(fast=5, slow=20), CostModel())
        self.assertEqual(len(report["assets"]), 2)
        self.assertTrue(all(asset["supported"] for asset in report["assets"]))
        self.assertTrue(any("Survivorship" in caveat for caveat in report["caveats"]))

    def test_cross_period_splits_by_calendar_year(self):
        candles = make_candles(800, start=1_483_228_800)  # 2017-01-01
        report = run_cross_period(candles, StrategyParams(fast=5, slow=20), CostModel())
        self.assertGreaterEqual(len(report["periods"]), 2)
        self.assertEqual(report["periods"][0]["label"], "2017")


# ----------------------------------------------------------------------- data
class HistoricalDataTests(unittest.TestCase):
    def test_real_captured_history_keeps_its_content_hash(self):
        fixture = load_fixture("aapl_daily_2018_2020.json")
        self.assertEqual(content_hash(fixture["candles"]), fixture["provenance"]["contentHash"])
        self.assertGreater(len(fixture["candles"]), 700)
        self.assertEqual(fixture["provenance"]["dataMode"], "historical")

    def test_captured_history_is_valid_and_chronological(self):
        fixture = load_fixture("aapl_daily_2018_2020.json")
        candles = fixture["candles"]
        previous = -math.inf
        for candle in candles:
            self.assertGreater(candle["time"], previous)
            previous = candle["time"]
            self.assertLessEqual(candle["low"], min(candle["open"], candle["close"]))
            self.assertGreaterEqual(candle["high"], max(candle["open"], candle["close"]))

    def test_strategy_runs_on_the_real_captured_history(self):
        fixture = load_fixture("aapl_daily_2018_2020.json")
        result = run_ema_crossover(fixture["candles"], StrategyParams(fast=9, slow=21), CostModel())
        self.assertGreater(result.metrics["totalTrades"], 0)
        self.assertEqual(len(result.equity), len(fixture["candles"]))
        self.assertAlmostEqual(
            result.metrics["finalCapital"],
            result.metrics["initialCapital"] + sum(trade["netPnl"] for trade in result.trades),
            places=6,
        )

    def test_as_of_truncation_removes_future_bars(self):
        fixture = load_fixture("aapl_daily_2018_2020.json")
        candles = fixture["candles"]
        cut = candles[300]["time"]
        truncated = [candle for candle in candles if candle["time"] <= cut]
        self.assertEqual(len(truncated), 301)
        self.assertEqual(truncated[-1]["time"], cut)

    def test_service_fails_loudly_instead_of_fabricating_data(self):
        service = HistoricalDataService({})
        with self.assertRaises(HistoricalDataError):
            run_async(service.fetch_daily("NOT_A_REAL_SYMBOL_XYZ", start="2020-01-01", end="2020-02-01"))

    def test_provenance_records_the_provider_and_window(self):
        fixture = load_fixture("aapl_daily_2018_2020.json")
        provenance = fixture["provenance"]
        self.assertEqual(provenance["provider"], "yahoo")
        self.assertEqual(provenance["interval"], "1D")
        self.assertEqual(provenance["dataMode"], "historical")
        self.assertIn("contentHash", provenance)
        self.assertIn("corporateActions", provenance)
        self.assertIn("firstDate", provenance)


# ----------------------------------------------------------------- experiment
class StubSeries:
    def __init__(self, candles, symbol="AAPL"):
        self.symbol = symbol
        self.interval = "1D"
        self.candles = candles
        self.provenance = {
            "provider": "stub",
            "interval": "1D",
            "bars": len(candles),
            "contentHash": content_hash(candles),
            "dataMode": "historical",
            "firstTime": candles[0]["time"],
            "lastTime": candles[-1]["time"],
        }
        self.warnings = []

    def to_payload(self, include_candles=True):
        payload = {
            "symbol": self.symbol,
            "interval": self.interval,
            "provenance": self.provenance,
            "warnings": self.warnings,
            "bars": len(self.candles),
            "firstTime": self.candles[0]["time"] if self.candles else None,
            "lastTime": self.candles[-1]["time"] if self.candles else None,
        }
        if include_candles:
            payload["candles"] = self.candles
        return payload


class StubService:
    """Data service that returns a deterministic local series (no network)."""

    def __init__(self, candles):
        self.candles = candles
        self.calls = []

    async def fetch_daily(self, symbol, start=None, end=None, as_of=None, provider=None, max_bars=20000):
        self.calls.append({"symbol": symbol, "start": start, "end": end, "asOf": as_of})
        candles = self.candles
        if as_of is not None:
            candles = [candle for candle in candles if candle["time"] <= int(as_of.timestamp())]
        return StubSeries(candles, symbol)


class ExperimentTests(unittest.TestCase):
    def _request(self, **overrides):
        payload = {
            "symbols": ["AAPL"],
            "benchmarkSymbol": "SPY",
            "start": "2020-01-01",
            "end": "2023-12-31",
            "seed": 4242,
            "analyses": [
                "splits",
                "sensitivity",
                "monte_carlo",
                "statistics",
                "stress",
                "null",
                "benchmark",
                "regimes",
                "cross_period",
                "cross_asset",
            ],
            "strategy": {"fast": 9, "slow": 21},
            "monteCarlo": {"iterations": 200, "nullIterations": 100},
            "grid": {"fastValues": [5, 9], "slowValues": [20, 30]},
        }
        payload.update(overrides)
        return ExperimentRequest.model_validate(payload)

    def test_experiment_record_is_complete_and_reproducible(self):
        candles = make_candles(600)
        service = StubService(candles)
        request = self._request()
        first = run_async(run_experiment(request, service))
        second = run_async(run_experiment(request, StubService(candles)))
        self.assertEqual(first["experimentId"], second["experimentId"])
        self.assertEqual(first["resultHash"], second["resultHash"])
        self.assertEqual(first["engine"]["name"], ENGINE_NAME)
        self.assertEqual(first["engine"]["version"], ENGINE_VERSION)
        self.assertEqual(first["seed"], 4242)
        self.assertIn("provenance", first["data"])
        self.assertIn("AAPL", first["data"]["provenance"])
        self.assertTrue(first["limitations"])
        self.assertTrue(first["sampleQuality"])

    def test_record_contains_every_requested_analysis(self):
        candles = make_candles(600)
        record = run_async(run_experiment(self._request(), StubService(candles)))
        for key in (
            "splits",
            "sensitivity",
            "monteCarlo",
            "statistics",
            "stress",
            "nullStrategy",
            "benchmark",
            "regimes",
            "crossPeriod",
            "crossAsset",
            "primary",
        ):
            self.assertIn(key, record["results"])

    def test_different_seeds_change_only_the_random_part(self):
        candles = make_candles(400)
        first = run_async(run_experiment(self._request(seed=1, analyses=["monte_carlo"]), StubService(candles)))
        second = run_async(run_experiment(self._request(seed=2, analyses=["monte_carlo"]), StubService(candles)))
        self.assertNotEqual(first["experimentId"], second["experimentId"])
        self.assertNotEqual(
            first["results"]["monteCarlo"]["tradeBootstrap"]["terminalReturn"],
            second["results"]["monteCarlo"]["tradeBootstrap"]["terminalReturn"],
        )

    def test_experiment_uses_the_as_of_cut(self):
        candles = make_candles(400)
        service = StubService(candles)
        run_async(run_experiment(self._request(asOf="2020-06-01", analyses=["splits"]), service))
        self.assertIsNotNone(service.calls[0]["asOf"])

    def test_store_keeps_and_lists_records(self):
        store = ExperimentStore()
        record = {"experimentId": "exp_test", "createdAt": "now", "request": {"symbols": ["AAPL"]}, "seed": 1, "resultHash": "abc"}
        store.put(record)
        self.assertEqual(store.get("exp_test"), record)
        self.assertEqual(store.list()[0]["experimentId"], "exp_test")
        self.assertIsNone(store.get("missing"))

    def test_hash_payload_is_order_independent(self):
        self.assertEqual(hash_payload({"a": 1, "b": 2}), hash_payload({"b": 2, "a": 1}))


# ----------------------------------------------------------------------- api
class ApiContractTests(unittest.TestCase):
    def setUp(self):
        from fastapi import FastAPI
        from fastapi.testclient import TestClient

        self.candles = make_candles(400)
        self.app = FastAPI()
        self.app.state.store = {}
        self.app.include_router(router)
        self.client = TestClient(self.app)

    def test_capabilities_document_the_contract(self):
        response = self.client.get("/api/research/capabilities")
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["engine"]["version"], ENGINE_VERSION)
        self.assertIn("splits", payload["analyses"])
        self.assertFalse(payload["data"]["syntheticData"])

    def test_schema_endpoint_lists_the_request_fields(self):
        response = self.client.get("/api/research/schema")
        self.assertEqual(response.status_code, 200)
        fields = response.json()["experiment"]["fields"]
        self.assertIn("symbols", fields)
        self.assertIn("seed", fields)
        self.assertIn("costs", fields)

    def test_invalid_experiment_is_rejected_with_400(self):
        response = self.client.post("/api/research/experiment", json={"symbols": ["AAPL"], "strategy": {"fast": 30, "slow": 10}})
        self.assertEqual(response.status_code, 422)

    def test_unknown_analysis_is_rejected(self):
        response = self.client.post("/api/research/experiment", json={"symbols": ["AAPL"], "analyses": ["nope"]})
        self.assertEqual(response.status_code, 422)

    def test_experiment_endpoint_returns_a_reproducible_record(self):
        from backend.research import api as research_api

        original = research_api.get_service
        research_api.get_service = lambda request: StubService(self.candles)
        try:
            payload = {
                "symbols": ["AAPL"],
                "benchmarkSymbol": "SPY",
                "seed": 7,
                "analyses": ["splits", "benchmark"],
                "strategy": {"fast": 9, "slow": 21},
            }
            response = self.client.post("/api/research/experiment", json=payload)
            self.assertEqual(response.status_code, 200)
            record = response.json()
            self.assertTrue(record["experimentId"].startswith("exp_"))
            self.assertIn("splits", record["results"])
            stored = self.client.get(f"/api/research/experiments/{record['experimentId']}")
            self.assertEqual(stored.status_code, 200)
            self.assertEqual(stored.json()["resultHash"], record["resultHash"])
            listing = self.client.get("/api/research/experiments").json()
            self.assertEqual(len(listing["experiments"]), 1)
            missing = self.client.get("/api/research/experiments/exp_missing")
            self.assertEqual(missing.status_code, 404)
        finally:
            research_api.get_service = original

    def test_history_endpoint_uses_the_data_service(self):
        from backend.research import api as research_api

        original = research_api.get_service
        research_api.get_service = lambda request: StubService(self.candles)
        try:
            response = self.client.get("/api/research/history?symbol=AAPL&includeCandles=false")
            self.assertEqual(response.status_code, 200)
            payload = response.json()
            self.assertEqual(payload["symbol"], "AAPL")
            self.assertNotIn("candles", payload)
            self.assertEqual(payload["provenance"]["provider"], "stub")
        finally:
            research_api.get_service = original


# ------------------------------------------------------------ live integration
class LiveIntegrationTests(unittest.TestCase):
    """End-to-end test against the real market-data providers.

    Opt-in because it needs network access:

        STOCKSAI_LIVE_TESTS=1 python -m unittest tests.test_research_engine.LiveIntegrationTests
    """

    @unittest.skipUnless(
        os.getenv("STOCKSAI_LIVE_TESTS") == "1",
        "live provider tests are opt-in (set STOCKSAI_LIVE_TESTS=1)",
    )
    def test_real_history_and_experiment_round_trip(self):
        service = HistoricalDataService({})

        async def scenario():
            series = await service.fetch_daily("AAPL", start="2015-01-01", end="2023-12-31")
            self.assertGreater(len(series.candles), 1500)
            self.assertEqual(series.provenance["dataMode"], "historical")
            self.assertEqual(series.provenance["contentHash"], content_hash(series.candles))
            request = ExperimentRequest.model_validate(
                {
                    "symbols": ["AAPL"],
                    "benchmarkSymbol": "SPY",
                    "start": "2015-01-01",
                    "end": "2023-12-31",
                    "seed": 11,
                    "analyses": ["splits", "sensitivity", "statistics", "benchmark", "stress"],
                    "monteCarlo": {"iterations": 200, "nullIterations": 100},
                    "grid": {"fastValues": [5, 9], "slowValues": [20, 30]},
                }
            )
            record = await run_experiment(request, service)
            self.assertIn("splits", record["results"])
            self.assertTrue(record["results"]["splits"]["segments"])
            await service.close()
            return record

        record = run_async(scenario())
        self.assertTrue(record["experimentId"].startswith("exp_"))
        self.assertEqual(len(record["resultHash"]), 64)


if __name__ == "__main__":
    unittest.main()
