"""Reproducible experiment records.

An experiment record is the unit of evidence produced by the research engine.
It always contains:

* the normalised request (strategy parameters, cost model, analyses, seed),
* the data provenance per symbol (provider, window, content hash),
* the engine name/version and the execution model,
* the results of every requested analysis,
* the sample-quality report and the explicit list of limitations,
* a ``resultHash`` over the canonical result payload.

The ``experimentId`` is derived from the request, the data content hashes, the
engine version and the seed, so the same experiment always has the same id
and the same result hash.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import platform
from datetime import datetime, timezone

from . import ENGINE_NAME, ENGINE_VERSION, EXECUTION_MODEL
from .contracts import ANALYSES, ExperimentRequest
from .metrics import sample_quality
from .montecarlo import random_entry_null
from .sensitivity import build_grid, build_heatmap, evaluate_grid, select_best, stability_summary
from .splits import chronological_splits
from .strategy import CostModel, StrategyParams, run_buy_and_hold, run_ema_crossover
from .evidence import assess_evidence
from .stress import break_even_cost, default_scenarios, run_stress
from .validation import (
    benchmark_comparison,
    run_cross_asset,
    run_cross_period,
    run_monte_carlo_block,
    run_regime_block,
    run_split_validation,
    run_statistics_block,
    run_walk_forward,
)

#: Maximum number of parameter combinations evaluated in one experiment.
MAX_GRID_CELLS = 64
#: Maximum number of walk-forward folds evaluated in one experiment.
MAX_FOLDS = 40


def _canonical_numbers(value):
    """Represent every number one way so equal values hash equally.

    ``5`` and ``5.0`` compare equal but serialize differently; a replayed
    request (pydantic turns 5 into 5.0) used to produce a different result
    hash for an identical result. Integral floats become ints and other
    floats are rounded to 12 significant digits, far below any economically
    meaningful difference but above float summation-order noise.
    """
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, dict):
        return {key: _canonical_numbers(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_canonical_numbers(item) for item in value]
    if isinstance(value, float):
        if not math.isfinite(value):
            return None
        if value.is_integer() and abs(value) < 2 ** 53:
            return int(value)
        return float(f"{value:.12g}")
    return value


def canonical_json(payload):
    """Stable JSON representation used for hashing."""
    return json.dumps(_canonical_numbers(payload), sort_keys=True, separators=(",", ":"), default=str)


def json_safe(value):
    """Replace non-finite floats with ``None`` so the payload is valid JSON.

    ``Infinity`` is not allowed by the JSON specification; a non-finite value
    (for example the logit of a CSCV split where the in-sample winner was the
    worst out-of-sample) is reported as ``null`` instead of breaking the
    response.
    """
    if isinstance(value, dict):
        return {key: json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [json_safe(item) for item in value]
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    return value


def hash_payload(payload):
    """SHA-256 of a payload's canonical JSON."""
    return hashlib.sha256(canonical_json(payload).encode("utf-8")).hexdigest()


class ExperimentStore:
    """In-memory experiment store with optional JSON persistence."""

    def __init__(self, directory=None, max_records=100):
        self.directory = directory
        self.max_records = max_records
        self._records = {}
        self._order = []
        if directory:
            os.makedirs(directory, exist_ok=True)

    def put(self, record):
        experiment_id = record["experimentId"]
        self._records[experiment_id] = record
        if experiment_id not in self._order:
            self._order.append(experiment_id)
        while len(self._order) > self.max_records:
            oldest = self._order.pop(0)
            self._records.pop(oldest, None)
        if self.directory:
            path = os.path.join(self.directory, f"{experiment_id}.json")
            with open(path, "w", encoding="utf-8") as handle:
                json.dump(record, handle, indent=2, default=str)
        return record

    def get(self, experiment_id):
        return self._records.get(experiment_id)

    def list(self):
        return [
            {
                "experimentId": record["experimentId"],
                "createdAt": record.get("createdAt"),
                "symbols": record.get("request", {}).get("symbols"),
                "seed": record.get("seed"),
                "resultHash": record.get("resultHash"),
            }
            for record in (self._records[item] for item in self._order)
        ]

    def clear(self):
        self._records.clear()
        self._order.clear()


