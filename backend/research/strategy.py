"""Strategy execution engine for research experiments.

Execution semantics are a faithful port of ``frontend/lib/quant/ema-crossover.js`` so a
research experiment and the browser backtest produce the same trades for the
same candles. The parity is enforced by one shared golden fixture
(``tests/fixtures/ema_parity.json``) asserted from both node and python.

Core assumptions (identical to the browser engine)
---------------------------------------------------
* Signals are computed from candle closes only and execute at the NEXT
  candle's open, so no signal ever uses data after its fill.
* Entry and crossover exits fill at the next open with slippage against the
  trade; protective stops and targets fill intrabar at their level plus
  slippage against the trade.
* A gap through a protective level fills at the candle open (worse price),
  never retroactively at the level.
* If one candle touches both the stop and the target, the stop fills first
  (conservative, ordering unknowable from OHLC alone).
* Protective exits can fill on the entry candle; a candle that produced an
  exit cannot also produce an entry at its open.
* Fractional shares: the reserved budget (cash x position size) covers
  notional *and* fees, so cash is never negative.

Research extensions (opt-in, disabled by default)
-------------------------------------------------
* ``spread_bps`` charges half of the quoted spread on each side.
* ``participation_rate`` caps the quantity that may be traded in one bar to a
  fraction of that bar's volume.
* ``partial_fill_bars`` lets an order that hits the participation cap keep
  filling on the following bars (market order at the next open). The
  remainder of an order that still cannot be filled is reported as
  ``unfilled`` instead of being silently dropped.

The extensions are inactive for the default cost model, which is why the
default path is bit-for-bit comparable with the browser engine.
"""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass, field

from .metrics import calculate_metrics, daily_periodic_equity

#: Minimum observations required before a metric is considered meaningful.
MINIMUM_BARS = 3


@dataclass(frozen=True)
class StrategyParams:
    """Strategy hyper-parameters (mirrors the browser engine's option names)."""

    fast: int = 9
    slow: int = 21
    stop_loss: float | None = 0.08
    take_profit: float | None = 0.16
    position_size: float = 0.95
    initial_capital: float = 10000.0
    annualization: int = 252
    risk_free_rate: float = 0.0
    confidence_level: float = 0.95

    def to_dict(self):
        return asdict(self)


@dataclass(frozen=True)
class CostModel:
    """Execution cost and liquidity assumptions."""

    fee_bps: float = 5.0
    spread_bps: float = 0.0
    slippage_bps: float = 2.0
    participation_rate: float | None = None
    partial_fill_bars: int = 1

    def to_dict(self):
        return asdict(self)


@dataclass
class BacktestResult:
    """Structured result of one strategy run over one candle series."""

    symbol: str | None = None
    trades: list = field(default_factory=list)
    equity: list = field(default_factory=list)
    benchmark_equity: list = field(default_factory=list)
    metrics: dict = field(default_factory=dict)
    warnings: list = field(default_factory=list)
    unfilled: list = field(default_factory=list)
    settings: dict = field(default_factory=dict)
    data_mode: str = "historical"
    start_time: int | None = None
    end_time: int | None = None
    bars: int = 0

    def to_payload(self, include_curves=True):
        payload = {
            "symbol": self.symbol,
            "metrics": self.metrics,
            "trades": self.trades,
            "warnings": self.warnings,
            "unfilled": self.unfilled,
            "settings": self.settings,
            "dataMode": self.data_mode,
            "startTime": self.start_time,
            "endTime": self.end_time,
            "bars": self.bars,
        }
        if include_curves:
            payload["equity"] = self.equity
            payload["benchmarkEquity"] = self.benchmark_equity
        return payload


class ResearchInputError(ValueError):
    """Raised for malformed candles or parameters (maps to HTTP 400)."""


def _finite(value, name):
    if not isinstance(value, (int, float)) or isinstance(value, bool) or not math.isfinite(value):
        raise ResearchInputError(f"{name} must be a finite number.")
    return float(value)


