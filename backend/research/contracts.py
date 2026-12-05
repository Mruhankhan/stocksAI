"""Request/response contracts for the research API.

The JSON contract uses camelCase, matching the conventions of the existing
StocksAI front-end payloads, and is documented in ``docs/architecture/RESEARCH_ENGINE.md``.
Validation happens here so that an invalid experiment is rejected before any
market data is fetched.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .sensitivity import SUPPORTED_STATISTICS

SYMBOL_PATTERN = re.compile(r"^[A-Z0-9.\-]{1,15}$")

#: Every analysis the engine can run. The list is part of the public contract.
ANALYSES = (
    "splits",
    "walk_forward",
    "sensitivity",
    "monte_carlo",
    "statistics",
    "stress",
    "null",
    "benchmark",
    "regimes",
    "cross_period",
    "cross_asset",
)


def parse_iso(value):
    """Parse an ISO date or timestamp into an aware UTC datetime."""
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    text = str(value).strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError as error:
        raise ValueError(f"'{value}' is not a valid ISO-8601 date or timestamp.") from error
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed


class StrategyRequest(BaseModel):
    """Strategy hyper-parameters (same semantics as the browser engine)."""

    model_config = ConfigDict(extra="forbid")

    fast: int = Field(9, ge=1, le=400)
    slow: int = Field(21, ge=2, le=800)
    stopLoss: float | None = Field(0.08, gt=0, lt=1)
    takeProfit: float | None = Field(0.16, gt=0, lt=1)
    positionSize: float = Field(0.95, gt=0, le=1)
    initialCapital: float = Field(10000, gt=0, le=1e12)
    annualization: int = Field(252, ge=1, le=100000)
    riskFreeRate: float = Field(0.0, ge=-0.99, le=10)
    confidenceLevel: float = Field(0.95, gt=0, lt=1)

    @model_validator(mode="after")
    def check_periods(self):
        if self.fast >= self.slow:
            raise ValueError("fast must be strictly smaller than slow.")
        return self


class CostRequest(BaseModel):
    """Execution cost and liquidity assumptions."""

    model_config = ConfigDict(extra="forbid")

    feeBps: float = Field(5, ge=0, le=9999)
    spreadBps: float = Field(0, ge=0, le=9999)
    slippageBps: float = Field(2, ge=0, le=9999)
    participationRate: float | None = Field(None, gt=0, le=1)
    partialFillBars: int = Field(1, ge=1, le=20)


class SplitRequest(BaseModel):
    """Chronological in-sample / validation / out-of-sample fractions."""

    model_config = ConfigDict(extra="forbid")

    inSample: float = Field(0.6, gt=0, lt=1)
    validation: float = Field(0.2, gt=0, lt=1)
    outOfSample: float = Field(0.2, gt=0, lt=1)

    @model_validator(mode="after")
    def check_total(self):
        total = self.inSample + self.validation + self.outOfSample
        if abs(total - 1) > 1e-6:
            raise ValueError("inSample + validation + outOfSample must equal 1.")
        return self


class WalkForwardRequest(BaseModel):
    """Rolling or anchored walk-forward configuration."""

    model_config = ConfigDict(extra="forbid")

    trainBars: int = Field(252, ge=2, le=20000)
    testBars: int = Field(63, ge=1, le=20000)
    step: int | None = Field(None, ge=1, le=20000)
    anchored: bool = False


class GridRequest(BaseModel):
    """Parameter grid for sensitivity analysis and walk-forward selection."""

    model_config = ConfigDict(extra="forbid")

    fastValues: list[int] = Field(default_factory=lambda: [5, 8, 9, 12], max_length=12)
    slowValues: list[int] = Field(default_factory=lambda: [18, 21, 26, 30], max_length=12)
    stopLossValues: list[float | None] | None = Field(None, max_length=8)
    takeProfitValues: list[float | None] | None = Field(None, max_length=8)
    statistic: str = "sharpe"

    @field_validator("statistic")
    @classmethod
    def check_statistic(cls, value):
        if value not in SUPPORTED_STATISTICS:
            raise ValueError(f"statistic must be one of: {', '.join(SUPPORTED_STATISTICS)}.")
        return value

    @field_validator("fastValues", "slowValues")
    @classmethod
    def check_values(cls, value):
        if not value:
            raise ValueError("At least one value is required.")
        if any(item < 1 for item in value):
            raise ValueError("EMA periods must be positive integers.")
        return value


class MonteCarloRequest(BaseModel):
    """Monte Carlo simulation configuration."""

    model_config = ConfigDict(extra="forbid")

    iterations: int = Field(2000, ge=100, le=20000)
    nullIterations: int = Field(1000, ge=100, le=20000)
    blockSize: int = Field(5, ge=1, le=252)


class StressRequest(BaseModel):
    """Execution-cost stress scenarios."""

    model_config = ConfigDict(extra="forbid")

    scenarios: list[str] | None = Field(None, max_length=20)
    custom: list[dict] | None = Field(None, max_length=10)


class RegimeRequest(BaseModel):
    """Market-regime classifier configuration."""

    model_config = ConfigDict(extra="forbid")

    lookback: int = Field(20, ge=5, le=252)


class ExperimentRequest(BaseModel):
    """A complete research experiment request."""

    model_config = ConfigDict(extra="forbid")

    symbols: list[str] = Field(default_factory=lambda: ["AAPL"], min_length=1, max_length=8)
    interval: str = Field("1D")
    start: str | None = None
    end: str | None = None
    asOf: str | None = None
    benchmarkSymbol: str | None = "SPY"
    seed: int = Field(20260404, ge=0, le=2**31 - 1)
    analyses: list[str] = Field(default_factory=lambda: list(ANALYSES))
    strategy: StrategyRequest = Field(default_factory=StrategyRequest)
    costs: CostRequest = Field(default_factory=CostRequest)
    split: SplitRequest = Field(default_factory=SplitRequest)
    walkForward: WalkForwardRequest = Field(default_factory=WalkForwardRequest)
    grid: GridRequest = Field(default_factory=GridRequest)
    monteCarlo: MonteCarloRequest = Field(default_factory=MonteCarloRequest)
    stress: StressRequest = Field(default_factory=StressRequest)
    regimes: RegimeRequest = Field(default_factory=RegimeRequest)

    @field_validator("symbols")
    @classmethod
    def check_symbols(cls, value):
        cleaned = [item.strip().upper() for item in value]
        for symbol in cleaned:
            if not SYMBOL_PATTERN.match(symbol):
                raise ValueError(f"'{symbol}' is not a valid ticker symbol.")
        return cleaned

    @field_validator("benchmarkSymbol")
    @classmethod
    def check_benchmark(cls, value):
        if value in (None, ""):
            return None
        cleaned = value.strip().upper()
        if not SYMBOL_PATTERN.match(cleaned):
            raise ValueError(f"'{value}' is not a valid ticker symbol.")
        return cleaned

    @field_validator("interval")
    @classmethod
    def check_interval(cls, value):
        if value != "1D":
            raise ValueError("The research engine currently supports the '1D' interval only.")
        return value

    @field_validator("analyses")
    @classmethod
    def check_analyses(cls, value):
        if not value:
            raise ValueError("At least one analysis is required.")
        unknown = [item for item in value if item not in ANALYSES]
        if unknown:
            raise ValueError(f"Unknown analyses: {', '.join(unknown)}. Available: {', '.join(ANALYSES)}.")
        return value

    @field_validator("start", "end", "asOf")
    @classmethod
    def check_dates(cls, value):
        parse_iso(value)
        return value

    @model_validator(mode="after")
    def check_window(self):
        start = parse_iso(self.start)
        end = parse_iso(self.end)
        if start and end and start > end:
            raise ValueError("start must be before end.")
        return self

    # ---------------------------------------------------------------- helpers
    @property
    def start_date(self):
        return parse_iso(self.start)

    @property
    def end_date(self):
        return parse_iso(self.end)

    @property
    def as_of(self):
        return parse_iso(self.asOf)

    def normalized(self):
        """Canonical, JSON-safe representation of the request."""
        payload = self.model_dump(mode="json")
        payload["symbols"] = list(self.symbols)
        payload["benchmarkSymbol"] = self.benchmarkSymbol
        payload["start"] = self.start
        payload["end"] = self.end
        payload["asOf"] = self.asOf
        payload["analyses"] = list(self.analyses)
        return payload


class HistoryRequest(BaseModel):
    """Query parameters for the historical data endpoint."""

    model_config = ConfigDict(extra="forbid")

    symbol: str = Field("AAPL")
    start: str | None = None
    end: str | None = None
    asOf: str | None = None
    maxBars: int = Field(5000, ge=1, le=20000)
    includeCandles: bool = True

    @field_validator("symbol")
    @classmethod
    def check_symbol(cls, value):
        cleaned = value.strip().upper()
        if not SYMBOL_PATTERN.match(cleaned):
            raise ValueError(f"'{value}' is not a valid ticker symbol.")
        return cleaned

    @field_validator("start", "end", "asOf")
    @classmethod
    def check_dates(cls, value):
        parse_iso(value)
        return value

    @property
    def start_date(self):
        return parse_iso(self.start)

    @property
    def end_date(self):
        return parse_iso(self.end)

    @property
    def as_of(self):
        return parse_iso(self.asOf)


class ReproduceRequest(BaseModel):
    """Re-run a stored experiment and compare the result hashes."""

    model_config = ConfigDict(extra="forbid")

    experimentId: str = Field(min_length=3, max_length=64)
