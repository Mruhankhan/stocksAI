"""Parameter sensitivity analysis and heatmap construction.

The sensitivity module answers one question honestly: *how much of the result
is the parameter choice and how much is the data?* It therefore

* evaluates a parameter grid on a strictly chronological slice of the data,
* reports every cell (never only the winner),
* exposes the grid as heatmap data (axes + matrix) so a UI can draw it
  without re-running the experiment, and
* summarises stability (dispersion, share of profitable cells, plateau size).

Selection is deterministic: the highest statistic wins, ties are broken by the
smaller maximum drawdown and finally by the parameter tuple in ascending
order, so the same inputs always select the same cell.
"""

from __future__ import annotations

import math

from .metrics import mean, median, quantile, sample_deviation
from .strategy import CostModel, StrategyParams, run_ema_crossover

#: Metrics that can drive the grid selection.
SUPPORTED_STATISTICS = (
    "sharpe",
    "sortino",
    "totalReturn",
    "cagr",
    "calmar",
    "profitFactor",
    "expectancyReturn",
)

#: Value used when a statistic is undefined (e.g. no trades -> no Sharpe).
MISSING_VALUE = float("-inf")


def _statistic_value(metrics, statistic):
    value = metrics.get(statistic)
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return None
    return float(value)


def build_grid(fast_values, slow_values, stop_loss_values=None, take_profit_values=None):
    """Expand parameter axes into a deterministic list of parameter sets."""
    fast_values = sorted({int(value) for value in fast_values})
    slow_values = sorted({int(value) for value in slow_values})
    stop_loss_values = list(stop_loss_values) if stop_loss_values else [None]
    take_profit_values = list(take_profit_values) if take_profit_values else [None]
    grid = []
    skipped = 0
    for fast in fast_values:
        for slow in slow_values:
            if fast >= slow:
                skipped += 1
                continue
            for stop_loss in stop_loss_values:
                for take_profit in take_profit_values:
                    grid.append(
                        {
                            "fast": fast,
                            "slow": slow,
                            "stopLoss": stop_loss,
                            "takeProfit": take_profit,
                        }
                    )
    return {"grid": grid, "skippedCombinations": skipped}


def evaluate_grid(
    candles,
    grid,
    costs: CostModel,
    base_params: StrategyParams,
    statistic="sharpe",
    include_series=False,
):
    """Run every parameter set over ``candles`` and collect the statistics.

    When ``include_series`` is set, each cell also keeps its periodic return
    series. That series is what the CSCV overfitting estimator needs, and it
    is only produced on request because it is memory hungry.
    """
    if statistic not in SUPPORTED_STATISTICS:
        raise ValueError(f"statistic must be one of: {', '.join(SUPPORTED_STATISTICS)}.")
    cells = []
    for entry in grid:
        params = StrategyParams(
            fast=entry["fast"],
            slow=entry["slow"],
            stop_loss=entry.get("stopLoss", base_params.stop_loss),
            take_profit=entry.get("takeProfit", base_params.take_profit),
            position_size=base_params.position_size,
            initial_capital=base_params.initial_capital,
            annualization=base_params.annualization,
            risk_free_rate=base_params.risk_free_rate,
            confidence_level=base_params.confidence_level,
        )
        try:
            result = run_ema_crossover(candles, params, costs)
        except Exception as error:  # a single invalid combination must not kill the grid
            cells.append(
                {
                    "params": entry,
                    "statistic": statistic,
                    "value": None,
                    "error": str(error),
                    "metrics": None,
                    "trades": 0,
                }
            )
            continue
        value = _statistic_value(result.metrics, statistic)
        cell = {
            "params": entry,
            "statistic": statistic,
            "value": value,
            "error": None,
            "metrics": {
                key: result.metrics.get(key)
                for key in (
                    "totalReturn",
                    "cagr",
                    "sharpe",
                    "sortino",
                    "maxDrawdown",
                    "profitFactor",
                    "expectancyReturn",
                    "winRate",
                    "totalTrades",
                    "exposure",
                )
            },
            "trades": result.metrics.get("totalTrades", 0),
        }
        if include_series:
            from .metrics import daily_periodic_equity, periodic_returns

            cell["series"] = periodic_returns(
                daily_periodic_equity(result.equity), base_params.initial_capital
            )
        cells.append(cell)
    return cells