def _params_from_request(request: ExperimentRequest) -> StrategyParams:
    strategy = request.strategy
    return StrategyParams(
        fast=strategy.fast,
        slow=strategy.slow,
        stop_loss=strategy.stopLoss,
        take_profit=strategy.takeProfit,
        position_size=strategy.positionSize,
        initial_capital=strategy.initialCapital,
        annualization=strategy.annualization,
        risk_free_rate=strategy.riskFreeRate,
        confidence_level=strategy.confidenceLevel,
    )


def _costs_from_request(request: ExperimentRequest) -> CostModel:
    costs = request.costs
    return CostModel(
        fee_bps=costs.feeBps,
        spread_bps=costs.spreadBps,
        slippage_bps=costs.slippageBps,
        participation_rate=costs.participationRate,
        partial_fill_bars=costs.partialFillBars,
    )


def _grid_from_request(request: ExperimentRequest):
    grid_spec = request.grid
    built = build_grid(
        grid_spec.fastValues,
        grid_spec.slowValues,
        grid_spec.stopLossValues,
        grid_spec.takeProfitValues,
    )
    grid = built["grid"]
    if len(grid) > MAX_GRID_CELLS:
        raise ValueError(
            f"The parameter grid has {len(grid)} combinations; the limit is {MAX_GRID_CELLS}. "
            "Reduce the number of fast/slow values."
        )
    return grid, built["skippedCombinations"]


