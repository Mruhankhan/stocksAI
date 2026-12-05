"""Validation studies: chronological splits, walk-forward, cross-asset, cross-period.

Every study in this module obeys the same rules:

* the time axis is never shuffled and never reordered,
* a test window is always evaluated with parameters that were chosen on data
  that ends *before* the test window starts,
* a segment that is too small is reported as such instead of being silently
  averaged into a headline number.
"""

from __future__ import annotations

import math
from datetime import datetime, timezone

from .metrics import (
    calculate_metrics,
    daily_periodic_equity,
    mean,
    periodic_returns,
    quantile,
    sample_deviation,
    sample_quality,
    sharpe_from_returns,
)
from .montecarlo import block_bootstrap, random_entry_null, trade_bootstrap
from .regimes import classify_regimes, performance_by_regime
from .sensitivity import build_grid, build_heatmap, evaluate_grid, select_best, stability_summary
from .splits import chronological_splits, walk_forward_folds
from .statistics import (
    bootstrap_ci,
    bootstrap_difference_ci,
    deflated_sharpe_ratio,
    permutation_test,
    probability_of_backtest_overfitting,
    probabilistic_sharpe_ratio,
)
from .strategy import CostModel, StrategyParams, run_buy_and_hold, run_ema_crossover

#: Minimum number of periodic returns for a Sharpe estimate to be reported.
MINIMUM_PERIODS = 30


def _compact(result):
    """Compact metric payload of one backtest run."""
    metrics = result.metrics
    return {
        "metrics": {
            key: metrics.get(key)
            for key in (
                "totalReturn",
                "cagr",
                "sharpe",
                "sortino",
                "maxDrawdown",
                "maxDollarDrawdown",
                "profitFactor",
                "expectancyReturn",
                "winRate",
                "totalTrades",
                "volatility",
                "exposure",
                "valueAtRisk",
                "conditionalValueAtRisk",
                "finalCapital",
            )
        },
        "trades": len(result.trades),
        "warnings": result.warnings,
        "unfilled": result.unfilled,
        "startTime": result.start_time,
        "endTime": result.end_time,
        "bars": result.bars,
    }


def _periodic_returns_of(result, initial_capital):
    daily = daily_periodic_equity(result.equity)
    return periodic_returns(daily, initial_capital)


def run_split_validation(candles, params: StrategyParams, costs: CostModel, fractions=None):
    """Chronological in-sample / validation / out-of-sample study.

    Each segment is run independently (fresh capital, fresh indicator warm-up)
    so that no segment can inherit state from another one. The continuous run
    over the whole sample is reported as the reference.
    """
    fractions = fractions or {"inSample": 0.6, "validation": 0.2, "outOfSample": 0.2}
    split = chronological_splits(
        candles,
        in_sample=fractions["inSample"],
        validation=fractions["validation"],
        out_of_sample=fractions["outOfSample"],
    )
    segments = []
    for item in split["segments"]:
        segment_candles = item["candles"]
        if len(segment_candles) < params.slow + 2:
            segments.append(
                {
                    "name": item["name"],
                    "startIndex": item["startIndex"],
                    "endIndex": item["endIndex"],
                    "startTime": item["startTime"],
                    "endTime": item["endTime"],
                    "bars": item["bars"],
                    "supported": False,
                    "reason": (
                        f"{item['bars']} bars are not enough to warm up the slow EMA "
                        f"({params.slow} bars) and trade."
                    ),
                    "metrics": None,
                    "trades": 0,
                }
            )
            continue
        result = run_ema_crossover(segment_candles, params, costs)
        payload = _compact(result)
        segments.append(
            {
                "name": item["name"],
                "startIndex": item["startIndex"],
                "endIndex": item["endIndex"],
                "startTime": item["startTime"],
                "endTime": item["endTime"],
                "bars": item["bars"],
                "supported": True,
                "reason": None,
                **payload,
            }
        )
    reference = _compact(run_ema_crossover(candles, params, costs))
    oos = next((item for item in segments if item["name"] == "out_of_sample"), None)
    return {
        "segments": segments,
        "fullSample": reference,
        "fractions": fractions,
        "warnings": split["warnings"],
        "outOfSampleDegradation": _degradation(
            next((item for item in segments if item["name"] == "in_sample"), None), oos
        ),
        "assumption": (
            "Segments are run independently: each one starts with fresh capital and a fresh "
            "indicator warm-up, so no segment inherits state from an earlier one."
        ),
    }


