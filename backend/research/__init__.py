"""StocksAI quantitative research & validation engine (backend).

This package owns the statistical research layer that sits behind the
StocksAI backtesting feature. It is deliberately backend-only:

* It never renders UI and never imports anything from ``src/`` (the browser
  bundle). Frontend code consumes it through the HTTP contract documented in
  ``docs/architecture/RESEARCH_ENGINE.md``.
* It only ever runs on real historical candles fetched from the provider
  stack (``backend/providers/``). No module in this package generates prices.
* Every experiment is reproducible: the record contains the strategy
  parameters, the cost model, the data provenance (provider + content hash),
  the testing period, the engine version and the random seed.

Module map
----------
``metrics``     performance metrics (parity with ``frontend/lib/quant/metrics.js``)
``strategy``    EMA-crossover execution engine + cost/liquidity model
``data``        historical data service (real candles + provenance)
``splits``      chronological splits and walk-forward fold construction
``sensitivity`` parameter grids, heatmaps, stability, deterministic selection
``statistics``  bootstrap CIs, permutation tests, PSR, DSR, PBO (CSCV)
``montecarlo``  trade/block bootstraps and random-entry null strategies
``stress``      execution-cost stress scenarios and break-even cost
``regimes``     causal (ex-ante) market-regime classification
``validation``  split, walk-forward, cross-asset and cross-period validation
``evidence``    conservative synthesis of the checks (never claims proof)
``experiment``  reproducible experiment records, hashing and storage
``contracts``   request/response schemas (pydantic)
``api``         FastAPI router
"""

ENGINE_NAME = "stocksai-research-engine"
#: 1.1.0 - corrected kurtosis/skewness (PSR/DSR inputs), walk-forward indicator
#: warm-up, fold cap applied before aggregation, break-even cost semantics,
#: deterministic dividend adjustment, evidence synthesis block.
ENGINE_VERSION = "1.1.0"

#: Execution semantics are shared with the browser engine; the string is
#: embedded in every experiment record so a result can never be silently
#: reinterpreted after an engine change.
EXECUTION_MODEL = (
    "close-signal/next-open; protective exits may fill on the entry candle; "
    "no same-candle re-entry after an exit; conservative stop-before-target ordering; "
    "final close liquidation; optional half-spread, liquidity participation cap "
    "and multi-bar partial fills"
)

__all__ = ["ENGINE_NAME", "ENGINE_VERSION", "EXECUTION_MODEL"]
