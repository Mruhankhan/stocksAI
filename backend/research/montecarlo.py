"""Monte Carlo simulation of trade sequences, return paths and null strategies.

Three simulators are provided:

* :func:`trade_bootstrap` - resamples the realised trade returns with
  replacement to show how much of the result depends on the *order and
  combination* of the trades that happened to occur.
* :func:`block_bootstrap` - circular block bootstrap of the periodic equity
  returns, which keeps short-horizon autocorrelation that an i.i.d. bootstrap
  would destroy.
* :func:`random_entry_null` - the random-entry ("null") strategy: the entry
  dates are randomised while the holding periods, the costs and the number of
  trades are kept, which isolates the value of the *timing* of the signal.

All simulators are seeded; the same seed always produces the same paths.
"""

from __future__ import annotations

import math
import random

from .metrics import mean, quantile, sample_deviation

#: Minimum number of trades required before a trade bootstrap is meaningful.
MINIMUM_TRADES = 5
#: Minimum number of periodic returns required for a block bootstrap.
MINIMUM_PERIODS = 30


def _max_drawdown(values):
    peak = values[0] if values else 0.0
    worst = 0.0
    for value in values:
        peak = max(peak, value)
        if peak > 0:
            worst = max(worst, 1 - value / peak)
    return worst


def _summarize(samples, percentiles=(0.05, 0.25, 0.5, 0.75, 0.95)):
    if not samples:
        return {}
    summary = {
        "mean": mean(samples),
        "stdDev": sample_deviation(samples),
        "min": min(samples),
        "max": max(samples),
    }
    for probability in percentiles:
        summary[f"p{int(probability * 100):02d}"] = quantile(samples, probability)
    return summary


def trade_bootstrap(
    trades,
    iterations=2000,
    seed=0,
    initial_capital=10000.0,
    annualization=252,
):
    """Bootstrap the trade sequence and report the distribution of outcomes."""
    returns = [trade["return"] for trade in trades if trade.get("return") is not None]
    if len(returns) < MINIMUM_TRADES:
        return {
            "supported": False,
            "method": "trade-bootstrap",
            "iterations": 0,
            "reason": (
                f"{len(returns)} trade(s) available, {MINIMUM_TRADES} required for a trade bootstrap."
            ),
        }
    holding_periods = [trade.get("barsHeld", 1) or 1 for trade in trades]
    average_holding = mean(holding_periods)
    trades_per_year = annualization / average_holding if average_holding > 0 else annualization
    rng = random.Random(seed)
    terminal_returns = []
    drawdowns = []
    sharpes = []
    for _ in range(iterations):
        sample = [returns[rng.randrange(len(returns))] for _ in range(len(returns))]
        equity = [initial_capital]
        for value in sample:
            equity.append(equity[-1] * (1 + value))
        terminal_returns.append(equity[-1] / initial_capital - 1)
        drawdowns.append(_max_drawdown(equity))
        deviation = sample_deviation(sample)
        if deviation > 0:
            sharpes.append(mean(sample) / deviation * math.sqrt(trades_per_year))
    losses = sum(1 for value in terminal_returns if value <= 0)
    severe = sum(1 for value in drawdowns if value >= 0.5)
    return {
        "supported": True,
        "method": "trade-bootstrap",
        "iterations": iterations,
        "seed": seed,
        "trades": len(returns),
        "averageHoldingPeriodBars": average_holding,
        "tradesPerYear": trades_per_year,
        "terminalReturn": _summarize(terminal_returns),
        "maxDrawdown": _summarize(drawdowns),
        "sharpe": _summarize(sharpes),
        "probabilityOfLoss": losses / iterations,
        "probabilityOf50PercentDrawdown": severe / iterations,
        "reason": None,
    }


def block_bootstrap(
    periodic_returns,
    iterations=2000,
    seed=0,
    block_size=5,
    initial_capital=10000.0,
):
    """Circular block bootstrap of the periodic return series."""
    values = list(periodic_returns)
    if len(values) < MINIMUM_PERIODS:
        return {
            "supported": False,
            "method": "circular-block-bootstrap",
            "iterations": 0,
            "reason": (
                f"{len(values)} periodic return(s) available, {MINIMUM_PERIODS} required for a "
                "block bootstrap."
            ),
        }
    block_size = max(1, min(int(block_size), len(values)))
    rng = random.Random(seed)
    count = len(values)
    terminal_returns = []
    drawdowns = []
    for _ in range(iterations):
        blocks = []
        while len(blocks) * block_size < count:
            start = rng.randrange(count)
            blocks.extend(values[(start + offset) % count] for offset in range(block_size))
        sample = blocks[:count]
        equity = [initial_capital]
        for value in sample:
            equity.append(equity[-1] * (1 + value))
        terminal_returns.append(equity[-1] / initial_capital - 1)
        drawdowns.append(_max_drawdown(equity))
    return {
        "supported": True,
        "method": "circular-block-bootstrap",
        "iterations": iterations,
        "seed": seed,
        "blockSize": block_size,
        "observations": count,
        "terminalReturn": _summarize(terminal_returns),
        "maxDrawdown": _summarize(drawdowns),
        "probabilityOfLoss": sum(1 for value in terminal_returns if value <= 0) / iterations,
        "reason": None,
    }


