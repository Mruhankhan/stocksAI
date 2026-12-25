# Structure overhaul — deletion, rename & migration manifest (2026-12-24)

This report is the permanent record of the December 2026 repository overhaul:
what was removed, renamed, moved or consolidated, and the evidence for each
decision. Baseline commit: `c12da98`. Net effect: **355 files changed,
−48,278 lines** (almost entirely retired duplicates).

Every deletion was verified against the live import graph (all five HTML
entry points traced through static/dynamic imports, aliases, HTML references,
npm scripts, CI and deployment config) before removal.

---

## 1. Retired root trees (deleted)

| Path | Files | Evidence |
|---|---|---|
| `src/` | 156 | Pre-migration snapshot. Every file was byte-identical to or an **older** variant of its `frontend/` counterpart (hash-compared file by file). `frontend/` received all work from Dec 22–24; `src/` last substantive change Dec 4 (`15b474c` touched only `src/styles/terminal.css`, which was already identical to `frontend/styles/terminal.css`). No live HTML, Vite config, test or backend code imported `src/`. Repo policy (`AGENTS.md`, `validate:structure`, CI, `docs/architecture/PROJECT_STRUCTURE.md`) forbids it. Src-only files (`cinematic/`, `home/MarketLab.jsx`, `home/App.jsx`, `ui/icons.js`, `workspaces/`, `scene/`) are earlier homepage/UI iterations superseded by `frontend/home/` — confirmed unreferenced by any live module. |
| `providers/` (root) | 9 | Older snapshot of `backend/providers/` (backend version is a strict superset: +2,948 lines across 27 files, adds `sources.py`, `instruments.py`, `feeds.py`, `edgar.py`, `financials.py`, `funds.py`, `index_data.py`, `calendar_data.py`, `asset_context.py`, `nasdaq.py`). Only referenced by the legacy root tests (below). |
| `research/` (root) | 15 | Older snapshot of `backend/research/` (+543 lines; backend adds `evidence.py`, engine v1.1.0 vs v1.0.0). Same consumer set. |
| `ai_gateway.py` (root) | 1 | **Byte-identical** to `backend/ai_gateway.py` (git hash match). |
| `styles/` (root) | 2 | `home.css`/`terminal.css` were older copies of `frontend/home/home.css` (+282/−194) and `frontend/styles/terminal.css` (+108/−77). |
| `base.css`, `tokens.css` (root) | 2 | Legacy shims whose only content was `@import url("./src/styles/…")` — broken by the `src/` removal and referenced by nothing. |
| `config/` | 1 | Contained only `dependencies/requirements-predictor.txt`; moved next to the predictor script (`scripts/utilities/`), empty dir removed. |

## 2. Legacy tests (deleted — superseded copies retained)

| Deleted | Superseded by | Evidence |
|---|---|---|
| `tests/backtesting.test.js`, `backtesting-accounting.test.js`, `backtesting-metrics.test.js`, `charts.test.js`, `levels.test.js`, `maritime.test.js`, `orderflow.test.js`, `portfolio.test.js`, `research-parity.test.js` | `tests/unit/*.test.js` | The root copies imported the retired `frontend/charts/*`, `frontend/backtesting/engine.js`, `frontend/analysis/*`, `frontend/research/portfolio.js` paths; the `tests/unit/` copies test the live `frontend/lib/*` modules. `npm test` has always run only `tests/unit/*.test.js` (117 tests). |
| `tests/test_ai_gateway.py`, `test_market_engine.py`, `test_providers.py`, `test_research_engine.py` | `tests/backend/test_*.py` | Root copies imported bare `providers`/`research`/`ai_gateway` (the retired root trees); `tests/backend/` copies import `backend.*`. `npm run test:py` has always run only `tests/backend` (186 tests). |
| `tests/make-history-fixture.py`, `make-parity-fixture.py` | `tests/fixtures/make_history_fixture.py`, `make_parity_fixture.py` | Fixtures versions import `backend.research.*` and differ only by the path migration. |

## 3. Frontend unreachable duplicates (deleted)

Import-graph audit: 136 files, **57 unreachable** from any HTML entry point.
26 removed here (the `research/validation/` trio was kept — see §6):

