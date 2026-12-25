# backend/research/ — quantitative research & validation engine

Self-contained package (v1.1.0, `__init__.py`) mounted into the server by
`server.py` (`app.include_router(research_router)`). Exposed under
`/api/research/*` via `api.py`: `capabilities`, `schema`, `history`,
`POST experiment`, `experiments`, `experiments/{id}`, `reproduce`.

The full JSON contract lives in `docs/architecture/RESEARCH_ENGINE.md`.

| Module | Role |
|---|---|
| `api.py` | FastAPI router + error mapping (422 invalid request, 400 invalid strategy/window, 404 unknown experiment, 502 no provider data) |
| `contracts.py` | Pydantic request/response models (`ExperimentRequest`, `HistoryRequest`, `ReproduceRequest`, `ANALYSES`) |
| `data.py` | `HistoricalDataService` — real adjusted daily history (Nasdaq → Stooq through the provider engine), provenance, `content_hash`. Never fabricates candles |
| `strategy.py` | `CostModel`, `StrategyParams`, `run_ema_crossover`, `run_buy_and_hold` — signals on closes, fills on the *next* bar |
| `metrics.py` | Performance metrics — deliberate parity port of `frontend/lib/quant/metrics.js` |
| `statistics.py` | Inference helpers (skewness, kurtosis, quantiles, sample quality inputs) |
| `montecarlo.py` | Block bootstrap, trade bootstrap, random-entry null simulations |
| `splits.py` | `chronological_splits`, `walk_forward_folds` |
| `sensitivity.py` | Parameter grids, heatmaps, stability summaries, `SUPPORTED_STATISTICS` |
| `regimes.py` | Causal (ex-ante) market-regime classification |
| `stress.py` | Execution-cost stress scenarios |
| `validation.py` | Assembles the full validation study from the modules above |
| `evidence.py` | Conservative evidence synthesis — never claims an edge without the core checks passing |
| `experiment.py` | `run_experiment` + `ExperimentStore`: reproducible records (seed, engine version, request, data content hash, `resultHash`) |

## Hard rules (enforced by `tests/backend/test_research_engine.py`)

- Real historical data only; a provider failure raises, it never falls back
  to synthetic candles.
- No look-ahead; chronological ordering everywhere; time series are only
  shuffled inside explicitly labelled null simulations.
- Numbers identical to the browser engine: `tests/fixtures/ema_parity.json`
  is asserted from Node (`tests/unit/research-parity.test.js`) **and** Python.
- Insufficient samples are reported (`supported`/`reason`), never hidden.
- This package imports nothing from `frontend/`.

The browser-side results UI for these records is
`frontend/research/validation/` (currently dormant — see its README).
