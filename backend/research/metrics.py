"""Performance metrics for the research engine.

The formulas are a faithful port of ``frontend/lib/quant/metrics.js`` so a
research experiment and the browser backtest report the same numbers for the
same candles. ``tests/unit/research-parity.test.js`` (node) and
``tests/backend/test_research_engine.py`` (python) both assert this against one
shared golden fixture, so the two engines cannot drift apart silently.

Everything here is deterministic and dependency-free (standard library only).
"""

from __future__ import annotations

import math

DAYS_PER_YEAR = 365.25
SECONDS_PER_DAY = 86400


def mean(values):
    """Arithmetic mean; 0 for an empty sample (callers guard the sample size)."""
    values = list(values)
    if not values:
        return 0.0
    return sum(values) / len(values)


def sample_deviation(values):
    """Sample standard deviation (n-1 denominator); 0 for fewer than 2 points."""
    values = list(values)
    if len(values) < 2:
        return 0.0
    average = mean(values)
    return math.sqrt(sum((value - average) ** 2 for value in values) / (len(values) - 1))


def sample_variance(values):
    """Sample variance (n-1 denominator)."""
    values = list(values)
    if len(values) < 2:
        return 0.0
    average = mean(values)
    return sum((value - average) ** 2 for value in values) / (len(values) - 1)


def skewness(values):
    """Adjusted Fisher-Pearson sample skewness G1.

    G1 = sqrt(n(n-1)) / (n-2) * m3 / m2**1.5 with population central moments
    m_k = sum((x - mean)**k) / n (the estimator used by Excel SKEW and
    ``scipy.stats.skew(bias=False)``).
    """
    values = list(values)
    n = len(values)
    if n < 3:
        return 0.0
    average = mean(values)
    m2 = sum((value - average) ** 2 for value in values) / n
    if m2 <= 0:
        return 0.0
    m3 = sum((value - average) ** 3 for value in values) / n
    return math.sqrt(n * (n - 1)) / (n - 2) * m3 / m2 ** 1.5


def excess_kurtosis(values):
    """Bias-corrected sample excess kurtosis G2 (normal distribution == 0).

    G2 = n(n+1) / ((n-1)(n-2)(n-3)) * sum((x-mean)**4) / s**4
         - 3 (n-1)**2 / ((n-2)(n-3))
    with s the sample (n-1) standard deviation. Matches Excel KURT and
    ``scipy.stats.kurtosis(bias=False)``.
    """
    values = list(values)
    n = len(values)
    if n < 4:
        return 0.0
    average = mean(values)
    variance = sum((value - average) ** 2 for value in values) / (n - 1)
    if variance <= 0:
        return 0.0
    fourth = sum((value - average) ** 4 for value in values)
    return (
        n * (n + 1) / ((n - 1) * (n - 2) * (n - 3)) * fourth / variance ** 2
        - 3 * (n - 1) ** 2 / ((n - 2) * (n - 3))
    )


def kurtosis(values):
    """Non-excess sample kurtosis (normal distribution == 3) = G2 + 3.

    The probabilistic/deflated Sharpe formulas use the non-excess value
    (``(gamma4 - 1) / 4``). An earlier version divided the fourth moment by n
    before applying the bias correction and returned about -3 for any data,
    which inflated PSR/DSR; see tests/backend/test_research_engine.py.
    """
    values = list(values)
    if len(values) < 4:
        return 3.0
    return excess_kurtosis(values) + 3.0


def median(values):
    """Sample median."""
    values = sorted(float(value) for value in values)
    if not values:
        return None
    middle = len(values) // 2
    if len(values) % 2:
        return values[middle]
    return (values[middle - 1] + values[middle]) / 2


def quantile(values, probability):
    """Linear-interpolation quantile (same convention as numpy's default)."""
    values = sorted(float(value) for value in values)
    if not values:
        return None
    if probability <= 0:
        return values[0]
    if probability >= 1:
        return values[-1]
    position = (len(values) - 1) * probability
    lower = math.floor(position)
    upper = math.ceil(position)
    if lower == upper:
        return values[lower]
    return values[lower] + (values[upper] - values[lower]) * (position - lower)


def daily_periodic_equity(equity):
    """Keep the last equity mark in each UTC day, in source order."""
    by_day = {}
    for point in equity:
        day = math.floor(point["time"] / SECONDS_PER_DAY) * SECONDS_PER_DAY
        by_day[day] = {**point, "day": day}
    return list(by_day.values())