| Deleted | Live replacement | Relationship |
|---|---|---|
| `frontend/ai/AIAnalysis.js` | `frontend/terminal/ai-analysis.js` | 1-line-old copy; the terminal copy is imported by `terminal/main.js` |
| `frontend/analysis/levels.js`, `orderflow.js` | `frontend/lib/analysis/*` | byte-identical |
| `frontend/charts/` (data, LineChart, MarketChart, TerminalChart, math) | `frontend/components/charts/*` + `frontend/lib/chart-math.js` | old chart stack; `math.js` byte-identical to `lib/chart-math.js`; only legacy root tests referenced the rest |
| `frontend/backtesting/engine.js`, `metrics.js`, `illustrativeBacktest.js` | `frontend/lib/quant/backtest.js`, `metrics.js`, `frontend/home/illustrative-backtest.js` | superseded engines (byte-identical metrics; engine evolved into `lib/quant/backtest.js`) |
| `frontend/backtesting/research/` (api, charts, format, panels, store) | `frontend/research/validation/*` + `frontend/lib/format.js` + `frontend/components/charts/svg-charts.js` | older twin of the research-validation UI (its `panels.js` lacked the `excessKurtosis` fix and used pre-alias imports) |
| `frontend/app/shell.js`, `shell.css` | `frontend/app/shell/shell.js`, `shell.css` | older copies (+109/−31 and +575/−338 lines newer in `shell/`) |
| `frontend/home/page.js` | — | legacy non-React page; homepage is `CinematicApp.jsx` |
| `frontend/home/scene/scene/MarketScene.js` | `frontend/home/scenes/MarketScene.jsx` | accidentally nested stale copy (identical to `src/scene/MarketScene.js`) |
| `frontend/lib/main.js`, `page.js` | `frontend/portfolio/main.js`, `page.js` | byte-identical stray copies |
| `frontend/lib/portfolio.css` | `frontend/portfolio/portfolio.css` | byte-identical stray copy |
| `frontend/research/portfolio.js` | `frontend/lib/portfolio.js` | older copy |
| `frontend/styles/base/base.css`, `tokens/tokens.css` | `frontend/styles/base.css`, `tokens.css` | older nested copies (+30/−2 and +152/−2 lines newer in the flat files) |

## 4. Renames

| Old | New | Why | References updated |
|---|---|---|---|
| `frontend/backtesting/data.js` | `frontend/backtesting/history-data.js` | `data.js` is on the project's banned-generic-names list; the module is the backtesting terminal's historical market-data client | `backtesting/main.js`, `views/strategy.js`, `views/paper.js`, `views/laboratory.js`, `docs/architecture/BACKTEST_TERMINAL.md` |

 deliberate non-renames (documented instead): `backend/**` keeps Python-safe
snake_case (`manager.py` = `ProviderManager` orchestrator; hyphens are invalid
in Python module names); PascalCase is kept for React/class modules
(`TerminalChart.js`, `CinematicApp.jsx`); `main.js`/`page.js` remain where the
directory makes the entry-point role obvious.

## 5. Moves & consolidations

### scripts/
- Deleted 8 byte-identical top-level duplicates of `scripts/utilities/*`
  (`browser-check.mjs`, `build-land-data.mjs`, `education-inventory.mjs`,
  `education-research-qa.mjs`, `live_smoke.py`, `multi_llm_stock_predictor.py`,
  `read-freellmapi-key.cjs`, `tutorial-qa.mjs`).
- `utilities/aureon-qa.mjs` → `qa/aureon-qa.mjs`; `utilities/{browser-check,tutorial-qa,education-inventory,education-research-qa}.mjs` → `qa/` (verification tools together).
- `config/dependencies/requirements-predictor.txt` → `scripts/utilities/`.
- Fixed retired-path references inside: education scripts now import
  `frontend/tutorial/*`; `build-land-data.mjs` writes `frontend/maritime/land.js`;
  `education-research-qa.mjs` loads `/frontend/tutorial/tours.js`.
- `package.json` (`qa:aureon`) and README script paths updated.