def _degradation(in_sample, out_of_sample):
    if not in_sample or not out_of_sample:
        return None
    if not in_sample.get("supported") or not out_of_sample.get("supported"):
        return None
    in_metrics = in_sample["metrics"]
    out_metrics = out_of_sample["metrics"]
    return {
        "sharpeDelta": _difference(out_metrics.get("sharpe"), in_metrics.get("sharpe")),
        "totalReturnDelta": _difference(out_metrics.get("totalReturn"), in_metrics.get("totalReturn")),
        "maxDrawdownDelta": _difference(out_metrics.get("maxDrawdown"), in_metrics.get("maxDrawdown")),
    }


def _difference(value, base):
    if value is None or base is None:
        return None
    return value - base


def run_walk_forward(
    candles,
    costs: CostModel,
    base_params: StrategyParams,
    grid_spec=None,
    train_bars=252,
    test_bars=63,
    step=None,
    anchored=False,
    statistic="sharpe",
    max_folds=None,
):
    """Rolling or anchored walk-forward validation.

    For every fold the parameter grid is evaluated on the training window only,
    the best cell is selected deterministically, and that cell is then applied
    to the following test window. The out-of-sample windows are stitched into
    one continuous out-of-sample return series.
    """
    grid_spec = grid_spec or {"fastValues": [5, 8, 9, 12], "slowValues": [18, 21, 26, 30]}
    built = build_grid(grid_spec.get("fastValues", []), grid_spec.get("slowValues", []))
    grid = built["grid"]
    folds_spec = walk_forward_folds(candles, train_bars, test_bars, step=step, anchored=anchored)
    total_folds = len(folds_spec["folds"])
    if max_folds is not None and total_folds > max_folds:
        # Keep the most recent folds: they are the most relevant evidence and
        # the cap is applied BEFORE evaluation so the aggregate describes
        # exactly the folds that are reported.
        folds_spec["folds"] = folds_spec["folds"][-max_folds:]
        folds_spec["warnings"].append(
            f"{total_folds} folds fit the sample; only the most recent {max_folds} were evaluated (compute limit)."
        )
    folds = []
    oos_returns = []
    oos_times = []
    for fold in folds_spec["folds"]:
        train_candles = fold["train"]["candles"]
        test_candles = fold["test"]["candles"]
        cells = evaluate_grid(train_candles, grid, costs, base_params, statistic=statistic)
        best = select_best(cells, statistic)
        if best is None:
            folds.append(
                {
                    "index": fold["index"],
                    "mode": fold["mode"],
                    "train": {key: fold["train"][key] for key in ("startIndex", "endIndex", "bars", "startTime", "endTime")},
                    "test": {key: fold["test"][key] for key in ("startIndex", "endIndex", "bars", "startTime", "endTime")},
                    "supported": False,
                    "reason": "No training combination produced a defined statistic.",
                    "selectedParams": None,
                    "trainStatistic": None,
                    "testStatistic": None,
                    "testMetrics": None,
                }
            )
            continue
        selected = StrategyParams(
            fast=best["params"]["fast"],
            slow=best["params"]["slow"],
            stop_loss=best["params"].get("stopLoss", base_params.stop_loss),
            take_profit=best["params"].get("takeProfit", base_params.take_profit),
            position_size=base_params.position_size,
            initial_capital=base_params.initial_capital,
            annualization=base_params.annualization,
            risk_free_rate=base_params.risk_free_rate,
            confidence_level=base_params.confidence_level,
        )
        # Indicators warm up on the bars that precede the test window (the
        # training window and anything before it) - past data only. Trading,
        # equity and metrics are confined to the test window, which starts flat.
        warmup = candles[max(0, fold["test"]["startIndex"] - selected.slow * 3):fold["test"]["startIndex"]]
        test_result = run_ema_crossover(test_candles, selected, costs, warmup_candles=warmup)
        test_returns = _periodic_returns_of(test_result, base_params.initial_capital)
        oos_returns.extend(test_returns)
        oos_times.extend(point["time"] for point in daily_periodic_equity(test_result.equity))
        test_statistic = test_result.metrics.get(statistic)
        folds.append(
            {
                "index": fold["index"],
                "mode": fold["mode"],
                "train": {key: fold["train"][key] for key in ("startIndex", "endIndex", "bars", "startTime", "endTime")},
                "test": {key: fold["test"][key] for key in ("startIndex", "endIndex", "bars", "startTime", "endTime")},
                "supported": True,
                "reason": None,
                "selectedParams": best["params"],
                "trainStatistic": best["value"],
                "testStatistic": test_statistic,
                "testMetrics": test_result.metrics.get("sharpe") if statistic == "sharpe" else test_result.metrics.get(statistic),
                "testTotalReturn": test_result.metrics.get("totalReturn"),
                "testTrades": len(test_result.trades),
            }
        )
    evaluated = [fold for fold in folds if fold.get("supported")]
    # A fold with no trades is flat, not a loss: the profitable share is
    # computed over folds that traded, and flat folds are reported separately.
    traded = [fold for fold in evaluated if fold.get("testTrades")]
    positive = sum(1 for fold in traded if (fold.get("testTotalReturn") or 0) > 0)
    aggregate = None
    if len(oos_returns) >= 2:
        equity = []
        value = base_params.initial_capital
        for index, periodic_return in enumerate(oos_returns):
            value *= 1 + periodic_return
            equity.append({"index": index, "time": oos_times[index] if index < len(oos_times) else index, "value": value})
        aggregate = calculate_metrics(
            equity,
            daily_periodic_equity(equity),
            [],
            base_params.initial_capital,
            equity[0]["time"],
            equity[-1]["time"],
            1.0,
            annualization=base_params.annualization,
            risk_free_rate=base_params.risk_free_rate,
            confidence_level=base_params.confidence_level,
        )
    test_statistics = [fold["testStatistic"] for fold in evaluated if fold.get("testStatistic") is not None]
    return {
        "folds": folds,
        "config": {
            **folds_spec["config"],
            "statistic": statistic,
            "gridSize": len(grid),
            "skippedCombinations": built["skippedCombinations"],
        },
        "aggregate": {
            "availableFolds": total_folds,
            "folds": len(folds),
            "evaluatedFolds": len(evaluated),
            "foldsWithTrades": len(traded),
            "noTradeFolds": len(evaluated) - len(traded),
            "positiveFoldRatio": positive / len(traded) if traded else None,
            "meanTestStatistic": mean(test_statistics) if test_statistics else None,
            "medianTestStatistic": quantile(test_statistics, 0.5) if test_statistics else None,
            "stdTestStatistic": sample_deviation(test_statistics) if test_statistics else None,
            "outOfSamplePeriods": len(oos_returns),
            "outOfSampleMetrics": aggregate,
        },
        "warnings": folds_spec["warnings"],
        "assumption": (
            "Parameters are selected on the training window only and applied to the immediately "
            "following test window. Test windows are never used for selection."
        ),
    }


