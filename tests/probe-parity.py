"""Temporary parity probe: dumps the python engine output for the shared fixture."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from research.strategy import CostModel, StrategyParams, run_ema_crossover

fixture = json.loads((Path(__file__).parent / "fixtures" / "ema_parity.json").read_text(encoding="utf-8"))
params = fixture["params"]
result = run_ema_crossover(
    fixture["candles"],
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
payload = {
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
target = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent / "py-parity.json"
target.write_text(json.dumps(payload), encoding="utf-8")
print("wrote", target)