def periodic_returns(equity, initial_capital):
    """Period returns anchored on the initial capital (first return is flat)."""
    returns = []
    previous = initial_capital
    for point in equity:
        returns.append(point["value"] / previous - 1)
        previous = point["value"]
    return returns


def calculate_drawdown(equity, initial_capital):
    """Deepest peak-to-trough decline of an equity curve."""
    peak = initial_capital
    peak_time = equity[0]["time"] if equity else None
    maximum = 0.0
    maximum_dollars = 0.0
    start_time = None
    end_time = None
    for point in equity:
        if point["value"] > peak:
            peak = point["value"]
            peak_time = point["time"]
        drawdown = 1 - point["value"] / peak if peak > 0 else 0.0
        if drawdown > maximum:
            maximum = drawdown
            maximum_dollars = peak - point["value"]
            start_time = peak_time
            end_time = point["time"]
    return {
        "maxDrawdown": maximum,
        "maxDollarDrawdown": maximum_dollars,
        "maxDrawdownStart": start_time,
        "maxDrawdownEnd": end_time,
    }


def historical_tail_risk(returns, confidence_level=0.95):
    """Historical (non-parametric) VaR and CVaR of a return series."""
    if not returns:
        return {"valueAtRisk": 0.0, "conditionalValueAtRisk": 0.0}
    ordered = sorted(returns)
    # Epsilon keeps exact ranks like (1-0.95)*20 == 1 from floating one sample deeper.
    index = max(0, math.ceil((1 - confidence_level) * len(ordered) - 1e-9) - 1)
    tail_value = ordered[index]
    tail = ordered[: index + 1]
    return {"valueAtRisk": -tail_value, "conditionalValueAtRisk": -mean(tail)}


def estimate_risk_of_ruin(
    win_rate=None,
    average_win=None,
    average_loss=None,
    total_trades=0,
    risk_per_trade=0.01,
):
    """Heuristic gambler's-ruin estimate from the empirical payoff profile.

    Mirrors ``estimateRiskOfRuin`` in ``frontend/lib/quant/metrics.js``: it is an
    illustrative estimate, not a probability guarantee. It assumes stationary
    independent trades and constant fractional risk.
    """
    win_rate = win_rate
    average_win = average_win
    average_loss = average_loss
    total_trades = total_trades or 0
    risk_per_trade = risk_per_trade
    common = {
        "riskPerTrade": risk_per_trade,
        "method": "gambler's ruin heuristic using empirical edge p - (1-p)/payoff and 1/riskPerTrade units",
        "isEstimate": True,
        "guarantee": False,
        "warning": (
            "Illustrative estimate only, not a guarantee; it assumes stationary "
            "independent trades and constant fractional risk."
        ),
    }
    if not total_trades or win_rate is None or average_win is None or average_loss is None:
        return {"riskOfRuin": {**common, "estimate": None}, "riskOfRuinEstimate": None}
    if not average_loss:
        estimate = 0.0 if average_win > 0 else None
        return {"riskOfRuin": {**common, "estimate": estimate}, "riskOfRuinEstimate": estimate}
    payoff = average_win / average_loss
    edge = win_rate - (1 - win_rate) / payoff
    estimate = 1.0 if edge <= 0 else min(1.0, ((1 - edge) / (1 + edge)) ** (1 / risk_per_trade))
    return {"riskOfRuin": {**common, "estimate": estimate}, "riskOfRuinEstimate": estimate}