def benchmark_comparison(strategy_result, benchmark_result, initial_capital, annualization=252, risk_free_rate=0.0):
    """Compare the strategy with a buy-and-hold benchmark over the same bars."""
    strategy_returns = _periodic_returns_of(strategy_result, initial_capital)
    benchmark_returns = _periodic_returns_of(benchmark_result, initial_capital)
    count = min(len(strategy_returns), len(benchmark_returns))
    strategy_returns = strategy_returns[-count:] if count else []
    benchmark_returns = benchmark_returns[-count:] if count else []
    if count < 2:
        return {
            "supported": False,
            "reason": f"Only {count} aligned periodic return(s) available; at least 2 are required.",
        }
    excess = [left - right for left, right in zip(strategy_returns, benchmark_returns)]
    benchmark_mean = mean(benchmark_returns)
    strategy_mean = mean(strategy_returns)
    deviation = sample_deviation(benchmark_returns)
    covariance = sum(
        (left - strategy_mean) * (right - benchmark_mean) for left, right in zip(strategy_returns, benchmark_returns)
    ) / (count - 1)
    beta = covariance / (deviation ** 2) if deviation > 0 else None
    tracking_error = sample_deviation(excess) * math.sqrt(annualization)
    information_ratio = (
        mean(excess) * annualization / tracking_error if tracking_error > 0 else None
    )
    annual_strategy = (1 + strategy_mean) ** annualization - 1
    annual_benchmark = (1 + benchmark_mean) ** annualization - 1
    alpha = None
    if beta is not None:
        alpha = annual_strategy - (risk_free_rate + beta * (annual_benchmark - risk_free_rate))
    return {
        "supported": True,
        "observations": count,
        "strategyTotalReturn": strategy_result.metrics.get("totalReturn"),
        "benchmarkTotalReturn": benchmark_result.metrics.get("totalReturn"),
        "excessTotalReturn": strategy_result.metrics.get("totalReturn") - benchmark_result.metrics.get("totalReturn"),
        "annualizedExcessReturn": annual_strategy - annual_benchmark,
        "trackingError": tracking_error,
        "informationRatio": information_ratio,
        "beta": beta,
        "alpha": alpha,
        "correlation": _correlation(strategy_returns, benchmark_returns),
        "benchmarkSharpe": sharpe_from_returns(benchmark_returns, annualization, risk_free_rate),
        "strategySharpe": sharpe_from_returns(strategy_returns, annualization, risk_free_rate),
    }


