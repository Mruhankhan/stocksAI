# StocksAI — Quantitative Research & Validation Engine

Status: **implemented** (backend only, FastAPI + Python standard library).

This document is the contract between the research engine and everything that
consumes it (currently: nothing in the UI — the front-end team can integrate
through the JSON contract below without touching this package).

---

## 1. Scope and rules

The engine lives in `backend/research/` and is mounted into the existing FastAPI
backend (`backend/server.py` includes `backend/research/api.py`'s router).

Hard rules that the implementation and the tests enforce:

| Rule | Where it is enforced |
|---|---|
| Real historical data only; never fabricate prices | `backend/research/data.py` (a provider failure raises, it never falls back to synthetic candles) |
| No look-ahead | `backend/research/strategy.py` (signals use closes, fills happen on the *next* bar), `backend/research/regimes.py` (causal labels), `backend/research/splits.py` (contiguous forward windows) |
| No shuffling of time series | Only `backend/research/montecarlo.py` randomises, and only inside explicitly labelled null simulations |
| Chronological ordering | `chronological_splits`, `walk_forward_folds` |
| Same numbers as the browser engine | Golden fixture `tests/fixtures/ema_parity.json`, asserted from node (`tests/unit/research-parity.test.js`) **and** python (`tests/backend/test_research_engine.py`) |
| Every experiment is reproducible | `backend/research/experiment.py` (seed, engine version, request, data content hash, `resultHash`) |
| Insufficient samples are reported, not hidden | `backend/research/metrics.sample_quality`, `supported`/`reason` fields in every statistical block |
| No frontend/UI changes | this package imports nothing from `frontend/`; `backend/server.py` changed by 4 lines |

---

## 2. HTTP API

Base path: `/api/research`. All responses are JSON.

### 2.1 `GET /api/research/capabilities`

Engine version, supported analyses, data sources, assumptions, limitations and
the hard limits (max symbols, max grid cells, max Monte Carlo iterations).

### 2.2 `GET /api/research/schema`

Machine-readable description of the experiment request and the experiment
record.

### 2.3 `GET /api/research/history`

Real daily candles plus provenance.

| Query | Type | Default | Notes |
|---|---|---|---|
| `symbol` | string | `AAPL` | US ticker, `[A-Z0-9.-]{1,15}` |
| `start` / `end` | ISO date or timestamp | – | Window filter |
| `asOf` | ISO date or timestamp | – | Point-in-time cut: bars after this moment are never returned |
| `maxBars` | int | `5000` | Keeps the **last** N bars of the window |
| `includeCandles` | bool | `true` | `false` returns only the provenance |

Response: `{ symbol, interval, bars, firstTime, lastTime, candles[], provenance, warnings[] }`.

`provenance` contains `provider`, `url`, `fetchedAt`, `firstDate`, `lastDate`,
`bars`, `adjustment`, `corporateActions` (`dividends`, `splits`), `contentHash`
(SHA-256 of the canonical candle series), `gaps` (missing sessions) and the
applied `window`.

### 2.4 `POST /api/research/experiment`

Runs the requested analyses and returns the reproducible experiment record.

Request (camelCase, camelCase names match the existing front-end payloads):

```jsonc
{
  "symbols": ["AAPL"],            // 1..8 tickers; the first one is the primary subject
  "interval": "1D",               // only daily bars are supported
  "start": "2010-01-01",          // optional window (ISO)
  "end": "2024-12-31",
  "asOf": null,                   // optional point-in-time cut
  "benchmarkSymbol": "SPY",       // null disables the benchmark block
  "seed": 20260404,               // seeds every random procedure
  "analyses": ["splits", "walk_forward", "sensitivity", "monte_carlo",
               "statistics", "stress", "null", "benchmark", "regimes",
               "cross_period", "cross_asset"],
  "strategy": {
    "fast": 9, "slow": 21,
    "stopLoss": 0.08, "takeProfit": 0.16,   // null disables a level
    "positionSize": 0.95, "initialCapital": 10000,
    "annualization": 252, "riskFreeRate": 0, "confidenceLevel": 0.95
  },
  "costs": {
    "feeBps": 5,                  // commission, per side, on notional
    "spreadBps": 0,               // full quoted spread; half charged on each side
    "slippageBps": 2,             // per side, against the trade
    "participationRate": null,    // max fraction of a bar's volume that may be traded
    "partialFillBars": 1          // bars an order may fill over when the cap binds
  },
  "split":      { "inSample": 0.6, "validation": 0.2, "outOfSample": 0.2 },
  "walkForward":{ "trainBars": 252, "testBars": 63, "step": null, "anchored": false },
  "grid":       { "fastValues": [5,8,9,12], "slowValues": [18,21,26,30],
                  "stopLossValues": null, "takeProfitValues": null, "statistic": "sharpe" },
  "monteCarlo": { "iterations": 2000, "nullIterations": 1000, "blockSize": 5 },
  "stress":     { "scenarios": null, "custom": null },
  "regimes":    { "lookback": 20 }
}
```

Response (experiment record):

```jsonc
{
  "experimentId": "exp_2f1c...",        // hash of request + data hashes + engine version
  "createdAt": "2026-12-04T10:00:00+00:00",
  "engine": { "name": "stocksai-research-engine", "version": "1.1.0",
              "executionModel": "...", "python": "3.12.10" },
  "request": { ...normalised request... },
  "seed": 20260404,
  "data": { "provenance": { "AAPL": { ... }, "SPY": { ... } }, "dataMode": "historical" },
  "results": {
    "splits":        { "segments": [...], "fullSample": {...}, "outOfSampleDegradation": {...} },
    "walkForward":   { "folds": [...], "aggregate": {...}, "config": {...} },
    "sensitivity":   { "heatmap": {...}, "stability": {...}, "best": {...}, "bySegment": {...} },
    "monteCarlo":    { "tradeBootstrap": {...}, "blockBootstrap": {...}, "randomEntryNull": {...} },
    "statistics":    { "sharpeConfidenceInterval": {...}, "permutationTest": {...},
                       "probabilisticSharpeRatio": {...}, "deflatedSharpeRatio": {...},
                       "probabilityOfBacktestOverfitting": {...}, "sampleQuality": [...] },
    "nullStrategy":  { "pValue": ..., "nullMeanTradeReturn": {...} },
    "benchmark":     { "informationRatio": ..., "beta": ..., "alpha": ..., ... },
    "stress":        { "scenarios": [...], "breakEvenCost": {...} },
    "regimes":       { "counts": {...}, "byRegime": [...] },
    "crossPeriod":   { "periods": [...] },
    "crossAsset":    { "assets": [...], "aggregate": {...}, "caveats": [...] },
    "primary":       { "metrics": {...}, "trades": [...], "equity": [...] }
  },
  "evidence": { "label": "no-reliable-edge", "explanation": "...", "coreChecks": [...],
                "checks": [...], "failedChecks": [...], "insufficientSamples": [...],
                "provesEdge": false, "policy": "..." },
  "sampleQuality": [ { "label": ..., "observations": ..., "minimum": ..., "sufficient": ..., "reasons": [...] } ],
  "warnings": ["..."],
  "limitations": ["..."],
  "resultHash": "9c1d...",           // hash of the canonical results payload
  "reproducible": true,
  "reproduction": { "how": "...", "request": { ... } }
}
```

Errors: `422` (invalid request), `400` (invalid strategy/data window),
`502` (no provider could supply the data), `404` (unknown experiment, or every
provider reports the symbol as not found).

### 2.5 `GET /api/research/experiments`, `GET /api/research/experiments/{experimentId}`

Read the stored records (in-memory, LRU of 100; set `STOCKSAI_RESEARCH_STORE`
to a directory to persist them as JSON).

### 2.6 `POST /api/research/reproduce`

Re-runs a stored experiment from its normalised request and compares the
result hash and the data content hashes:

```jsonc
{ "experimentId": "exp_2f1c..." }
→ { "originalResultHash": "...", "reproducedResultHash": "...", "resultMatches": true,
    "dataMatches": true, "originalDataHashes": {...}, "reproducedDataHashes": {...} }
```

A changed data hash means the provider data moved (new bars or a revision),
not that the engine is non-deterministic. This is stated in the response.

---

## 3. What each analysis does

### 3.1 Chronological in-sample / validation / out-of-sample (`splits`)

The series is cut into three contiguous parts (`split.inSample`,
`split.validation`, `split.outOfSample` of the bars). Every segment is run
**independently** — fresh capital, fresh indicator warm-up — so no segment can
inherit state from another. The block reports each segment's metrics, the
continuous full-sample run and the in-sample → out-of-sample degradation
(Sharpe, return and drawdown deltas).

### 3.2 Rolling and anchored walk-forward (`walk_forward`)

For every fold the parameter grid is evaluated on the **training window only**,
the best cell is selected deterministically, and that cell is applied to the
immediately following test window. Rolling folds slide the training window;
anchored folds keep the first bar and grow the window. The test windows are
stitched into one continuous out-of-sample series, whose metrics are reported
together with the share of profitable folds and the dispersion of the test
statistic.

Since engine 1.1.0:

* **Indicator warm-up.** Each test fold receives up to `slow × 3` bars that
  precede the test window (strictly past data) so its EMAs are initialised;
  trading still starts at the first test bar. Before 1.1.0 short test windows
  failed with "At least N candles are required".
* **Fold cap before evaluation.** `MAX_FOLDS` keeps the most recent folds and
  is applied *before* any fold is evaluated; `availableFolds` reports how many
  folds the data allowed.
* `positiveFoldRatio` is computed over folds that traded; `foldsWithTrades`
  and `noTradeFolds` are reported separately.

### 3.3 Parameter sensitivity and heatmaps (`sensitivity`)

Every grid combination is evaluated on the full sample and on each split
segment. The heatmap payload is ready for drawing:

```jsonc
{ "statistic": "sharpe",
  "xAxis": { "key": "slow", "values": [18,21,26,30] },
  "yAxis": { "key": "fast", "values": [5,8,9,12] },
  "values": [[...], [...]],            // values[y][x]
  "cells": [ { "x": 21, "y": 9, "value": 0.83, "trades": 42, "error": null } ],
  "min": ..., "max": ... }
```

`stability` adds the share of profitable cells, the median, the standard
deviation, the IQR and the *plateau fraction* (cells within 10 % of the best
cell) — the honest answer to "is this a peak or a plateau?".

Selection is deterministic: highest statistic → smallest maximum drawdown →
lexicographically smallest parameter tuple.

### 3.4 Monte Carlo (`monte_carlo`)

* **Trade bootstrap** — resamples the realised trade returns with replacement.
  Reports the distribution of the terminal return, the maximum drawdown and the
  trade-level Sharpe, plus the probability of a loss and the probability of a
  50 % drawdown.
* **Block bootstrap** — circular block bootstrap of the periodic equity returns
  (preserves short-horizon autocorrelation that the i.i.d. bootstrap destroys).
* **Random-entry null** — the null strategy (see 3.7).

### 3.5 Confidence intervals and hypothesis tests (`statistics`)

* `sharpeConfidenceInterval` — percentile bootstrap over the periodic returns.
* `meanTradeReturnConfidenceInterval` — percentile bootstrap over trade returns.
* `excessReturnConfidenceInterval` — bootstrap of the mean difference against
  the benchmark.
* `permutationTest` — pooled-label shuffle on the mean return difference
  (p-value with the +1 correction).
* `probabilisticSharpeRatio` / `deflatedSharpeRatio` — see 3.6.
* `probabilityOfBacktestOverfitting` — see 3.6.

Every block reports `supported: false` with a `reason` when the sample is too
small (bootstrap < 20 observations, PSR/DSR < 30 observations, DSR < 2 trials,
PBO < 2 candidates or fewer observations than 2 × blocks).

### 3.6 Deflated Sharpe Ratio and Probability of Backtest Overfitting

Formulas (also embedded in the response so results can be audited):

```
PSR(SR0) = Phi( (SR - SR0) * sqrt(T) / sqrt(1 - g3*SR + (g4-1)/4*SR^2) )

E[max SR] = sqrt(Var[SR_n]) * [ (1 - g) * Phi^-1(1 - 1/N) + g * Phi^-1(1 - 1/(N*e)) ]
DSR       = PSR(E[max SR])
```

`SR` is the **per observation** Sharpe (annualised values are converted
internally), `T` the number of observations, `g3` the sample skewness, `g4`
the non-excess kurtosis, `g` the Euler–Mascheroni constant and `N` the number
of independent trials (the grid cells that were explored). The identity
`PSR(SR) = 0.5` for `SR = SR0` is asserted by the unit tests.

PBO uses the **CSCV** estimator: the observations are split into `blocks`
(even, ≥ 4) blocks, every combination of `blocks/2` blocks forms an in-sample
set, the best in-sample strategy is selected and its out-of-sample rank is
measured. `pbo` is the share of splits in which that winner lands in the
bottom half out of sample; `medianOosRank` and the logits are reported too.

The number of trials used for the DSR is the number of grid cells, and the
trial Sharpe standard deviation is the dispersion of the grid Sharpes. This
makes the DSR answer the right question: *after accounting for the fact that
I looked at N parameter combinations, is the selected Sharpe still special?*

### 3.7 Random-entry null strategy (`null`, `monte_carlo.randomEntryNull`)

The null keeps the strategy's number of trades and its holding-period
distribution but enters at **random bars**, pays the same costs (half spread +
slippage + commission on both sides) and exits at the close of the matched
holding period. The reported `pValue` is the share of null runs whose mean
trade return is at least the strategy's.

Explicit assumption (also returned in the payload): the null randomises entry
timing only; protective exits are not part of the null.

### 3.8 Benchmark comparison (`benchmark`)

Buy-and-hold over the same window with the same position size and the same
costs, compared with the strategy: excess return, annualised excess return,
tracking error, information ratio, beta, alpha (annualised, CAPM), correlation
and both Sharpe ratios.

### 3.9 Execution-cost stress testing (`stress`)

Named scenarios: `base`, `double_fees`, `wide_spread`, `high_slippage`,
`illiquid` (5 % of each bar's volume, three-bar partial fills) and
`institutional_worst_case`. Each scenario reports the metrics and the deltas
against the base case. `breakEvenCost` bisects the additional one-way cost (added to
slippage only) at which the strategy's net profit over the sample is exactly
zero. It reports `configuredOneWayBps` (spread/2 + slippage),
`additionalOneWayBps`, `breakEvenOneWayBps` (configured + additional),
`breakEvenRoundTripBps` and `feeBpsPerSide`. Before 1.1.0 the extra cost was
also applied to the spread, overstating it by 1.5×. When the
strategy is already unprofitable at the configured costs, the block refuses to
report a break-even cost and explains why.

### 3.10 Market regimes (`regimes`)

Causal classification: `trend` compares the close with a trailing simple
moving average, `volatility` compares the trailing realised volatility with the
**expanding median** of the volatilities observed so far. Both use only bars up
to the bar being labelled, so regime-conditional performance is free of
look-ahead (asserted by a unit test that mutates the future and checks that the
past labels do not move). Performance is attributed to the regime of the
trade's **entry** bar.

### 3.11 Cross-asset and cross-period validation

* `crossAsset` — the same parameters on every requested symbol, plus the
  aggregate (share of positive assets, median/mean/worst Sharpe).
* `crossPeriod` — the same parameters on every calendar year of the sample.

---

## 4. Assumptions

1. **Execution**: signals are evaluated on candle closes and fill at the next
   candle's open. Protective exits fill intrabar at their level; a gap fills at
   the open (worse price). If a candle touches both the stop and the target the
   stop fills first (the ordering is unknowable from OHLC). A candle that
   produced an exit cannot also produce an entry. An open position at the end
   of the data is liquidated at the last close for accounting and flagged.
2. **Money**: fractional shares; the reserved budget (`cash × positionSize`)
   covers notional *and* fees, so cash is never negative.
3. **Prices**: provider-adjusted OHLC (dividend and split adjusted). The
   adjustment uses the provider's adjusted-close ratio; this is an
   approximation of a fully adjusted intraday series.
4. **Statistics**: daily periodicity, `annualization = 252` by default, risk-free
   rate 0 % by default. Sharpe and Sortino use excess returns; volatility does
   not.
5. **Segments** are evaluated independently (fresh capital, fresh warm-up).
6. **Walk-forward** selection only ever sees the training window.
7. **Nulls** are labelled as nulls and never mixed with the strategy result.

## 5. Limitations

1. Long-only, single instrument, fractional shares. No shorting, leverage,
   borrow cost or order-book model.
2. Survivorship bias can only be *reported*, not removed: the engine has no
   point-in-time universe membership data. The requested symbol list is
   recorded in the experiment so the selection is auditable.
3. The i.i.d. bootstrap understates uncertainty when returns are autocorrelated;
   the block bootstrap is reported next to it for that reason.
4. The DSR and the PBO are only meaningful when enough independent trials and
   observations exist; otherwise the block is reported as unsupported with a
   reason.
5. The random-entry null does not model protective exits.
6. The regime classifier is a simple causal rule (trailing SMA + expanding
   volatility median), not a validated regime model.
7. Corporate actions are handled through the provider's adjusted prices only.
8. Provider data can change (new bars, revisions); the data content hash in
   the record makes that visible instead of hiding it.

---

## 6. Reproducibility

* `seed` is stored in the record and seeds every random procedure
  (bootstrap, permutation test, Monte Carlo, null strategy).
* `experimentId = "exp_" + sha256(normalised request + data content hashes +
  engine version)[:16]` — the same experiment always has the same id.
* `resultHash = sha256(canonical JSON of results)` — the same inputs and data
  always produce the same hash. Numbers are canonicalised before hashing
  (integral floats → ints, other floats → 12 significant digits, non-finite →
  null) so a replay that round-trips through JSON hashes identically.
* Yahoo history is back-adjusted for dividends deterministically from the
  dividend events, anchored to the last bar of the requested window. Yahoo's
  own `adjclose` is not used: it is anchored to "today" and jitters in the
  last float32 digit between requests, which broke reproducibility.
* `data.provenance[SYMBOL].contentHash` is the SHA-256 of the canonical candle
  series, so "the same data" is verifiable.
* `engine.version` and `engine.executionModel` are part of the record, so a
  result can never be silently reinterpreted after an engine change.

## 7. Tests

```bash
python -m unittest discover -s tests -p "test_*.py"   # includes the research suite
npm test                                               # includes the cross-language parity test
```

* `tests/backend/test_research_engine.py` — 40+ unit and integration tests: parity with
  the browser engine, look-ahead protection, splits and folds, sensitivity and
  heatmaps, bootstrap/permutation/PSR/DSR/PBO, Monte Carlo, stress and
  break-even, causal regimes, real captured history (content hash, windowing,
  provenance), the HTTP contract (with a stubbed data service) and experiment
  reproducibility.
* `tests/unit/research-parity.test.js` — the browser engine against the same golden
  fixture, so the two engines cannot drift apart.
* `tests/fixtures/ema_parity.json` — hand-built edge-case series
  (intrabar stop, stop-loss gap, take-profit gap, crossover exit,
  end-of-data liquidation) with the golden ledger.
* `tests/fixtures/aapl_daily_2018_2020.json` — 755 **real** Yahoo Finance daily
  candles for AAPL with their provenance, so the data path can be tested
  offline.

Regenerate the fixtures with `python tests/fixtures/make_parity_fixture.py` and
`python tests/fixtures/make_history_fixture.py` (the second one needs network access).

---

## 8. Module map

| Module | Responsibility |
|---|---|
| `backend/research/metrics.py` | Metrics (port of `frontend/lib/quant/metrics.js`), skewness, kurtosis, quantiles, sample quality |
| `backend/research/strategy.py` | Execution engine, cost/liquidity model, buy-and-hold benchmark |
| `backend/research/data.py` | Historical data service, adjustment, provenance, content hash |
| `backend/research/splits.py` | Chronological splits, rolling/anchored walk-forward folds |
| `backend/research/sensitivity.py` | Parameter grids, evaluation, heatmaps, stability, deterministic selection |
| `backend/research/statistics.py` | Bootstrap CIs, permutation tests, PSR, DSR, PBO |
| `backend/research/montecarlo.py` | Trade/block bootstrap, random-entry null |
| `backend/research/stress.py` | Cost scenarios, break-even cost |
| `backend/research/regimes.py` | Causal regime classification and regime performance |
| `backend/research/validation.py` | Split, walk-forward, cross-asset, cross-period studies, benchmark comparison, statistics block |
| `backend/research/experiment.py` | Experiment records, hashing, store |
| `backend/research/evidence.py` | Conservative evidence label (never claims a proven edge) |
| `backend/research/contracts.py` | Pydantic request models |
| `backend/research/api.py` | FastAPI router |

No new runtime dependency was added: the engine uses the Python standard
library only (no numpy/scipy).

---

## 9. Evidence block (engine 1.1.0)

Every record carries `evidence`, produced by `backend/research/evidence.py`. Labels:

| Label | Meaning |
|---|---|
| `insufficient-data` | a sample-size requirement failed |
| `incomplete` | a core analysis was not run or could not be evaluated |
| `no-reliable-edge` | at least one core check failed |
| `consistent-with-edge` | every core check passed — **not proof** |

Core checks (all must pass): walk-forward OOS Sharpe > 0 with ≥ 50 % of folds
profitable; deflated Sharpe ≥ 0.95; PBO ≤ 0.5; random-entry null p ≤ 0.05;
worst cost-stress scenario still profitable. Benchmark (permutation p ≤ 0.05
and positive excess return), cross-asset and cross-period checks are reported
as supporting evidence only. `provesEdge` is always `false`.

A deflated Sharpe near 1 only says the Sharpe ratio is above zero after
selection; it says nothing about beating buy-and-hold or random entries. For
example, EMA crossover on SPY/QQQ/GLD 2012–2025 has DSR ≈ 0.99 but PBO ≈ 0.54
and a random-entry p ≈ 0.6, so it is labelled `no-reliable-edge`.

Other 1.1.0 changes: `skewness` is the population-moment G1, `kurtosis` is
bias-corrected G2 + 3 (non-excess, as PSR/DSR require), and the PSR/DSR blocks
also report `excessKurtosis`. Before 1.1.0 kurtosis came out near −3. The
Nasdaq history source (unadjusted, flagged with `adjusted: false` and a
warning) is used when Yahoo is unavailable.
