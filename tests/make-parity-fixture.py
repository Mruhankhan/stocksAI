"""Temporary generator for the shared parity fixture (hand-built edge cases)."""
import json
import sys
from pathlib import Path

DAY = 86400
BASE = 1735689600  # 2025-01-01T00:00:00Z


def candle(index, open_, close, high=None, low=None, volume=1000):
    return {
        "time": BASE + index * DAY,
        "open": open_,
        "high": high if high is not None else max(open_, close) + 1,
        "low": low if low is not None else min(open_, close) - 1,
        "close": close,
        "volume": volume,
    }


candles = []
# 1. flat regime (warm-up for the slow EMA)
for index in range(20):
    candles.append(candle(index, 100, 100, 100.5, 99.5, 1200))
# 2. sharp rally -> bullish crossover (entry on the next open)
candles.append(candle(20, 100, 112, 113, 99))
candles.append(candle(21, 112, 118, 119, 111))
candles.append(candle(22, 118, 120, 121, 117))
# 3. drift up so the EMA spread stays positive
for index in range(23, 30):
    candles.append(candle(index, 120 + (index - 22), 121 + (index - 22), 122 + (index - 22), 119 + (index - 22), 1500))
# 4. intrabar touch of the stop level (the open stays above it)
candles.append(candle(30, 125, 104, 126, 102, 1800))
# 5. rebound -> second crossover
candles.append(candle(31, 104, 106, 107, 103))
candles.append(candle(32, 106, 110, 111, 105))
candles.append(candle(33, 110, 112, 113, 109))
# 6. gap above the take-profit level (fills at the open, not at the target)
candles.append(candle(34, 130, 132, 134, 129, 2600))
# 7. gentle decline -> bearish crossover exit (never reaches the stop)
candles.append(candle(35, 126, 125, 127, 124, 1400))
candles.append(candle(36, 125, 124, 126, 123, 1400))
candles.append(candle(37, 124, 123, 125, 122, 1400))
candles.append(candle(38, 123, 122, 124, 121, 1400))
candles.append(candle(39, 122, 121, 123, 120, 1400))
candles.append(candle(40, 121, 120, 122, 119, 1400))# 8. rally into the take-profit level (intrabar target fill)
candles.append(candle(41, 126, 129, 130, 125, 2600))
candles.append(candle(42, 129, 133, 134, 128, 2700))
candles.append(candle(43, 133, 138, 139, 132, 2800))
candles.append(candle(44, 138, 152, 153, 137, 2900))
# 9. decline (bearish cross, no position) and a final rally left open at the end
candles.append(candle(45, 144, 142, 145, 141, 1600))
candles.append(candle(46, 142, 140, 143, 139, 1600))
candles.append(candle(47, 140, 138, 141, 137, 1600))
candles.append(candle(48, 138, 137, 139, 136, 1600))
candles.append(candle(49, 137, 139, 140, 136, 3000))
candles.append(candle(50, 139, 143, 144, 138, 3100))
candles.append(candle(51, 143, 147, 148, 142, 3200))

params = {
    "fast": 3,
    "slow": 5,
    "stopLoss": 0.08,
    "takeProfit": 0.16,
    "positionSize": 0.95,
    "initialCapital": 10000,
    "feeBps": 5,
    "slippageBps": 2,
    "annualization": 252,
}

fixture = {
    "description": (
        "Hand-built EMA crossover edge cases: intrabar stop, stop-loss gap, take-profit gap, "
        "crossover exit, entry-candle protection and a position still open at the end of the data."
    ),
    "params": params,
    "candles": candles,
}
path = Path(__file__).parent / "fixtures" / "ema_parity.json"
path.parent.mkdir(parents=True, exist_ok=True)

# The golden values are produced by the python research engine and asserted by
# the node test as well (tests/research-parity.test.js), so the browser engine
# and the research engine can never drift apart silently.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from research.strategy import CostModel, StrategyParams, run_ema_crossover  # noqa: E402

result = run_ema_crossover(
    candles,
    StrategyParams(
        fast=params["fast"],
        slow=params["slow"],
        stop_loss=params["stopLoss"],
        take_profit=params["takeProfit"],
        position_size=params["positionSize"],
        initial_capital=params["initialCapital"],
        annualization=params["annualization"],
    ),
    CostModel(fee_bps=params["feeBps"], slippage_bps=params["slippageBps"]),
)
fixture["expected"] = {
    "trades": [
        {
            "entryIndex": trade["entryIndex"],
            "exitIndex": trade["exitIndex"],
            "entryPrice": trade["entryPrice"],
            "exitPrice": trade["exitPrice"],
            "netPnl": trade["netPnl"],
            "return": trade["return"],
            "exitReason": trade["exitReason"],
        }
        for trade in result.trades
    ],
    "equity": [point["value"] for point in result.equity],
    "metrics": {
        "finalCapital": result.metrics["finalCapital"],
        "totalReturn": result.metrics["totalReturn"],
        "sharpe": result.metrics["sharpe"],
        "sortino": result.metrics["sortino"],
        "maxDrawdown": result.metrics["maxDrawdown"],
        "totalTrades": result.metrics["totalTrades"],
        "winRate": result.metrics["winRate"],
        "profitFactor": result.metrics["profitFactor"],
        "volatility": result.metrics["volatility"],
        "exposure": result.metrics["exposure"],
    },
}
path.write_text(json.dumps(fixture, indent=2) + "\n", encoding="utf-8")
print("wrote", path, len(candles), "candles")
print("exit paths:", sorted({trade["exitReason"] for trade in result.trades}))