def _correlation(first, second):
    count = min(len(first), len(second))
    if count < 2:
        return None
    mean_first = mean(first)
    mean_second = mean(second)
    covariance = sum((first[index] - mean_first) * (second[index] - mean_second) for index in range(count))
    variance_first = sum((value - mean_first) ** 2 for value in first[:count])
    variance_second = sum((value - mean_second) ** 2 for value in second[:count])
    if variance_first <= 0 or variance_second <= 0:
        return None
    return covariance / math.sqrt(variance_first * variance_second)


def run_statistics_block(
    strategy_result,
    benchmark_result,
    initial_capital,
    grid_cells=None,
    annualization=252,
    risk_free_rate=0.0,
    confidence=0.95,
    seed=0,
    pbo_blocks=8,
):
    """Confidence intervals, hypothesis tests, PSR, DSR and PBO."""
    strategy_returns = _periodic_returns_of(strategy_result, initial_capital)
    benchmark_returns = _periodic_returns_of(benchmark_result, initial_capital)
    trade_returns = [trade["return"] for trade in strategy_result.trades if trade.get("return") is not None]
    observations = len(strategy_returns)

    sharpe_statistic = lambda sample: sharpe_from_returns(sample, annualization, risk_free_rate)  # noqa: E731
    sharpe_ci = bootstrap_ci(
        strategy_returns,
        statistic=sharpe_statistic,
        iterations=2000,
        confidence=confidence,
        seed=seed,
    )
    mean_trade_ci = bootstrap_ci(
        trade_returns,
        statistic=lambda sample: mean(sample),
        iterations=2000,
        confidence=confidence,
        seed=seed + 1,
    )
    excess_ci = bootstrap_difference_ci(
        strategy_returns,
        benchmark_returns,
        iterations=2000,
        confidence=confidence,
        seed=seed + 2,
    )
    permutation = permutation_test(
        strategy_returns,
        benchmark_returns,
        iterations=5000,
        seed=seed + 3,
        paired=False,
    )

    from .metrics import excess_kurtosis, kurtosis, skewness

    skew = skewness(strategy_returns)
    kurt = kurtosis(strategy_returns)
    observed_sharpe = sharpe_from_returns(strategy_returns, annualization, risk_free_rate)
    psr = None
    dsr = None
    pbo = None
    trial_sharpes = []
    if grid_cells:
        trial_sharpes = [
            cell["metrics"]["sharpe"]
            for cell in grid_cells
            if cell.get("metrics") and cell["metrics"].get("sharpe") is not None
        ]
    if observed_sharpe is not None and observations >= 2:
        psr = {
            "supported": True,
            "probabilisticSharpeRatio": probabilistic_sharpe_ratio(
                observed_sharpe / math.sqrt(annualization), 0.0, observations, skew, kurt
            ),
            "observedSharpe": observed_sharpe,
            "skewness": skew,
            "kurtosis": kurt,
            "excessKurtosis": kurt - 3.0,
            "observations": observations,
        }
    if trial_sharpes:
        sharpe_std_dev = sample_deviation(trial_sharpes) / math.sqrt(annualization)
        dsr = deflated_sharpe_ratio(
            observed_sharpe if observed_sharpe is not None else 0.0,
            observations,
            len(trial_sharpes),
            sharpe_std_dev,
            skew,
            kurt,
            annualization=annualization,
        )
        dsr["trialsUsed"] = len(trial_sharpes)
        if dsr.get("kurtosis") is not None:
            dsr["excessKurtosis"] = dsr["kurtosis"] - 3.0
    if grid_cells and len(grid_cells) >= 2 and observations >= pbo_blocks * 2:
        matrix = _performance_matrix(grid_cells, observations)
        pbo = probability_of_backtest_overfitting(matrix, blocks=pbo_blocks)
    return {
        "sharpeConfidenceInterval": sharpe_ci,
        "meanTradeReturnConfidenceInterval": mean_trade_ci,
        "excessReturnConfidenceInterval": excess_ci,
        "permutationTest": permutation,
        "probabilisticSharpeRatio": psr,
        "deflatedSharpeRatio": dsr,
        "probabilityOfBacktestOverfitting": pbo,
        "sampleQuality": [
            sample_quality(observations, MINIMUM_PERIODS, "periodic returns"),
            sample_quality(len(trade_returns), 5, "trades"),
        ],
        "method": {
            "confidenceIntervals": "percentile bootstrap over resampled observations",
            "permutationTest": "pooled-label shuffle on the mean return difference",
            "dsr": "Bailey & Lopez de Prado deflated Sharpe ratio",
            "pbo": "CSCV (combinatorially symmetric cross-validation)",
        },
    }


