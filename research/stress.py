"""Execution-cost stress testing.

A strategy that only works with zero-cost fills is not a strategy. This
module re-runs the same strategy under progressively harsher execution
assumptions and reports how much of the edge survives:

* fee multipliers (commission),
* quoted spread (half charged on each side),
* slippage,
* liquidity participation caps with multi-bar partial fills,
* a combined "institutional" scenario.

It also computes the **break-even round-trip cost**: the total one-way cost
(in basis points) at which the strategy's net profit over the sample is
exactly zero. Below that cost the strategy loses money on this sample, above
it the strategy makes money.
"""

from __future__ import annotations

import copy

from .strategy import CostModel, run_ema_crossover


def default_scenarios():
    """Named execution-cost scenarios (relative to the experiment's base cost).

    A scenario may either multiply the base cost (``feeMultiplier``,
    ``spreadMultiplier``, ``slippageMultiplier``) or set it outright
    (``feeBps``, ``spreadBps``, ``slippageBps``). Absolute values are used
    where the base assumption is often zero, so the scenario still means
    something (a liquid US large cap typically quotes 1-10 bps of spread).
    """
    return [
        {"name": "base", "description": "The costs configured for the experiment.", "feeMultiplier": 1.0, "spreadMultiplier": 1.0, "slippageMultiplier": 1.0, "participationRate": None, "partialFillBars": 1},
        {"name": "double_fees", "description": "Commission doubled (a cheaper broker tier is wrong).", "feeMultiplier": 2.0, "spreadMultiplier": 1.0, "slippageMultiplier": 1.0, "participationRate": None, "partialFillBars": 1},
        {"name": "wide_spread", "description": "Quoted spread of 10 bps (tripled from a typical retail base of 3 bps).", "spreadBps": 10.0, "feeMultiplier": 1.0, "slippageMultiplier": 1.0, "participationRate": None, "partialFillBars": 1},
        {"name": "high_slippage", "description": "Slippage quintupled (market impact / thin book).", "feeMultiplier": 1.0, "spreadMultiplier": 1.0, "slippageMultiplier": 5.0, "participationRate": None, "partialFillBars": 1},
        {"name": "illiquid", "description": "Only 5% of each bar's volume may be traded; orders fill over three bars.", "feeMultiplier": 1.0, "spreadMultiplier": 1.0, "slippageMultiplier": 1.0, "participationRate": 0.05, "partialFillBars": 3},
        {"name": "institutional_worst_case", "description": "Fees doubled, a 25 bps spread, quintupled slippage and a 5% volume cap with partial fills.", "feeMultiplier": 2.0, "spreadBps": 25.0, "slippageMultiplier": 5.0, "participationRate": 0.05, "partialFillBars": 3},
    ]


def apply_scenario(costs: CostModel, scenario):
    """Return the cost model of one scenario."""
    return CostModel(
        fee_bps=scenario.get("feeBps", costs.fee_bps * scenario.get("feeMultiplier", 1.0)),
        spread_bps=scenario.get("spreadBps", costs.spread_bps * scenario.get("spreadMultiplier", 1.0)),
        slippage_bps=scenario.get("slippageBps", costs.slippage_bps * scenario.get("slippageMultiplier", 1.0)),
        participation_rate=scenario.get("participationRate", costs.participation_rate),
        partial_fill_bars=int(scenario.get("partialFillBars", costs.partial_fill_bars)),
    )


def run_stress(candles, params, costs: CostModel, scenarios=None):
    """Re-run the strategy under each scenario and compare with the base case."""
    scenarios = scenarios or default_scenarios()
    rows = []
    base_metrics = None
    for scenario in scenarios:
        scenario_costs = apply_scenario(costs, scenario)
        result = run_ema_crossover(candles, params, scenario_costs)
        metrics = result.metrics
        if base_metrics is None:
            base_metrics = metrics
        rows.append(
            {
                "name": scenario.get("name"),
                "description": scenario.get("description"),
                "costs": scenario_costs.to_dict(),
                "metrics": {
                    key: metrics.get(key)
                    for key in (
                        "totalReturn",
                        "cagr",
                        "sharpe",
                        "sortino",
                        "maxDrawdown",
                        "profitFactor",
                        "expectancyReturn",
                        "totalTrades",
                        "winRate",
                    )
                },
                "deltaTotalReturn": _delta(metrics.get("totalReturn"), base_metrics.get("totalReturn")),
                "deltaSharpe": _delta(metrics.get("sharpe"), base_metrics.get("sharpe")),
                "deltaMaxDrawdown": _delta(metrics.get("maxDrawdown"), base_metrics.get("maxDrawdown")),
                "unfilled": result.unfilled,
                "warnings": result.warnings,
            }
        )
    return {"scenarios": rows, "base": "base"}


def _delta(value, base):
    if value is None or base is None:
        return None
    return value - base


def break_even_cost(candles, params, costs: CostModel, tolerance=0.01, max_iterations=40):
    """Per-side execution cost (bps) at which the strategy's net profit is zero.

    The search is a bisection on an additional per-side price impact applied
    to every fill (implemented as extra slippage, which the engine charges in
    full on each side). Fees stay at their configured level.

    Reported values:

    * ``configuredOneWayBps`` - configured per-side execution cost, i.e. half
      the quoted spread plus slippage (fees excluded).
    * ``additionalOneWayBps`` - the extra per-side cost that removes the edge.
    * ``breakEvenOneWayBps`` - configured + additional: the total per-side
      execution cost the sample's edge can absorb.
    * ``breakEvenRoundTripBps`` - twice the per-side value.

    (An earlier version added the extra cost to both spread and slippage,
    which charged 1.5x the reported amount per side.)
    """
    def net_profit(extra_one_way_bps):
        stress_costs = CostModel(
            fee_bps=costs.fee_bps,
            spread_bps=costs.spread_bps,
            slippage_bps=costs.slippage_bps + extra_one_way_bps,
            participation_rate=costs.participation_rate,
            partial_fill_bars=costs.partial_fill_bars,
        )
        result = run_ema_crossover(candles, params, stress_costs)
        return sum(trade["netPnl"] for trade in result.trades)

    base_profit = net_profit(0.0)
    if base_profit <= 0:
        return {
            "supported": False,
            "breakEvenOneWayBps": None,
            "breakEvenRoundTripBps": None,
            "netProfitAtBaseCost": base_profit,
            "reason": (
                "The strategy is already unprofitable at the configured costs, so no break-even "
                "cost exists above the current cost level."
            ),
        }
    low, high = 0.0, 1000.0
    if net_profit(high) > 0:
        return {
            "supported": False,
            "breakEvenOneWayBps": None,
            "breakEvenRoundTripBps": None,
            "netProfitAtBaseCost": base_profit,
            "reason": "The strategy remains profitable at +1000 bps per side; the break-even cost is above the search range.",
        }
    for _ in range(max_iterations):
        middle = (low + high) / 2
        if net_profit(middle) > 0:
            low = middle
        else:
            high = middle
        if high - low <= tolerance:
            break
    additional = (low + high) / 2
    configured = costs.spread_bps / 2 + costs.slippage_bps
    return {
        "supported": True,
        "configuredOneWayBps": configured,
        "additionalOneWayBps": additional,
        "breakEvenOneWayBps": configured + additional,
        "breakEvenRoundTripBps": (configured + additional) * 2,
        "feeBpsPerSide": costs.fee_bps,
        "netProfitAtBaseCost": base_profit,
        "reason": None,
    }