### tests/
- Stale worktree removed: `git worktree remove .claude/worktrees/remove-repo-contributors-3c3ad5`
  (branch `claude/remove-repo-contributors-3c3ad5` verified merged into main,
  worktree clean) and the branch deleted.
- `__pycache__` directories deleted from disk (git-ignored bytecode).

### docs/
- Deleted duplicate top-level docs: `FREELLMAPI_INTEGRATION.md`,
  `RESEARCH_ENGINE.md`, `TUTORIAL_SYSTEM.md`, `TERMINAL_SHELL_PLAN.md`, and
  `development/{FREELLMAPI_INTEGRATION,RESEARCH_ENGINE}.md`.
  Canonical homes: `docs/integrations/FREELLMAPI_INTEGRATION.md` (linked by
  README) and `docs/architecture/RESEARCH_ENGINE.md` (linked by `server.py`,
  `research/__init__.py`, `research/contracts.py`). Content diffs proved
  currency: the `architecture/` copy documents `backend/research/` and engine
  v1.1.0 (matches `backend/research/__init__.py`); the deleted copies
  described the retired root `research/` tree and v1.0.0.
- `docs/handoffs/` merged into `docs/Archive/` (all 4 files byte-identical to
  Archive copies; Archive uniquely holds `AUREON.md`, `NEXT_SESSION.md`,
  `README.md`).
- `docs/design-review/` merged into `docs/Design/` (25 byte-identical files,
  **zero** differing files) and `docs/Design/` → `docs/design/` (two-step
  rename for the case-insensitive filesystem). README self-references updated;
  historical banner added.
- `docs/charting-research/` → `docs/Archive/charting-research/` (historical
  QA research); its report's self-references updated.
- Root loose files deleted: `design.md`, `MARKET_DATA_ARCHITECTURE.md`,
  `PROGRESS.md`, `RESTYLE_FINAL_REPORT.md` (all older or identical copies of
  `docs/` versions), `requirements-predictor.txt` (moved), and the tracked
  build/test logs `build-output.txt`, `py-test-output.txt`, `test-output.txt`
  and temp scripts `mobile-qa.tmp.mjs`, `recovery-qa.tmp.mjs` (all listed in
  `.gitignore` but committed before the rules existed).
- Living-document path updates (`src/` → `frontend/`): `architecture/`
  (BACKTEST_TERMINAL, RESEARCH_ENGINE, MARKET_DATA_ARCHITECTURE),
  `education/` (README, terminal, portfolio-maritime-home, qa-research),
  `development/TUTORIAL_SYSTEM.md`, `design/design.md`. Historical documents
  (`Archive/`, `reports/`, `design/` restyle report, `progress/`) keep their
  original text with banners where paths went stale.
- Code comments referencing `src/` fixed in `backtesting/{main,store}.js`,
  `portfolio/main.js`, `lib/portfolio.js`, three CSS headers; dead
  `docs/PHASE2_REPORT.md` reference removed from `lib/analysis/orderflow.js`.

### Repository policy
- `scripts/qa/validate-structure.mjs`: `START_HERE.md` added to the root
  whitelist. `vercel.json`: stale `src/**` removed from `excludeFiles`.

## 6. Kept-but-dormant (documented, not deleted)

- `frontend/research/validation/` (`api.js`, `store.js`, `panels.js`) — the
  only UI for `/api/research/experiment` records. Its navigation was removed
  deliberately in `7ce58f6`; `docs/architecture/BACKTEST_TERMINAL.md` names it
  the extension point for server-side validation. Kept with a README explaining
  how to re-wire it. Walk-forward/Monte-Carlo functionality itself remains
  live client-side (`lib/quant/optimize.js` + Optimize tab) and server-side
  (`backend/research/`).

## 7. New documentation

- `START_HERE.md` (root) — the first file to read; includes "I want to change
  something. Where do I go?" table.
- `docs/PROJECT_DIRECTORY_GUIDE.md` — every folder: purpose, contents,
  non-contents, relationships.
- `docs/FILE_REFERENCE.md` — file-by-file reference (purpose, used by,
  dependencies, edit-when) for all ~150 source files.