def _performance_matrix(grid_cells, observations):
    """Build the (time x strategy) matrix used by the CSCV PBO estimator."""
    series = []
    for cell in grid_cells:
        values = cell.get("series")
        if not values:
            continue
        series.append(values[:observations])
    if not series:
        return []
    width = min(len(values) for values in series)
    matrix = []
    for index in range(width):
        matrix.append([values[index] for values in series])
    return matrix


def run_cross_asset(series_by_symbol, params: StrategyParams, costs: CostModel):
    """Validate one parameter set across several assets."""
    assets = []
    for symbol, series in sorted(series_by_symbol.items()):
        candles = series["candles"] if isinstance(series, dict) else series
        if len(candles) < params.slow + 2:
            assets.append(
                {
                    "symbol": symbol,
                    "supported": False,
                    "reason": f"Only {len(candles)} bars available; {params.slow + 2} are required.",
                    "metrics": None,
                }
            )
            continue
        result = run_ema_crossover(candles, params, costs)
        assets.append({"symbol": symbol, "supported": True, "reason": None, **_compact(result)})
    evaluated = [asset for asset in assets if asset.get("supported")]
    sharpes = [asset["metrics"]["sharpe"] for asset in evaluated if asset["metrics"].get("sharpe") is not None]
    returns = [asset["metrics"]["totalReturn"] for asset in evaluated if asset["metrics"].get("totalReturn") is not None]
    return {
        "assets": assets,
        "aggregate": {
            "assets": len(assets),
            "evaluated": len(evaluated),
            "positiveReturnFraction": sum(1 for value in returns if value > 0) / len(returns) if returns else None,
            "medianSharpe": quantile(sharpes, 0.5) if sharpes else None,
            "meanSharpe": mean(sharpes) if sharpes else None,
            "worstSharpe": min(sharpes) if sharpes else None,
            "bestSharpe": max(sharpes) if sharpes else None,
            "shareBeatingBenchmark": None,
        },
        "caveats": [
            "Survivorship bias cannot be eliminated without point-in-time universe membership data; "
            "the symbol list is whatever the caller requested and is recorded in the experiment.",
            "Assets are validated independently; no cross-asset correlation is used for selection.",
        ],
    }