def build_heatmap(cells, x_key="slow", y_key="fast", statistic="sharpe"):
    """Assemble heatmap data (axes + value matrix) from evaluated cells."""
    x_values = sorted({cell["params"].get(x_key) for cell in cells}, key=lambda value: (value is None, value))
    y_values = sorted({cell["params"].get(y_key) for cell in cells}, key=lambda value: (value is None, value))
    lookup = {}
    for cell in cells:
        lookup[(cell["params"].get(y_key), cell["params"].get(x_key))] = cell
    matrix = []
    for y_value in y_values:
        row = []
        for x_value in x_values:
            cell = lookup.get((y_value, x_value))
            row.append(None if cell is None else cell.get("value"))
        matrix.append(row)
    finite = [value for row in matrix for value in row if value is not None]
    return {
        "statistic": statistic,
        "xAxis": {"key": x_key, "values": x_values},
        "yAxis": {"key": y_key, "values": y_values},
        "values": matrix,
        "cells": [
            {
                "x": cell["params"].get(x_key),
                "y": cell["params"].get(y_key),
                "value": cell.get("value"),
                "trades": cell.get("trades"),
                "error": cell.get("error"),
            }
            for cell in cells
        ],
        "min": min(finite) if finite else None,
        "max": max(finite) if finite else None,
    }


def stability_summary(cells, statistic="sharpe", plateau_ratio=0.9):
    """Summarise how stable the statistic is across the parameter grid."""
    values = [cell["value"] for cell in cells if cell.get("value") is not None]
    if not values:
        return {
            "cells": len(cells),
            "evaluated": 0,
            "positiveFraction": None,
            "mean": None,
            "median": None,
            "stdDev": None,
            "iqr": None,
            "min": None,
            "max": None,
            "plateauFraction": None,
            "plateauDefinition": f"cells with statistic >= {plateau_ratio} x best cell",
            "note": "No grid cell produced a defined statistic (usually: no trades in the window).",
        }
    best = max(values)
    positive = sum(1 for value in values if value > 0)
    if best > 0:
        plateau = sum(1 for value in values if value >= plateau_ratio * best)
    else:
        plateau = sum(1 for value in values if value >= 0)
    return {
        "cells": len(cells),
        "evaluated": len(values),
        "positiveFraction": positive / len(values),
        "mean": mean(values),
        "median": median(values),
        "stdDev": sample_deviation(values),
        "iqr": quantile(values, 0.75) - quantile(values, 0.25),
        "min": min(values),
        "max": best,
        "plateauFraction": plateau / len(values),
        "plateauDefinition": f"cells with statistic >= {plateau_ratio} x best cell",
        "note": None,
    }


def select_best(cells, statistic="sharpe"):
    """Pick the best cell deterministically.

    Ordering: highest statistic, then smallest maximum drawdown, then the
    lexicographically smallest parameter tuple.
    """
    candidates = [cell for cell in cells if cell.get("value") is not None]
    if not candidates:
        return None

    def sort_key(cell):
        drawdown = cell.get("metrics", {}).get("maxDrawdown")
        drawdown_value = drawdown if isinstance(drawdown, (int, float)) else float("inf")
        params = cell["params"]
        return (
            -cell["value"],
            drawdown_value,
            params.get("fast", 0),
            params.get("slow", 0),
            params.get("stopLoss") if params.get("stopLoss") is not None else -1,
            params.get("takeProfit") if params.get("takeProfit") is not None else -1,
        )

    return sorted(candidates, key=sort_key)[0]