def validate_strategy_params(params: StrategyParams) -> StrategyParams:
    if not isinstance(params.fast, int) or isinstance(params.fast, bool) or params.fast < 1:
        raise ResearchInputError("fast must be a positive integer.")
    if not isinstance(params.slow, int) or isinstance(params.slow, bool) or params.slow < 2:
        raise ResearchInputError("slow must be an integer of at least 2.")
    if params.fast >= params.slow:
        raise ResearchInputError("EMA periods must be positive integers with fast < slow.")
    _finite(params.initial_capital, "initialCapital")
    if params.initial_capital <= 0:
        raise ResearchInputError("initialCapital must be greater than zero.")
    if not 0 < params.position_size <= 1:
        raise ResearchInputError("positionSize must be greater than 0 and at most 1.")
    if params.stop_loss is not None:
        _finite(params.stop_loss, "stopLoss")
        if not 0 < params.stop_loss < 1:
            raise ResearchInputError("stopLoss must be greater than 0 and less than 1.")
    if params.take_profit is not None:
        _finite(params.take_profit, "takeProfit")
        if not 0 < params.take_profit < 1:
            raise ResearchInputError("takeProfit must be greater than 0 and less than 1.")
    _finite(params.annualization, "annualization")
    if params.annualization <= 0:
        raise ResearchInputError("annualization must be greater than zero.")
    _finite(params.risk_free_rate, "riskFreeRate")
    if params.risk_free_rate <= -1:
        raise ResearchInputError("riskFreeRate must be greater than -1.")
    _finite(params.confidence_level, "confidenceLevel")
    if not 0 < params.confidence_level < 1:
        raise ResearchInputError("confidenceLevel must be greater than 0 and less than 1.")
    return params


def validate_cost_model(costs: CostModel) -> CostModel:
    for name in ("fee_bps", "spread_bps", "slippage_bps"):
        value = _finite(getattr(costs, name), name)
        if value < 0 or value > 9999:
            raise ResearchInputError(f"{name} must be between 0 and 9999 basis points.")
    if costs.participation_rate is not None:
        value = _finite(costs.participation_rate, "participationRate")
        if not 0 < value <= 1:
            raise ResearchInputError("participationRate must be greater than 0 and at most 1.")
    if not isinstance(costs.partial_fill_bars, int) or isinstance(costs.partial_fill_bars, bool):
        raise ResearchInputError("partialFillBars must be an integer.")
    if costs.partial_fill_bars < 1 or costs.partial_fill_bars > 20:
        raise ResearchInputError("partialFillBars must be between 1 and 20.")
    return costs


def validate_candles(candles, slow):
    """Reject malformed series before any calculation happens."""
    if not isinstance(candles, list) or len(candles) < slow + 2:
        raise ResearchInputError(f"At least {slow + 2} candles are required for this strategy.")
    previous_time = -math.inf
    for candle in candles:
        for field_name in ("time", "open", "high", "low", "close"):
            value = candle.get(field_name)
            if not isinstance(value, (int, float)) or isinstance(value, bool) or not math.isfinite(value):
                raise ResearchInputError(f"Every candle needs a finite {field_name}.")
        if candle["time"] <= previous_time:
            raise ResearchInputError("Candles must have strictly increasing timestamps.")
        if candle["open"] <= 0 or candle["high"] <= 0 or candle["low"] <= 0 or candle["close"] <= 0:
            raise ResearchInputError("Candle prices must be greater than zero.")
        if (
            candle["high"] < max(candle["open"], candle["close"])
            or candle["low"] > min(candle["open"], candle["close"])
            or candle["high"] < candle["low"]
        ):
            raise ResearchInputError("Candle high/low values must contain the open and close.")
        previous_time = candle["time"]
    return candles


def calculate_ema(candles, length):
    """EMA seeded with the first close (identical to ``frontend/lib/chart-math.js``)."""
    multiplier = 2 / (length + 1)
    ema = None
    values = []
    for candle in candles:
        if ema is None:
            ema = candle["close"]
        else:
            ema = candle["close"] * multiplier + ema * (1 - multiplier)
        values.append(ema)
    return values


