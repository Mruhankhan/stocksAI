# frontend/research/validation/ — DORMANT feature

These three modules render backend research-experiment records (walk-forward,
Monte Carlo, sensitivity, regimes, evidence) as HTML panels. They are **not
imported by any page**: the "research data" navigation that mounted them was
removed deliberately in commit `7ce58f6` ("Reorganize app structure and remove
research data navigation").

They are kept — not deleted — because they are the only UI for the
`/api/research/experiment` records and are documented in
`docs/architecture/BACKTEST_TERMINAL.md` §Python validation as the extension
point for server-side validation.

| File | Role |
|---|---|
| `api.js` | Client for `/api/research/{capabilities,schema,experiment,experiments,reproduce}` |
| `store.js` | Experiment persistence (`localStorage: stocksai.research.experiments`) + report export |
| `panels.js` | One pure render function per statistic block; consumes `#lib/format.js` and `#components/charts/svg-charts.js` |

## To re-wire it

1. Add a tab/route in a feature controller (e.g. `frontend/backtesting/main.js`
   or the terminal research tab) that imports `store.js` + `panels.js`.
2. POST an `ExperimentRequest` (see `docs/architecture/RESEARCH_ENGINE.md`)
   through `api.js`, then render the record with the panel registry
   (`panels.js` exports a `walkForward`/`monteCarlo`/… map).
3. Add unit coverage under `tests/unit/` and update `docs/FILE_REFERENCE.md`.

Until then, server-side validation is reachable through the API directly
(`npm run smoke:live` exercises a reproducible experiment), and client-side
walk-forward lives in `frontend/lib/quant/optimize.js` + the Optimize tab.