- `docs/ARCHITECTURE.md` — full architecture with Mermaid diagrams (system
  overview, terminal data flow, provider failover, AI, research engine,
  backtesting), API communication map, WebSocket protocol, deployment matrix.
- Folder READMEs: `frontend/`, `frontend/lib/`, `frontend/components/`,
  `frontend/research/validation/`, `backend/`, `backend/providers/`,
  `backend/research/`, `scripts/`, `tests/`, `docs/`.

## 8. Verification (executed, not assumed)

| Check | Result |
|---|---|
| `npm run validate:structure` | **PASS** — "Repository structure is valid." (was FAILING at baseline: 4 legacy dirs + 13 loose root files) |
| `npm run build` | **PASS** — exit 0, all five pages emitted |
| `npm test` | **PASS** — 117/117 (baseline 117/117) |
| `npm run test:py` | **PASS** — 186 tests, OK, 1 skipped (baseline identical) |
| `scripts/qa/education-inventory.mjs` | **PASS** — regenerated `docs/education/target-inventory.md` (18 tours, 175 lessons) |
| Browser E2E `tests/e2e/app.e2e.mjs` (Chrome, backend :4185 serving `dist/`, real provider data) | **PASS 14/14** — terminal AAPL 5m chart loads, quote `$345.67`, badge `DELAYED · yahoo`, live WebSocket `ws://127.0.0.1:4185/ws/quotes` connected, unknown-ticker 502 surfaces provider failure, portfolio report built from 504 real shared daily closes, home & maritime render with zero page errors |
| Browser E2E `tests/e2e/backtest.e2e.mjs` (same server) | **PASS 20/20** — symbol/range/timeframe loading (3,045 real bars), strategy builder + presets, backtest run with trade reconciliation (`worst: 0, lookahead: 0, sumCheck: 0`), equity curve (6,786 points), performance statistics, trade log, replay with future candles hidden, next-open fills with costs, paper trade + close, strategy save/refresh persistence, account reset, mobile overflow 0px |
| `tests/e2e/market-quotes.mjs` (live providers) | **PASS** — every sector ETF, index, commodity (GC=F, SI=F, CL=F, NG=F) and FX pair quoted via yahoo |
| `tests/e2e/terminal-panels.mjs` (browser) | **PASS** — Indices 5, Sectors 11, Commodities 4, FX 4, sector tiles, instrument tabs for AAPL/NVDA/SPY/QQQ/XLY, matrix modes/plots/resize/CSV |
| `tests/e2e/recovery.e2e.mjs` (own server pair, `STOCKSAI_OFFLINE=1`) | **PASS** — total provider failure shows the error state with **no fabricated candles** (`UNAVAILABLE · providers`), healthy-backend retry loads real candles (`DELAYED · yahoo`). (The Vite `ws proxy ECONNRESET` stderr lines are the expected artifact of the test stopping its backend.) |
| `scripts/qa/tutorial-qa.mjs` (browser, all tours) | **PASS** — Tutorials on all workspaces, watchlist persistence, Next/Back, exit, resume/refresh, mobile, cross-workspace portfolio spotlight; zero page errors |
| Live API probes | `/api/health` 200 (`keylessReady:true`), `/api/ai/status` 200 (credential-safe payload), `/api/research/capabilities` 200 |

## 9. Remaining technical debt / notes

1. **Dormant research-validation UI** — kept by decision (§6); wire it up or
   delete it deliberately, but not silently.
2. **`frontend/terminal/research.js` duplicates strategy-run UI** with the
   backtesting terminal's client-side engine path. Both are live and tested;
   a future consolidation could share the run/result components.
3. **CSS header banners** still contain Hallmark generator metadata comments;
   harmless, kept for design-history traceability.
4. **`docs/progress/PROGRESS.md`** is an append-only log; its early entries
   reference retired paths as-written (banner-free by design — it is history).
5. **PascalCase chart modules** (`LineChart.js`, `TerminalChart.js`) are kept
   as class-module convention; renaming them would churn 12+ importers for
   aesthetics only.
6. Windows case-rename (`Design` → `design`) required a two-step `git mv`;
   noted for future case-only renames.