def calculate_metrics(
    equity,
    daily_equity,
    trades,
    initial_capital,
    start_time,
    end_time,
    exposure,
    annualization=252,
    risk_free_rate=0.0,
    confidence_level=0.95,
    risk_per_trade=0.01,
):
    """Full metric bundle for an equity curve and its trade list."""
    final_capital = equity[-1]["value"] if equity else initial_capital
    total_return = final_capital / initial_capital - 1
    elapsed_years = max(0.0, (end_time - start_time) / (SECONDS_PER_DAY * DAYS_PER_YEAR))
    cagr = (final_capital / initial_capital) ** (1 / elapsed_years) - 1 if elapsed_years > 0 else None
    returns = periodic_returns(daily_equity, initial_capital)
    periodic_risk_free = (1 + risk_free_rate) ** (1 / annualization) - 1
    excess_returns = [value - periodic_risk_free for value in returns]
    deviation = sample_deviation(excess_returns)
    raw_deviation = sample_deviation(returns)
    downside_deviation = (
        math.sqrt(sum(min(0, value) ** 2 for value in excess_returns) / (len(excess_returns) - 1))
        if len(excess_returns) > 1
        else 0.0
    )
    average_excess_return = mean(excess_returns)
    sharpe = average_excess_return / deviation * math.sqrt(annualization) if deviation > 0 else None
    sortino = average_excess_return / downside_deviation * math.sqrt(annualization) if downside_deviation > 0 else None
    drawdown = calculate_drawdown(daily_equity, initial_capital)
    net_profit = final_capital - initial_capital
    recovery_factor = net_profit / drawdown["maxDollarDrawdown"] if drawdown["maxDollarDrawdown"] > 0 else None
    wins = [trade for trade in trades if trade["netPnl"] > 0]
    losses = [trade for trade in trades if trade["netPnl"] < 0]
    gross_profit = sum(trade["netPnl"] for trade in wins)
    gross_loss = -sum(trade["netPnl"] for trade in losses)
    has_trades = len(trades) > 0
    average_win = gross_profit / len(wins) if wins else None
    average_loss = gross_loss / len(losses) if losses else None
    win_rate = len(wins) / len(trades) if has_trades else None
    consecutive = 0
    max_consecutive = 0
    for trade in trades:
        consecutive = consecutive + 1 if trade["netPnl"] < 0 else 0
        max_consecutive = max(max_consecutive, consecutive)
    tail_risk = historical_tail_risk(returns, confidence_level)
    ruin = estimate_risk_of_ruin(
        win_rate=win_rate,
        average_win=average_win,
        average_loss=average_loss,
        total_trades=len(trades),
        risk_per_trade=risk_per_trade,
    )

    return {
        "initialCapital": initial_capital,
        "finalCapital": final_capital,
        "totalReturn": total_return,
        "cagr": cagr,
        "sharpe": sharpe,
        "sortino": sortino,
        **drawdown,
        "calmar": cagr / drawdown["maxDrawdown"] if drawdown["maxDrawdown"] > 0 and cagr is not None else None,
        "recoveryFactor": recovery_factor,
        "totalTrades": len(trades),
        "winRate": win_rate,
        "profitFactor": gross_profit / gross_loss if gross_loss > 0 else None,
        "expectancy": (gross_profit - gross_loss) / len(trades) if has_trades else None,
        "expectancyReturn": mean([trade["return"] for trade in trades]) if has_trades else None,
        "averageWin": average_win,
        "averageLoss": average_loss,
        "averageWinReturn": mean([trade["return"] for trade in wins]) if wins else None,
        "averageLossReturn": -mean([trade["return"] for trade in losses]) if losses else None,
        "maxConsecutiveLosses": max_consecutive,
        "consecutiveLosses": consecutive,
        "volatility": raw_deviation * math.sqrt(annualization),
        "exposure": exposure,
        "valueAtRisk": tail_risk["valueAtRisk"],
        "conditionalValueAtRisk": tail_risk["conditionalValueAtRisk"],
        "var": tail_risk["valueAtRisk"],
        "cvar": tail_risk["conditionalValueAtRisk"],
        "confidenceLevel": confidence_level,
        **ruin,
    }


def sharpe_from_returns(returns, annualization=252, risk_free_rate=0.0):
    """Annualized Sharpe of a periodic return series (excess returns)."""
    if len(returns) < 2:
        return None
    periodic_risk_free = (1 + risk_free_rate) ** (1 / annualization) - 1
    excess = [value - periodic_risk_free for value in returns]
    deviation = sample_deviation(excess)
    if deviation <= 0:
        return None
    return mean(excess) / deviation * math.sqrt(annualization)


def sample_quality(observations, minimum, label, reasons=None):
    """Standard insufficient-sample report used across every analysis."""
    observations = int(observations)
    reasons = list(reasons or [])
    sufficient = observations >= minimum
    if not sufficient:
        reasons.insert(0, f"{label}: {observations} observation(s) available, {minimum} required.")
    return {
        "label": label,
        "observations": observations,
        "minimum": minimum,
        "sufficient": sufficient,
        "reasons": reasons,
    }