def run_cross_period(candles, params: StrategyParams, costs: CostModel, minimum_bars=None):
    """Validate the strategy on consecutive calendar periods (years by default)."""
    minimum_bars = minimum_bars or (params.slow + 2)
    buckets = {}
    for index, candle in enumerate(candles):
        year = datetime.fromtimestamp(candle["time"], tz=timezone.utc).year
        buckets.setdefault(year, []).append(index)
    periods = []
    for year in sorted(buckets):
        indices = buckets[year]
        subset = [candles[index] for index in indices]
        if len(subset) < minimum_bars:
            periods.append(
                {
                    "label": str(year),
                    "bars": len(subset),
                    "supported": False,
                    "reason": f"Only {len(subset)} bars in {year}; {minimum_bars} are required.",
                    "metrics": None,
                    "trades": 0,
                }
            )
            continue
        result = run_ema_crossover(subset, params, costs)
        periods.append(
            {
                "label": str(year),
                "bars": len(subset),
                "supported": True,
                "reason": None,
                **_compact(result),
            }
        )
    evaluated = [period for period in periods if period.get("supported")]
    sharpes = [period["metrics"]["sharpe"] for period in evaluated if period["metrics"].get("sharpe") is not None]
    returns = [period["metrics"]["totalReturn"] for period in evaluated if period["metrics"].get("totalReturn") is not None]
    return {
        "periods": periods,
        "aggregate": {
            "periods": len(periods),
            "evaluated": len(evaluated),
            "positivePeriodFraction": sum(1 for value in returns if value > 0) / len(returns) if returns else None,
            "medianSharpe": quantile(sharpes, 0.5) if sharpes else None,
            "worstSharpe": min(sharpes) if sharpes else None,
            "bestSharpe": max(sharpes) if sharpes else None,
        },
        "assumption": "Each calendar year is tested independently with fresh capital and indicator state.",
    }


def run_monte_carlo_block(
    strategy_result,
    benchmark_result,
    candles,
    costs: CostModel,
    initial_capital,
    iterations=2000,
    null_iterations=1000,
    seed=0,
    block_size=5,
    annualization=252,
):
    """Monte Carlo simulations: trade bootstrap, block bootstrap and the null strategy."""
    periodic_returns = _periodic_returns_of(strategy_result, initial_capital)
    return {
        "tradeBootstrap": trade_bootstrap(
            strategy_result.trades,
            iterations=iterations,
            seed=seed,
            initial_capital=initial_capital,
            annualization=annualization,
        ),
        "blockBootstrap": block_bootstrap(
            periodic_returns,
            iterations=iterations,
            seed=seed + 1,
            block_size=block_size,
            initial_capital=initial_capital,
        ),
        "randomEntryNull": random_entry_null(
            candles,
            strategy_result.trades,
            costs,
            iterations=null_iterations,
            seed=seed + 2,
        ),
        "seed": seed,
    }


def run_regime_block(candles, strategy_result, lookback=20):
    """Causal regime classification and regime-conditional performance."""
    regimes = classify_regimes(candles, lookback=lookback)
    buckets = performance_by_regime(strategy_result, regimes)
    return {
        "config": regimes["config"],
        "counts": regimes["counts"],
        "byRegime": buckets,
        "assumption": (
            "Regime labels are causal: the label of a bar only uses bars up to that bar, so "
            "regime-conditional performance is free of look-ahead."
        ),
    }