def random_entry_null(
    candles,
    trades,
    costs,
    iterations=1000,
    seed=0,
):
    """Random-entry null strategy with matched trade count and holding periods.

    The null keeps the strategy's number of trades and its holding-period
    distribution, but enters at random bars. Every simulated trade pays the
    same costs as the real strategy (half spread + slippage on both sides plus
    the commission) and exits at the close of the bar that ends the matched
    holding period. The resulting p-value answers a single question: *is the
    entry timing better than random timing on this sample?*
    """
    if not trades:
        return {
            "supported": False,
            "method": "random-entry-null",
            "iterations": 0,
            "reason": "The strategy produced no trades, so no random-entry null can be compared.",
        }
    count = len(candles)
    holding_periods = [max(1, trade.get("barsHeld", 1) or 1) for trade in trades]
    fee_rate = costs.fee_bps / 10000
    half_spread = costs.spread_bps / 20000
    slippage_rate = costs.slippage_bps / 10000
    observed_returns = [trade["return"] for trade in trades if trade.get("return") is not None]
    if len(observed_returns) < MINIMUM_TRADES:
        return {
            "supported": False,
            "method": "random-entry-null",
            "iterations": 0,
            "reason": (
                f"{len(observed_returns)} trade(s) available, {MINIMUM_TRADES} required for a "
                "random-entry null."
            ),
        }

    def simulate_entry(entry_index, bars_held):
        exit_index = entry_index + bars_held
        if exit_index >= count:
            return None
        entry_price = candles[entry_index]["open"] * (1 + slippage_rate + half_spread)
        exit_price = candles[exit_index]["close"] * (1 - slippage_rate - half_spread)
        if entry_price <= 0:
            return None
        cost_basis = entry_price * (1 + fee_rate)
        proceeds = exit_price * (1 - fee_rate)
        return proceeds / cost_basis - 1

    rng = random.Random(seed)
    null_returns = []
    null_means = []
    for _ in range(iterations):
        sample = []
        for bars_held in holding_periods:
            max_start = count - bars_held - 1
            if max_start < 1:
                continue
            value = simulate_entry(rng.randint(1, max_start), bars_held)
            if value is not None:
                sample.append(value)
        if not sample:
            continue
        null_returns.extend(sample)
        null_means.append(mean(sample))

    if not null_means:
        return {
            "supported": False,
            "method": "random-entry-null",
            "iterations": iterations,
            "reason": "The sample is too short to simulate random entries with the observed holding periods.",
        }
    observed_mean = mean(observed_returns)
    observed_sharpe = None
    deviation = sample_deviation(observed_returns)
    if deviation > 0:
        average_holding = mean(holding_periods)
        trades_per_year = 252 / average_holding if average_holding > 0 else 252
        observed_sharpe = observed_mean / deviation * math.sqrt(trades_per_year)
    null_sharpes = []
    for _ in range(iterations):
        sample = []
        for bars_held in holding_periods:
            max_start = count - bars_held - 1
            if max_start < 1:
                continue
            value = simulate_entry(rng.randint(1, max_start), bars_held)
            if value is not None:
                sample.append(value)
        if len(sample) > 1:
            sample_dev = sample_deviation(sample)
            if sample_dev > 0:
                average_holding = mean(holding_periods)
                trades_per_year = 252 / average_holding if average_holding > 0 else 252
                null_sharpes.append(mean(sample) / sample_dev * math.sqrt(trades_per_year))
    better_or_equal = sum(1 for value in null_means if value >= observed_mean)
    p_value = better_or_equal / len(null_means)
    return {
        "supported": True,
        "method": "random-entry-null",
        "iterations": iterations,
        "seed": seed,
        "observedMeanTradeReturn": observed_mean,
        "observedTradeSharpe": observed_sharpe,
        "nullMeanTradeReturn": _summarize(null_means),
        "nullTradeSharpe": _summarize(null_sharpes),
        "pValue": p_value,
        "percentileRank": sum(1 for value in null_means if value < observed_mean) / len(null_means),
        "tradeCount": len(trades),
        "assumption": (
            "The null randomises entry bars only. Holding periods, trade count and costs are "
            "identical to the real strategy; exits happen at the close of the matched holding "
            "period, so protective exits are not part of the null."
        ),
        "reason": None,
    }
