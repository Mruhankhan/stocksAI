"""Causal (ex-ante) market-regime classification.

Every label is computed from information that was already available at the
end of the bar it is attached to:

* **Trend** compares the close with a simple moving average that only uses
  bars up to and including the current one.
* **Volatility tier** compares the trailing realised volatility with the
  *expanding* median of the realised volatilities observed so far. The
  thresholds therefore move only with past data.

No future bar influences a past label, so regime-conditional performance is
not contaminated by look-ahead. The classifier never shuffles the series.
"""

from __future__ import annotations

import math

#: Minimum bars required before a volatility tier can be assigned.
MINIMUM_HISTORY = 30
#: Trailing window (in bars) used for the realised volatility estimate.
DEFAULT_LOOKBACK = 20


def _realized_volatility(closes, index, lookback):
    """Trailing sample volatility of log returns ending at ``index``."""
    start = max(1, index - lookback + 1)
    returns = []
    for position in range(start, index + 1):
        previous = closes[position - 1]
        if previous > 0 and closes[position] > 0:
            returns.append(math.log(closes[position] / previous))
    if len(returns) < 2:
        return None
    average = sum(returns) / len(returns)
    variance = sum((value - average) ** 2 for value in returns) / (len(returns) - 1)
    return math.sqrt(variance)


def classify_regimes(candles, lookback=DEFAULT_LOOKBACK, minimum_history=MINIMUM_HISTORY):
    """Label every bar with a causal trend and volatility regime.

    Returns a list of labels (one per bar) plus a summary of the label
    distribution.
    """
    closes = [candle["close"] for candle in candles]
    labels = []
    vol_history = []
    for index in range(len(candles)):
        window = closes[max(0, index - lookback + 1) : index + 1]
        moving_average = sum(window) / len(window)
        trend = "up" if closes[index] > moving_average else "down"
        volatility = _realized_volatility(closes, index, lookback)
        if volatility is None or index + 1 < minimum_history or len(vol_history) < 5:
            tier = "unknown"
        else:
            median_volatility = sorted(vol_history)[len(vol_history) // 2]
            if median_volatility <= 0:
                tier = "unknown"
            elif volatility < median_volatility / math.sqrt(2):
                tier = "low"
            elif volatility > median_volatility * math.sqrt(2):
                tier = "high"
            else:
                tier = "medium"
        labels.append(
            {
                "index": index,
                "time": candles[index]["time"],
                "trend": trend,
                "volatility": tier,
                "label": f"{trend}-{tier}" if tier != "unknown" else f"{trend}-unknown",
                "realizedVolatility": volatility,
            }
        )
        if volatility is not None:
            vol_history.append(volatility)
    counts = {}
    for label in labels:
        counts[label["label"]] = counts.get(label["label"], 0) + 1
    return {
        "labels": labels,
        "counts": counts,
        "config": {
            "lookback": lookback,
            "minimumHistory": minimum_history,
            "method": (
                "trend = close vs trailing simple moving average; volatility tier = trailing realised "
                "volatility vs the expanding median of past realised volatilities (causal)"
            ),
        },
    }


def performance_by_regime(result, regimes, minimum_trades=5):
    """Split a backtest result into regime buckets.

    A trade is attributed to the regime of its *entry* bar; the equity curve
    is split by the regime of each bar. Buckets with too few trades are
    reported but flagged as statistically weak.
    """
    labels = regimes["labels"]
    equity = result.equity
    buckets = {}
    for point, label in zip(equity, labels):
        bucket = buckets.setdefault(
            label["label"],
            {"label": label["label"], "bars": 0, "startValue": point["value"], "lastValue": point["value"], "trades": 0},
        )
        bucket["bars"] += 1
        bucket["lastValue"] = point["value"]
    for trade in result.trades:
        entry_index = trade.get("entryIndex")
        if entry_index is None or entry_index >= len(labels):
            continue
        label = labels[entry_index]["label"]
        bucket = buckets.setdefault(
            label,
            {"label": label, "bars": 0, "startValue": None, "lastValue": None, "trades": 0},
        )
        bucket["trades"] += 1
    output = []
    for label, bucket in sorted(buckets.items()):
        start_value = bucket["startValue"]
        last_value = bucket["lastValue"]
        bucket_return = None
        if start_value and last_value and start_value > 0:
            bucket_return = last_value / start_value - 1
        output.append(
            {
                "label": label,
                "bars": bucket["bars"],
                "trades": bucket["trades"],
                "segmentReturn": bucket_return,
                "sufficient": bucket["trades"] >= minimum_trades,
                "note": None
                if bucket["trades"] >= minimum_trades
                else f"Only {bucket['trades']} trade(s) in this regime (minimum {minimum_trades}).",
            }
        )
    return output
