# tests/ — automated testing

| Path | Suite | How it runs |
|---|---|---|
| `unit/*.test.js` | JavaScript unit tests: quant engine (execution model, accounting, metrics, optimization, replay/paper/simbook), chart math, analysis, portfolio, maritime geo, terminal instruments, UI helpers, JS↔Python research parity | `npm test` (Node test runner, globs `tests/unit/*.test.js`) |
| `backend/test_*.py` | Python unit tests: providers & failover, symbol normalization, freshness, market engine, recovery/error paths, research engine, AI gateway, instruments, instrument intelligence. Hermetic — no network | `npm run test:py` (unittest discovers `tests/backend`) |
| `e2e/*.mjs` | Browser tests against a running app: `app.e2e.mjs` (homepage + workspaces), `backtest.e2e.mjs` (20 scenarios + accounting), `aureon.e2e.mjs` (`npm run test:aureon`), `recovery.e2e.mjs` (provider outage → recovery; starts its own servers), `recovery-qa.mjs`, `market-quotes.mjs`, `terminal-panels.mjs`, `instrument-intelligence.mjs` | `node tests/e2e/<file>.mjs` (Playwright; `E2E_BASE` sets the app URL, default `http://127.0.0.1:4173`; `PLAYWRIGHT_CHROMIUM`/`CHROME_PATH` for the browser binary) |
| `fixtures/` | Golden data: `ema_parity.json` (asserted by both `unit/research-parity.test.js` and `backend/test_research_engine.py`), `aapl_daily_2018_2020.json`, and the generators `make_parity_fixture.py` / `make_history_fixture.py` (import `backend.*`) | Regenerate with `python tests/fixtures/make_*.py` |

## Rules

- `npm test` runs **only** `tests/unit/`; `npm run test:py` runs **only**
  `tests/backend/`. The old root-level `tests/*.test.js` and `tests/test_*.py`
  copies were removed in the December 2026 overhaul — never add tests to the
  `tests/` top level again.
- Unit tests import frontend modules by relative path (`../../frontend/...`)
  or alias (`#lib/...`); Python tests import `backend.*` only.
- Screenshots and test output go to git-ignored directories (`captures/`,
  `qa-output/`, `test-results/`).
- Manual/auxiliary QA tools live in `scripts/qa/`, not here.