async def run_experiment(request: ExperimentRequest, service, store=None):
    """Run every requested analysis and build the reproducible record."""
    params = _params_from_request(request)
    costs = _costs_from_request(request)
    analyses = [name for name in request.analyses if name in ANALYSES]
    unknown = [name for name in request.analyses if name not in ANALYSES]
    if not analyses:
        raise ValueError(f"At least one analysis is required. Available: {', '.join(ANALYSES)}.")

    symbols = [symbol.upper() for symbol in request.symbols]
    series_by_symbol = {}
    provenance = {}
    warnings = []
    for symbol in symbols:
        series = await service.fetch_daily(
            symbol,
            start=request.start_date,
            end=request.end_date,
            as_of=request.as_of,
        )
        series_by_symbol[symbol] = series
        provenance[symbol] = series.provenance
        warnings.extend(f"[{symbol}] {warning}" for warning in series.warnings)

    benchmark_symbol = request.benchmarkSymbol.upper() if request.benchmarkSymbol else None
    benchmark_series = None
    if benchmark_symbol and benchmark_symbol not in series_by_symbol and "benchmark" in analyses:
        benchmark_series = await service.fetch_daily(
            benchmark_symbol,
            start=request.start_date,
            end=request.end_date,
            as_of=request.as_of,
        )
        provenance[benchmark_symbol] = benchmark_series.provenance

    primary_symbol = symbols[0]
    primary_series = series_by_symbol[primary_symbol]
    candles = primary_series.candles
    if len(candles) < params.slow + 2:
        raise ValueError(
            f"{primary_symbol} has {len(candles)} daily bars in the requested window; at least "
            f"{params.slow + 2} are required for this strategy."
        )

    strategy_result = run_ema_crossover(candles, params, costs, symbol=primary_symbol)
    benchmark_candles = (
        benchmark_series.candles if benchmark_series is not None else candles
    )
    benchmark_result = run_buy_and_hold(benchmark_candles, params, costs, symbol=benchmark_symbol)

    results = {}
    sample_quality_report = []

    grid = []
    skipped = 0
    grid_cells = None
    if any(name in analyses for name in ("sensitivity", "statistics", "walk_forward")):
        grid, skipped = _grid_from_request(request)
        grid_cells = evaluate_grid(
            candles,
            grid,
            costs,
            params,
            statistic=request.grid.statistic,
            include_series=True,
        )

    if "splits" in analyses:
        results["splits"] = run_split_validation(
            candles,
            params,
            costs,
            fractions={
                "inSample": request.split.inSample,
                "validation": request.split.validation,
                "outOfSample": request.split.outOfSample,
            },
        )
        warnings.extend(results["splits"]["warnings"])
        for segment in results["splits"]["segments"]:
            sample_quality_report.append(
                sample_quality(segment["bars"], 60, f"split segment '{segment['name']}'")
            )

    if "sensitivity" in analyses and grid_cells is not None:
        split = chronological_splits(
            candles,
            in_sample=request.split.inSample,
            validation=request.split.validation,
            out_of_sample=request.split.outOfSample,
        )
        segment_heatmaps = {}
        for item in split["segments"]:
            if len(item["candles"]) < params.slow + 2:
                segment_heatmaps[item["name"]] = {
                    "supported": False,
                    "reason": f"{item['bars']} bars are not enough to evaluate the grid.",
                }
                continue
            cells = evaluate_grid(
                item["candles"],
                grid,
                costs,
                params,
                statistic=request.grid.statistic,
            )
            segment_heatmaps[item["name"]] = {
                "supported": True,
                "heatmap": build_heatmap(cells, statistic=request.grid.statistic),
                "stability": stability_summary(cells, statistic=request.grid.statistic),
                "best": select_best(cells, statistic=request.grid.statistic),
            }
        best = select_best(grid_cells, statistic=request.grid.statistic)
        results["sensitivity"] = {
            "statistic": request.grid.statistic,
            "gridSize": len(grid),
            "skippedCombinations": skipped,
            "heatmap": build_heatmap(grid_cells, statistic=request.grid.statistic),
            "stability": stability_summary(grid_cells, statistic=request.grid.statistic),
            "best": best,
            "bySegment": segment_heatmaps,
            "cells": grid_cells,
        }
        sample_quality_report.append(sample_quality(len(grid_cells), 10, "parameter grid"))

    if "walk_forward" in analyses and grid_cells is not None:
        walk_forward = run_walk_forward(
            candles,
            costs,
            params,
            grid_spec={
                "fastValues": request.grid.fastValues,
                "slowValues": request.grid.slowValues,
            },
            train_bars=request.walkForward.trainBars,
            test_bars=request.walkForward.testBars,
            step=request.walkForward.step,
            anchored=request.walkForward.anchored,
            statistic=request.grid.statistic,
            max_folds=MAX_FOLDS,
        )
        results["walkForward"] = walk_forward
        warnings.extend(walk_forward["warnings"])
        sample_quality_report.append(
            sample_quality(walk_forward["aggregate"]["evaluatedFolds"], 5, "walk-forward folds")
        )

    if "monte_carlo" in analyses:
        results["monteCarlo"] = run_monte_carlo_block(
            strategy_result,
            benchmark_result,
            candles,
            costs,
            params.initial_capital,
            iterations=request.monteCarlo.iterations,
            null_iterations=request.monteCarlo.nullIterations,
            seed=request.seed,
            block_size=request.monteCarlo.blockSize,
            annualization=params.annualization,
        )

    if "null" in analyses:
        results["nullStrategy"] = random_entry_null(
            candles,
            strategy_result.trades,
            costs,
            iterations=request.monteCarlo.nullIterations,
            seed=request.seed,
        )

    if "statistics" in analyses:
        results["statistics"] = run_statistics_block(
            strategy_result,
            benchmark_result,
            params.initial_capital,
            grid_cells=grid_cells,
            annualization=params.annualization,
            risk_free_rate=params.risk_free_rate,
            confidence=request.strategy.confidenceLevel,
            seed=request.seed,
        )
        for entry in results["statistics"]["sampleQuality"]:
            sample_quality_report.append(entry)

    if "benchmark" in analyses:
        results["benchmark"] = benchmark_comparison(
            strategy_result,
            benchmark_result,
            params.initial_capital,
            annualization=params.annualization,
            risk_free_rate=params.risk_free_rate,
        )
        results["benchmark"]["benchmarkSymbol"] = benchmark_symbol or primary_symbol
        results["benchmark"]["benchmarkMetrics"] = {
            key: benchmark_result.metrics.get(key)
            for key in ("totalReturn", "cagr", "sharpe", "maxDrawdown", "volatility")
        }

    if "stress" in analyses:
        scenarios = default_scenarios()
        if request.stress.scenarios:
            wanted = set(request.stress.scenarios)
            scenarios = [item for item in scenarios if item["name"] in wanted]
        if request.stress.custom:
            scenarios.extend(request.stress.custom)
        results["stress"] = {
            **run_stress(candles, params, costs, scenarios),
            "breakEvenCost": break_even_cost(candles, params, costs),
        }

    if "regimes" in analyses:
        results["regimes"] = run_regime_block(candles, strategy_result, lookback=request.regimes.lookback)

    if "cross_period" in analyses:
        results["crossPeriod"] = run_cross_period(candles, params, costs)

    if "cross_asset" in analyses:
        payload = {}
        for symbol, series in series_by_symbol.items():
            payload[symbol] = {"candles": series.candles}
        results["crossAsset"] = run_cross_asset(payload, params, costs)
        results["crossAsset"]["caveats"].append(
            "Cross-asset validation only covers the requested symbols; a point-in-time universe "
            "snapshot is not available, so survivorship bias can only be reported, not removed."
        )

    results["primary"] = {
        "symbol": primary_symbol,
        "metrics": strategy_result.metrics,
        "trades": strategy_result.trades,
        "warnings": strategy_result.warnings,
        "unfilled": strategy_result.unfilled,
        "settings": strategy_result.settings,
        "equity": strategy_result.equity,
        "benchmarkEquity": strategy_result.benchmark_equity,
        "startTime": strategy_result.start_time,
        "endTime": strategy_result.end_time,
        "bars": strategy_result.bars,
    }

    # The per-cell return series are only needed internally (CSCV); dropping
    # them keeps the experiment record a reasonable size.
    if grid_cells:
        for cell in grid_cells:
            cell.pop("series", None)

    if unknown:
        warnings.append(f"Unknown analyses were ignored: {', '.join(unknown)}.")

    limitations = [
        "The strategy engine is long-only and trades a single instrument; no shorting, leverage or "
        "borrowing cost. Corporate actions enter only through split-adjusted prices and the "
        "dividend back-adjustment recorded in data.provenance.",
        "Survivorship bias cannot be eliminated without point-in-time universe membership data; "
        "the requested symbol list is recorded so the selection is auditable.",
        "Bootstrap intervals resample observations independently and therefore understate "
        "uncertainty when returns are autocorrelated; the block bootstrap is reported next to them.",
        "The Deflated Sharpe Ratio and the Probability of Backtest Overfitting are only "
        "meaningful when enough independent trials and observations exist; unsupported cases are "
        "reported with a reason instead of a number.",
        "Random-entry nulls randomise entry timing only; they do not model the protective exits "
        "of the real strategy.",
    ]

    normalized_request = request.normalized()
    results = json_safe(results)
    result_hash = hash_payload(results)
    evidence = assess_evidence(results, sample_quality_report)
    experiment_id = "exp_" + hash_payload(
        {
            "request": normalized_request,
            "data": {symbol: info.get("contentHash") for symbol, info in provenance.items()},
            "engine": ENGINE_VERSION,
        }
    )[:16]
    record = {
        "experimentId": experiment_id,
        "createdAt": datetime.now(tz=timezone.utc).isoformat(),
        "engine": {
            "name": ENGINE_NAME,
            "version": ENGINE_VERSION,
            "executionModel": EXECUTION_MODEL,
            "python": platform.python_version(),
        },
        "request": normalized_request,
        "seed": request.seed,
        "data": {"provenance": provenance, "dataMode": "historical"},
        "results": results,
        "evidence": evidence,
        "sampleQuality": sample_quality_report,
        "warnings": warnings,
        "limitations": limitations,
        "resultHash": result_hash,
        "reproducible": True,
        "reproduction": {
            "how": (
                "POST the stored request to /api/research/experiment with the same seed and the "
                "same data window; the engine version and the data content hashes are part of the "
                "experiment id."
            ),
            "request": normalized_request,
        },
    }
    if store is not None:
        store.put(record)
    return record
