# frontend/lib/ — shared logic

Pure modules with no DOM ownership, shared across features and directly
testable under Node (`tests/unit/`).

| Module | Responsibility |
|---|---|
| `quant/` | The browser quantitative engine: `strategy.js` (schema + rule compiler), `backtest.js` (rules engine, next-open fills, costs), `indicators.js` (causal indicators), `analytics.js` + `metrics.js` (performance/risk statistics), `hash.js` (reproducibility fingerprints), `optimize.js` + `optimize.worker.js` (search, train/test, walk-forward), `replay.js` / `simbook.js` / `paper.js` (simulated trading), `time.js` (America/New_York calendar), `ema-crossover.js` (reference engine kept for homepage + JS↔Python parity) |
| `analysis/` | OHLCV-derived analytics: `orderflow.js` (labelled *estimates* — no tick data), `levels.js` (swings, support/resistance, pivots, MTF snapshot) |
| `portfolio.js` | Portfolio research analytics (aligned returns, correlation, benchmark comparison) — reuses `quant/metrics.js` |
| `chart-math.js` | Chart-level math: interval seconds, candle aggregation, EMA/VWAP, seeded RNG, `technicalSnapshot` (sent to the AI gateway) |
| `format.js` | Total formatters: a missing number renders `—`, never `0`; `escapeHtml` for all market-data-derived strings |

## Rules

- No DOM, no `fetch`, no localStorage here (persistence lives in features:
  `backtesting/store.js`, `terminal/storage.js`, `lib/quant/paper.js`).
- The numbers in `quant/` are the contract: `ema-crossover.js` must stay
  identical to `backend/research/strategy.py` (golden fixture
  `tests/fixtures/ema_parity.json`, asserted from both languages).
- Indicators are causal: element *i* may only use inputs 0..*i*.