def candle_gap_warnings(candles):
    """Report calendar gaps wider than three times the median spacing."""
    if len(candles) < 3:
        return []
    spacings = [candles[index]["time"] - candles[index - 1]["time"] for index in range(1, len(candles))]
    median = sorted(spacings)[len(spacings) // 2]
    if median <= 0:
        return []
    gaps = sum(1 for spacing in spacings if spacing > median * 3)
    if not gaps:
        return []
    return [
        f"{gaps} timestamp gap{'s' if gaps != 1 else ''} exceed three times the median candle "
        "spacing; results skip those periods."
    ]


def run_ema_crossover(candles, params: StrategyParams, costs: CostModel, symbol: str | None = None, warmup_candles=None):
    """Run the long-only EMA crossover strategy over a candle series.

    Returns a :class:`BacktestResult` with trades, equity curve, benchmark
    curve and the full metric bundle from ``research.metrics``.

    ``warmup_candles`` (optional) are bars that end immediately *before*
    ``candles``. They are used only to warm up the EMAs, so a short evaluation
    window (a walk-forward test fold) starts with indicators that reflect
    past prices. No trade, equity point or metric comes from a warm-up bar;
    the run starts flat at the first bar of ``candles``. Warm-up bars are in
    the past relative to every decision, so this adds no look-ahead.
    """
    validate_strategy_params(params)
    validate_cost_model(costs)
    warmup = list(warmup_candles or [])
    if warmup:
        validate_candles(warmup + list(candles), params.slow)
        if len(candles) < 2:
            raise ResearchInputError("The evaluation window needs at least 2 candles.")
    else:
        validate_candles(candles, params.slow)

    full_fast = calculate_ema(warmup + list(candles), params.fast)
    full_slow = calculate_ema(warmup + list(candles), params.slow)
    offset = len(warmup)
    fast_ema = full_fast[offset:]
    slow_ema = full_slow[offset:]

    fee_rate = costs.fee_bps / 10000
    half_spread = costs.spread_bps / 20000
    slippage_rate = costs.slippage_bps / 10000

    trades: list = []
    equity: list = []
    benchmark_equity: list = []
    warnings: list = []
    unfilled: list = []
    cash = float(params.initial_capital)
    position = None
    pending_entry = None
    pending_exit = None
    exposed_candles = 0

    def signal_at(signal_index):
        # Indices are relative to ``candles``; with a warm-up the bar before
        # index 0 is the last warm-up bar, so a crossover on the first
        # evaluation bar is still detected from past data only.
        if signal_index + offset < 1:
            return 0
        previous = full_fast[signal_index + offset - 1] - full_slow[signal_index + offset - 1]
        current = fast_ema[signal_index] - slow_ema[signal_index]
        if previous <= 0 and current > 0:
            return 1
        if previous >= 0 and current < 0:
            return -1
        return 0

    def buy_price(raw_price):
        return raw_price * (1 + slippage_rate + half_spread)

    def sell_price(raw_price):
        return raw_price * (1 - slippage_rate - half_spread)

    def capacity(index):
        """Maximum quantity tradable in one bar under the participation cap."""
        if costs.participation_rate is None:
            return math.inf
        volume = candles[index].get("volume") or 0
        if volume <= 0:
            return 0.0
        return costs.participation_rate * float(volume)

    def start_entry(index):
        nonlocal pending_entry
        pending_entry = {
            "budget": cash * params.position_size,
            "spent": 0.0,
            "signal_index": index - 1,
            "bars_left": costs.partial_fill_bars,
            "start_index": index,
        }

    def cancel_pending_entry(reason):
        nonlocal pending_entry
        if pending_entry is None:
            return
        remaining = pending_entry["budget"] - pending_entry["spent"]
        if remaining > 1e-9:
            unfilled.append(
                {
                    "side": "entry",
                    "reason": reason,
                    "index": pending_entry["start_index"],
                    "time": candles[pending_entry["start_index"]]["time"],
                    "unfilledNotional": remaining,
                }
            )
            warnings.append(
                "An entry order could not be completed within the liquidity/partial-fill budget; "
                f"{remaining:.2f} of reserved capital was not deployed."
            )
        pending_entry = None

    def fill_entry(index, candle):
        """Fill (part of) the pending entry order at this bar's open."""
        nonlocal position, pending_entry, cash
        order = pending_entry
        if order is None:
            return
        price = buy_price(candle["open"])
        budget_left = order["budget"] - order["spent"]
        cap = capacity(index)
        if budget_left > 1e-12 and cap > 0:
            quantity = min(budget_left / (price * (1 + fee_rate)), cap)
            if quantity > 0:
                notional = quantity * price
                fee = notional * fee_rate
                cash -= notional + fee
                order["spent"] += notional + fee
                if position is None:
                    position = {
                        "legs": [],
                        "entry_index": index,
                        "entry_time": candle["time"],
                        "entry_signal_index": order["signal_index"],
                        "entry_quantity": 0.0,
                        "remaining_quantity": 0.0,
                        "entry_notional": 0.0,
                        "entry_fee": 0.0,
                        "exit_legs": [],
                    }
                position["legs"].append(
                    {
                        "index": index,
                        "time": candle["time"],
                        "price": price,
                        "quantity": quantity,
                        "notional": notional,
                        "fee": fee,
                    }
                )
                position["entry_quantity"] += quantity
                position["remaining_quantity"] += quantity
                position["entry_notional"] += notional
                position["entry_fee"] += fee
        if order["spent"] >= order["budget"] - 1e-9:
            pending_entry = None
            return
        order["bars_left"] -= 1
        if order["bars_left"] <= 0:
            remaining = order["budget"] - order["spent"]
            if remaining > 1e-9:
                unfilled.append(
                    {
                        "side": "entry",
                        "reason": "partial-fill-budget-exhausted",
                        "index": order["start_index"],
                        "time": candles[order["start_index"]]["time"],
                        "unfilledNotional": remaining,
                    }
                )
                warnings.append(
                    "An entry order was only partially filled within the configured "
                    "partial-fill window; the remainder was cancelled and reported as unfilled."
                )
            pending_entry = None

    def start_exit(index, reason, signal_index=None):
        nonlocal pending_exit
        if pending_entry is not None:
            cancel_pending_entry(f"exit-{reason}")
        pending_exit = {
            "reason": reason,
            "signal_index": signal_index,
            "bars_left": costs.partial_fill_bars,
            "start_index": index,
        }

    def close_trade(index, reason):
        """Convert the open position into a closed trade record."""
        nonlocal position
        entry_notional = position["entry_notional"]
        entry_fee = position["entry_fee"]
        exit_notional = sum(leg["notional"] for leg in position["exit_legs"])
        exit_fee = sum(leg["fee"] for leg in position["exit_legs"])
        quantity = sum(leg["quantity"] for leg in position["exit_legs"])
        exit_price = exit_notional / quantity if quantity else None
        entry_price = entry_notional / position["entry_quantity"] if position["entry_quantity"] else None
        gross_pnl = exit_notional - entry_notional
        net_pnl = gross_pnl - exit_fee - entry_fee
        cost_basis = entry_notional + entry_fee
        trade = {
            "entryIndex": position["entry_index"],
            "entryTime": position["entry_time"],
            "entryPrice": entry_price,
            "entrySignalIndex": position["entry_signal_index"],
            "exitIndex": index,
            "exitTime": candles[index]["time"],
            "exitPrice": exit_price,
            "exitSignalIndex": index - 1 if reason == "crossover" else None,
            "exitReason": reason,
            "quantity": quantity,
            "entryNotional": entry_notional,
            "entryFee": entry_fee,
            "exitNotional": exit_notional,
            "exitFee": exit_fee,
            "fees": entry_fee + exit_fee,
            "grossPnl": gross_pnl,
            "netPnl": net_pnl,
            "return": net_pnl / cost_basis if cost_basis else None,
            "barsHeld": index - position["entry_index"],
            "entryFills": position["legs"],
            "exitFills": position["exit_legs"],
            "partialFill": len(position["legs"]) > 1 or len(position["exit_legs"]) > 1,
        }
        trades.append(trade)
        position = None
        return trade

    def fill_exit(index, candle, raw_price):
        """Fill (part of) the pending exit order."""
        nonlocal pending_exit, cash
        order = pending_exit
        if order is None or position is None:
            return
        price = sell_price(raw_price)
        cap = capacity(index)
        remaining = position["remaining_quantity"]
        quantity = min(remaining, cap)
        if quantity > 0:
            proceeds = quantity * price
            fee = proceeds * fee_rate
            cash += proceeds - fee
            position["remaining_quantity"] -= quantity
            position["exit_legs"].append(
                {
                    "index": index,
                    "time": candle["time"],
                    "price": price,
                    "quantity": quantity,
                    "notional": proceeds,
                    "fee": fee,
                }
            )
        if position["remaining_quantity"] <= 1e-12:
            close_trade(index, order["reason"])
            pending_exit = None
            return
        order["bars_left"] -= 1
        if order["bars_left"] <= 0:
            unfilled.append(
                {
                    "side": "exit",
                    "reason": order["reason"],
                    "index": index,
                    "time": candle["time"],
                    "unfilledQuantity": position["remaining_quantity"],
                }
            )
            warnings.append(
                "An exit order could not be completed within the liquidity/partial-fill budget; "
                "the remaining position stayed open and is marked to market."
            )
            pending_exit = None

    for index, candle in enumerate(candles):
        had_position = position is not None
        exited_this_candle = False

        # (A) continue an in-flight exit order: the remainder fills at this open.
        if pending_exit is not None:
            fill_exit(index, candle, candle["open"])
            if position is None:
                exited_this_candle = True

        # (B) continue an in-flight entry order: the remainder fills at this open.
        if pending_entry is not None:
            fill_entry(index, candle)

        # (C) exit decisions for a position that is open at the start of the bar.
        if position is not None and pending_exit is None:
            stop_price = (
                position["entry_notional"] / position["entry_quantity"] * (1 - params.stop_loss)
                if params.stop_loss is not None and position["entry_quantity"]
                else None
            )
            target_price = (
                position["entry_notional"] / position["entry_quantity"] * (1 + params.take_profit)
                if params.take_profit is not None and position["entry_quantity"]
                else None
            )
            signal = signal_at(index - 1)
            if stop_price is not None and candle["open"] <= stop_price:
                start_exit(index, "stop-loss-gap")
                fill_exit(index, candle, candle["open"])
            elif target_price is not None and candle["open"] >= target_price:
                start_exit(index, "take-profit-gap")
                fill_exit(index, candle, candle["open"])
            elif signal == -1:
                start_exit(index, "crossover", signal_index=index - 1)
                fill_exit(index, candle, candle["open"])
            if position is None:
                exited_this_candle = True

        # (D) entry decision: only from a flat book, and never after an exit.
        if (
            position is None
            and not exited_this_candle
            and pending_entry is None
            and index > 0
            and signal_at(index - 1) == 1
        ):
            start_entry(index)
            fill_entry(index, candle)

        # (E) intrabar protective exits (also valid on the entry candle).
        if position is not None and pending_exit is None:
            entry_price = (
                position["entry_notional"] / position["entry_quantity"] if position["entry_quantity"] else None
            )
            stop_price = entry_price * (1 - params.stop_loss) if params.stop_loss is not None and entry_price else None
            target_price = entry_price * (1 + params.take_profit) if params.take_profit is not None and entry_price else None
            if stop_price is not None and candle["low"] <= stop_price:
                start_exit(index, "stop-loss")
                fill_exit(index, candle, stop_price)
            elif target_price is not None and candle["high"] >= target_price:
                start_exit(index, "take-profit")
                fill_exit(index, candle, target_price)

        if had_position or position is not None:
            exposed_candles += 1
        position_value = position["remaining_quantity"] * candle["close"] if position is not None else 0.0
        equity.append(
            {
                "index": index,
                "time": candle["time"],
                "value": cash + position_value,
                "cash": cash,
                "positionValue": position_value,
            }
        )
        benchmark_equity.append(
            {
                "index": index,
                "time": candle["time"],
                "value": params.initial_capital * candle["close"] / candles[0]["close"],
            }
        )

    if position is not None:
        # Account for the still-open position at the last close, exactly like the
        # browser engine's "end-of-data" liquidation (not a strategy exit).
        last_index = len(candles) - 1
        last_price = sell_price(candles[-1]["close"])
        quantity = position["remaining_quantity"]
        proceeds = quantity * last_price
        fee = proceeds * fee_rate
        cash += proceeds - fee
        position["remaining_quantity"] = 0.0
        position["exit_legs"].append(
            {
                "index": last_index,
                "time": candles[-1]["time"],
                "price": last_price,
                "quantity": quantity,
                "notional": proceeds,
                "fee": fee,
            }
        )
        close_trade(last_index, "end-of-data")
        warnings.append(
            "The final open position was liquidated at the last close for accounting; "
            "this is not a strategy-generated exit."
        )
    if pending_entry is not None:
        cancel_pending_entry("end-of-data")
    if pending_exit is not None:
        pending_exit = None
    if equity:
        final_point = equity[-1]
        final_point["value"] = cash
        final_point["cash"] = cash
        final_point["positionValue"] = 0.0

    daily_equity = daily_periodic_equity(equity)
    metrics = calculate_metrics(
        equity,
        daily_equity,
        trades,
        params.initial_capital,
        candles[0]["time"],
        candles[-1]["time"],
        exposed_candles / len(candles),
        annualization=params.annualization,
        risk_free_rate=params.risk_free_rate,
        confidence_level=params.confidence_level,
        risk_per_trade=(params.stop_loss or 1.0) * params.position_size,
    )

    return BacktestResult(
        symbol=symbol,
        trades=trades,
        equity=equity,
        benchmark_equity=benchmark_equity,
        metrics=metrics,
        warnings=[*candle_gap_warnings(candles), *warnings],
        unfilled=unfilled,
        settings={
            "strategy": params.to_dict(),
            "costs": costs.to_dict(),
            "executionModel": (
                "close-signal/next-open; protective exits may fill on the entry candle; "
                "no same-candle re-entry after an exit; conservative stop-before-target ordering; "
                "final close liquidation"
            ),
        },
        data_mode="historical",
        start_time=candles[0]["time"],
        end_time=candles[-1]["time"],
        bars=len(candles),
    )


def run_buy_and_hold(candles, params: StrategyParams, costs: CostModel, symbol: str | None = None):
    """Benchmark: fully invested buy-and-hold with the same round-trip costs."""
    validate_strategy_params(params)
    validate_cost_model(costs)
    validate_candles(candles, 2)

    fee_rate = costs.fee_bps / 10000
    half_spread = costs.spread_bps / 20000
    slippage_rate = costs.slippage_bps / 10000

    entry_price = candles[0]["open"] * (1 + slippage_rate + half_spread)
    quantity = params.initial_capital * params.position_size / (entry_price * (1 + fee_rate))
    entry_notional = quantity * entry_price
    entry_fee = entry_notional * fee_rate
    cash = params.initial_capital - entry_notional - entry_fee

    equity = []
    benchmark_equity = []
    for index, candle in enumerate(candles):
        value = cash + quantity * candle["close"]
        equity.append({"index": index, "time": candle["time"], "value": value})
        benchmark_equity.append({"index": index, "time": candle["time"], "value": value})

    exit_price = candles[-1]["close"] * (1 - slippage_rate - half_spread)
    proceeds = quantity * exit_price
    exit_fee = proceeds * fee_rate
    final_capital = cash + proceeds - exit_fee
    net_pnl = final_capital - params.initial_capital
    trade = {
        "entryIndex": 0,
        "entryTime": candles[0]["time"],
        "entryPrice": entry_price,
        "entrySignalIndex": None,
        "exitIndex": len(candles) - 1,
        "exitTime": candles[-1]["time"],
        "exitPrice": exit_price,
        "exitSignalIndex": None,
        "exitReason": "end-of-data",
        "quantity": quantity,
        "entryNotional": entry_notional,
        "entryFee": entry_fee,
        "exitNotional": proceeds,
        "exitFee": exit_fee,
        "fees": entry_fee + exit_fee,
        "grossPnl": proceeds - entry_notional,
        "netPnl": net_pnl,
        "return": net_pnl / (entry_notional + entry_fee),
        "barsHeld": len(candles) - 1,
        "entryFills": [],
        "exitFills": [],
        "partialFill": False,
    }
    equity[-1]["value"] = final_capital
    daily_equity = daily_periodic_equity(equity)
    metrics = calculate_metrics(
        equity,
        daily_equity,
        [trade],
        params.initial_capital,
        candles[0]["time"],
        candles[-1]["time"],
        1.0,
        annualization=params.annualization,
        risk_free_rate=params.risk_free_rate,
        confidence_level=params.confidence_level,
        risk_per_trade=0.0,
    )
    return BacktestResult(
        symbol=symbol,
        trades=[trade],
        equity=equity,
        benchmark_equity=benchmark_equity,
        metrics=metrics,
        warnings=[],
        unfilled=[],
        settings={"strategy": params.to_dict(), "costs": costs.to_dict()},
        data_mode="historical",
        start_time=candles[0]["time"],
        end_time=candles[-1]["time"],
        bars=len(candles),
    )
