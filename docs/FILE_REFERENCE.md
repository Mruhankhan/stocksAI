# File reference

Every application source file: what it does, what depends on it, what it
depends on, and when you should edit it. Generated from the actual import
graph and source contents (December 2026 structure overhaul); keep it in sync
when you add, move or remove files.

Folder-level orientation: [`PROJECT_DIRECTORY_GUIDE.md`](PROJECT_DIRECTORY_GUIDE.md) ·
Runtime data flow: [`ARCHITECTURE.md`](ARCHITECTURE.md).

**Conventions.** "Used by" lists direct importers (HTML pages load their entry
module directly). Import aliases: `#app`, `#components`, `#lib`, `#services`,
`#styles` → `frontend/…`. Tests import many modules directly; those consumers
are noted where relevant.

---

## Root entry points & configuration

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `index.html` | Homepage entry; loads `frontend/home/main.jsx` + tutorial controller | Vite build input, Vercel, `backend/server.py` static routes | Changing the page shell/meta only — not app logic |
| `terminal.html` | Terminal entry; loads `frontend/terminal/main.js` | same | same |
| `backtest.html` | Backtesting entry; loads `frontend/backtesting/main.js` | same | same |
| `portfolio.html` | Portfolio entry; loads `frontend/portfolio/main.js` + links shell CSS in `<head>` | same | same |
| `maritime.html` | Maritime entry; loads `frontend/maritime/main.js` + links shell CSS in `<head>` | same | same |
| `vite.config.js` | Build inputs (five pages), the five aliases, `/api` + `/ws` dev proxies | `npm run dev/build/preview` | Adding a page, alias or proxy target |
| `package.json` | Scripts, dependencies, `imports` aliases | npm, Vite, CI | Adding dependencies/scripts |
| `vercel.json` | Deployment: `dist/` output, `/api/*` → `api/index.py`, clean URLs | Vercel | Changing deployment routing |
| `requirements.txt` | Backend Python dependencies | `pip install -r` | Changing backend dependencies |
| `.env.example` | Documented optional provider keys | developers; read by backend at runtime | Adding a provider/env var |
| `scripts/qa/validate-structure.mjs` | Enforces the repo layout policy | `npm run validate:structure`, CI | Changing the policy itself |

## `frontend/app/shell/` — global application chrome

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `shell.js` | `mountShell()`: navigation rail, command palette, keyboard map, status bar, resizable watchlist column; symbol search via `#services/market-data.js` | terminal/backtesting/portfolio/maritime `main.js` | Changing global navigation, shortcuts, palette, status bar |
| `shell.css` | Shell layout + shared visual system (tokens from `frontend/styles/tokens.css`) | `shell.js`; `<head>` link in portfolio/maritime HTML | Shell chrome styling |
| `aureon.js` | `mountNavigation()`/`actions`: AUREON header, brand, workspace switching | `shell.js` | Header/navigation markup & behavior |
| `aureon.css` | AUREON header/rail theme layer over shell.css | `aureon.js` | AUREON header styling |

## `frontend/home/` — cinematic homepage (`/`)

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `main.jsx` | React root mount; loads `home.css` | `index.html` | Mount/lifecycle changes |
| `CinematicApp.jsx` | Scroll-driven story (GSAP ScrollTrigger); composes scenes + research workbench | `main.jsx` | Homepage narrative/structure |
| `scenes/OpeningScene.jsx` | Hero scene | `CinematicApp.jsx` | Opening scene content |
| `scenes/MarketScene.jsx` | Market world scene (lazy 3D world) | `CinematicApp.jsx` | Market scene content |
| `scenes/StrategyScene.jsx` | Strategy-building story scene | `CinematicApp.jsx` | Strategy scene content |
| `scenes/BacktestScene.jsx` | Backtest story scene (illustrative results) | `CinematicApp.jsx` | Backtest scene content |
| `scenes/AnalysisScene.jsx` | Analysis story scene (equity/drawdown charts) | `CinematicApp.jsx` | Analysis scene content |
| `scenes/FinaleScene.jsx` | Closing CTA scene | `CinematicApp.jsx` | Finale content |
| `components/Scenes.jsx` | Shared scene scaffolding: `SceneHeading`, `SceneAction`, `Brand` | all scenes | Scene layout primitives |
| `components/Charts.jsx` | Homepage demo SVG/canvas charts (`MarketCandles`, `EquityChart`, `DrawdownChart`) | scenes, `ResearchWorkbench.jsx` | Demo chart rendering |
| `components/ResearchWorkbench.jsx` | Interactive illustrative backtest workbench | `CinematicApp.jsx` | Workbench UI |
| `components/ResearchIntelligence.jsx` | Research intelligence section | `CinematicApp.jsx` | That section's content |
| `scene/MarketWorld.jsx` | Three.js/react-three-fiber market world (procedural geometry) | `scenes/MarketScene.jsx` (lazy) | 3D scene |
| `scene/sceneMath.js` | Camera frames + scene math helpers | `MarketWorld.jsx` | Camera/geometry math |
| `illustrative-backtest.js` | Labelled-illustrative demo candles + EMA-crossover run (uses `#lib/quant/ema-crossover.js`) | `CinematicApp.jsx`, `ResearchWorkbench.jsx`; `tests/unit/backtesting*.test.js` | Homepage demo math (must stay labelled illustrative) |
| `home.css` | Homepage styles; imports `@fontsource` fonts + `../styles/{tokens,base}.css` | `main.jsx` | Homepage styling |

## `frontend/terminal/` — market terminal (`/terminal.html`)

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `main.js` | Entry: mounts shell, desk, chart tools; `LiveFeed` (WebSocket `/ws/quotes` with polling fallback); interval/symbol state | `terminal.html` | Feed behavior, top-level wiring |
| `desk.js` | Terminal desk layout: chart panel, watchlist column, market tabs, AI panel mount; imports `desk.css`, `instrument.css` | `main.js` | Desk layout/panels |
| `desk.css` | Desk + AI panel styles | `desk.js` | Desk styling |
| `workspace.js` | Dockview workspace layout (`stocksai.aureon.workspace.v1`), import/export | `desk.js` | Docking/tab behavior |
| `page.js` | Terminal DOM scaffold/branding | `main.js` | Page structure markup |
| `markets.js` | Watchlist + market tiles: quotes, sector heatmap, `movement`/`fmt` helpers; uses `#services/{market-data,instrument-data}.js` | `main.js`, `desk.js`; `tests/unit/terminal-markets.test.js` | Watchlist/market tile logic |
| `instruments.js` | Symbol registry: sectors, categories, `resolveSymbol`, `instrumentType` | `main.js`, `markets.js`, `instrument-panel.js`, `instrument-news.js`; tests, `tests/e2e/market-quotes.mjs` | Adding/renaming tracked symbols |
| `storage.js` | localStorage persistence: watchlist, alerts, drawings, backtest settings | `main.js`, `desk.js` | Persistence keys/shapes |
| `research.js` | Terminal research tab: lightweight-charts + client-side strategy run (`#lib/quant/{strategy,backtest,analytics}.js`) | `desk.js` | Research tab |
| `ai-analysis.js` | AI panel: `/api/ai/models`, `/api/ai/analyze`; sends `technicalSnapshot` | `main.js` | AI panel UI/prompts client-side |
| `instrument-panel.js` | Instrument dock: tabs Overview/News/Fundamentals/Events; `dataset()` loader | `desk.js` | Instrument dock structure |
| `instrument.css` | Instrument dock styles | `desk.js` | Instrument styling |
| `instrument-overview.js` | Overview panel (profile, metrics, performance) | `instrument-panel.js` | Overview content |
| `instrument-news.js` | News reader drawer + events tab; tab memory `stocksai.news.view` | `instrument-panel.js`, `desk.js`; `tests/unit/instrument-intelligence.test.js` | News/events UI |
| `instrument-fundamentals.js` | Fundamentals panel (statements, sectors, holdings) | `instrument-panel.js` | Fundamentals UI |
| `instrument-metrics.js` | Daily metrics, performance, distribution stats (uses `#lib/portfolio.js`, `#lib/quant/{analytics,indicators}.js`) | `instrument-overview.js`, `instrument-fundamentals.js`; tests | Metric computations for panels |
| `instrument-events.js` | Earnings/dividend/events panel | `instrument-panel.js`, `instrument-news.js`; tests | Events UI |
| `instrument-ui.js` | Shared panel render helpers (`add`, `format`, `table`, `notice`, …) | all `instrument-*.js` | Panel formatting helpers |
| `financial-statements.js` | Statements table renderer (`describe`, income/balance/cashflow) | `instrument-fundamentals.js`; tests | Statements display |

## `frontend/backtesting/` — backtesting terminal (`/backtest.html`)

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `main.js` | Controller: shared state (strategy, data, last result), data loading, tab wiring; imports `backtest.css`, `laboratory.css` | `backtest.html` | Cross-tab behavior, state |
| `page.js` | Page scaffold/branding | `main.js` | Page markup |
| `store.js` | localStorage: strategies, draft, experiments, replays, UI (`stocksai.bt.*`); never stores candles | `main.js`, `views/laboratory.js`, `views/backtest.js` | Persistence shapes |
| `history-data.js` | Historical data client: `/api/research/history` (daily family) + `/api/chart` (intraday), NY-calendar weekly/monthly aggregation, quote/search re-exports | `main.js`, `views/{strategy,laboratory}.js`, `frontend/paper/account-view.js` | Data loading, coverage notes |
| `chart.js` | `ResearchChart` (extends `TerminalChart`: overlays, trade marks, levels) + `SeriesChart` (extends `LineChart`) | `views/{backtest,explorer,replay}.js` | Backtest chart overlays |
| `ui.js` | Shared DOM/format helpers (re-exports `#lib/format.js`) | views | Small view helpers |
| `backtest.css` | Backtest page styles + tokens | `main.js` | Page styling |
| `laboratory.css` | Strategy laboratory styles | `main.js` | Laboratory styling |
| `views/strategy.js` | Strategy Builder tab: rule groups, presets, validation | `main.js` | Builder UI |
| `views/explorer.js` | Historical Market Explorer: candles, oscillators, date inspector | `main.js` | Explorer |
| `views/backtest.js` | Backtest results: metrics, trades, equity vs benchmark, experiment history | `main.js` | Results view |
| `views/replay.js` | Historical replay: candle-by-candle trading via `#lib/quant/replay.js` | `main.js` | Replay UX |
| `views/analytics.js` | Performance analytics: metrics, monthly heatmap, distributions | `main.js` | Analytics view |
| `views/risk.js` | Risk: VaR/CVaR, drawdown episodes, exposure, ruin estimate | `main.js` | Risk view |
| `views/optimize.js` | Optimisation + walk-forward (Web Worker, train/test, heatmaps) | `main.js` | Optimisation UX |
| `frontend/paper/account-view.js` | Paper trading workspace (virtual account, `#lib/quant/paper.js`) | `main.js` | Paper trading UX |
| `views/laboratory.js` | Strategy laboratory: experiment list/compare (uses `store.js`) | `main.js` | Laboratory tab |
| `views/curves.js` | Equity/drawdown curve renderers shared by views | `views/{analytics,risk}.js` | Curve rendering |
| `views/shared.js` | Shared view render helpers (heat cells, correlation tables) | analytics/risk/optimize views | View helpers |

## `frontend/portfolio/` — portfolio workspace (`/portfolio.html`)

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `main.js` | Entry + controller: loads daily candles per allocation via `#services/market-data.js`, builds report with `#lib/portfolio.js`, persists `stocksai.portfolio` | `portfolio.html` | Portfolio data flow |
| `page.js` | Page scaffold | `main.js` | Page markup |
| `portfolio.css` | Workspace styles | `main.js` | Styling |

## `frontend/maritime/` — maritime workspace (`/maritime.html`)

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `main.js` | Entry + controller: schematic map canvas, AIS status/positions (`/api/ais/*`), delayed maritime quotes | `maritime.html` | Maritime behavior |
| `geo.js` | Pure geo helpers: equirectangular projection, great-circle distance, track building | `main.js`; `tests/unit/maritime.test.js` | Map math |
| `land.js` | Generated Natural Earth 110m land polygons (`LAND_RINGS`) | `main.js` | Regenerate only via `scripts/utilities/build-land-data.mjs` |
| `reference.js` | Static factual data: ports (UN/LOCODE), maritime market-intel symbols, AIS provider info | `main.js`; tests | Adding ports/reference symbols |
| `maritime.css` | Workspace styles | `main.js` | Styling |

## `frontend/tutorial/` — guided tours (loaded by every page)

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `controller.js` | driver.js tours, onboarding, spotlight popovers; progress in `stocksai.tutorial.v1` | all five HTML pages | Tour interaction |
| `tours.js` | Tour assembly: imports lesson JSON from `docs/education/*.json` (runtime data!) and applies detail expanders | `controller.js`; `scripts/qa/education-*` | Adding/reordering tours |
| `terminal-details.js` | Extra terminal lessons (watchlist, alerts, drawings…) | `tours.js` | Terminal lesson content |
| `research-details.js` | Extra backtesting/strategy/replay lessons | `tours.js` | Research lesson content |
| `workspace-details.js` | Portfolio/maritime/home lessons | `tours.js` | Workspace lesson content |
| `tutorial.css` | Tour/onboarding styles | `controller.js` | Tour styling |

## `frontend/components/` — shared UI

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `icons.js` | `icon()`/`brandMark()`: inline SVG path registry | shell, aureon, terminal, backtesting, portfolio, maritime; tests | Adding an icon |
| `brand.js` | `brandMarkup()`: AUREON brand SVG | `app/shell/aureon.js` | Brand mark |
| `allocation.js` + `allocation.css` | Allocation editor viz (weights, correlation, daily returns) | `portfolio/main.js`; tests | Portfolio allocation UI |

### `frontend/components/charts/` — the chart engine

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `TerminalChart.js` | Full canvas chart: candles, volume, crosshair, zoom/pan, drawings, studies; keyboard controls | terminal `main.js`/`desk.js`, `backtesting/chart.js`; `tests/unit/chart-style.test.js` | Core chart behavior |
| `LineChart.js` | Simple canvas line/area chart | portfolio, backtesting views, `chart.js`, `svg-charts.js` | Simple chart rendering |
| `chart-render.js` | Painting: series, crosshair, axes, labels, palette | `TerminalChart.js` | Chart paint layer |
| `chart-studies.js` | Studies/overlays/themes/pane layout (EMA, SMA, RSI, MACD, Bollinger, VWAP…) | `TerminalChart.js`, `chart-render.js`, `chart-tools.js`; `tests/unit/aureon.test.js` | Adding a study/overlay/theme |
| `chart-drawings.js` | Drawing tools: trend lines, zones, text, vertical markers; persistence helpers | `TerminalChart.js`, `chart-tools.js` | Drawing tools |
| `chart-tools.js` + `chart-tools.css` | Chart toolbar UI (tool/study/theme pickers) | terminal `main.js` | Toolbar UI |
| `svg-charts.js` | Compact SVG charts for research/analytics panels (heatmap, distribution, gauge, sparkline, interval plot) | backtesting views, `research/validation/panels.js`; tests | Research SVG charts |

## `frontend/services/` — API clients

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `market-data.js` | `fetchMarketChart` (`/api/chart`), `fetchSummary` (`/api/summary`), `searchSymbols` (`/api/symbols`), `BACKEND_UNREACHABLE`, `apiError` | terminal, portfolio, maritime, backtesting, shell; `tests/unit/aureon.test.js` | Changing API clients/error contracts |
| `instrument-data.js` | `dataset()` for `/api/instrument/{resource}` with one-in-flight-request dedup; `exposures`, `fundSectors`, `statusText` | terminal instrument panels, `markets.js`; tests | Instrument dataset access |

## `frontend/lib/` — shared logic (no DOM ownership)

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `chart-math.js` | Interval seconds, candle aggregation, EMA/VWAP, seeded RNG, `technicalSnapshot` | terminal, home charts, chart-studies, market-data, ai-analysis, ema-crossover; tests | Chart-level math |
| `format.js` | Total formatters (number/percent/money/date; missing → `—`, never 0), `escapeHtml` | backtesting `ui.js`, `svg-charts.js`, `research/validation/panels.js` | Formatting rules |
| `portfolio.js` | Portfolio research analytics: aligned returns, correlation/covariance matrices, report, benchmark comparison (reuses `quant/metrics.js`) | portfolio, allocation, instrument-metrics; tests | Portfolio math |
| `analysis/levels.js` | Swing points, support/resistance clusters, pivots, MTF snapshot (OHLCV-only) | terminal `main.js`, `TerminalChart.js`; tests | Level detection |
| `analysis/orderflow.js` | OHLCV-estimated order flow: candle delta, volume profile, cumulative delta, aggression summary (estimates, labelled as such) | terminal `main.js`, `TerminalChart.js`; tests | Order-flow estimates |

### `frontend/lib/quant/` — the browser quant engine (pure, tested)

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `strategy.js` | Strategy JSON schema, presets, validation, rule compiler (`compileGroup`), indicator cache | backtesting, terminal research; tests | Strategy schema/rules |
| `backtest.js` | `runStrategyBacktest` rules engine: next-open fills, intrabar protective exits, fees/slippage/sizing, equity ledger; `cleanCandles` | backtesting, terminal research, `optimize.js`; tests | Execution model |
| `indicators.js` | Causal indicators: SMA, EMA, RSI (Wilder), MACD, Bollinger, ATR, VWAP | chart-studies, explorer, instrument-metrics; tests | Indicator definitions |
| `analytics.js` | Performance/risk statistics of a result: CAGR, Sharpe, Sortino, drawdown, VaR/CVaR, monthly returns, `drawdownSeries` | backtesting views, terminal research, instrument-metrics; tests | Result analytics |
| `metrics.js` | Core metric primitives (CAGR, Sharpe, quantiles, sample quality) — the JS side of Python parity | analytics, portfolio, ema-crossover; tests | Metric primitives |
| `hash.js` | Deterministic fingerprints: `canonical`, `fingerprint` (config/data/run hashes) | backtesting, optimize; tests | Hashing scheme |
| `optimize.js` | Grid/random search, train/test split, walk-forward, overfitting diagnostics, `OBJECTIVES` | optimize view, laboratory view, worker; tests | Search/validation |
| `optimize.worker.js` | Web Worker wrapper for optimize/walkForward with cancellation | `views/optimize.js`, `views/laboratory.js` | Worker protocol |
| `replay.js` | `ReplaySession`: private future candles, `visible()` cursor discipline | replay view; `tests/unit/quant-sim.test.js` | Replay semantics |
| `simbook.js` | Shared simulated order book: net positions, order types, brackets, buying power | replay, paper; tests | Order book logic |
| `paper.js` | Paper account on `simbook`: session gating, persistence (`stocksai.paper.v1`) | paper view; tests | Paper trading |
| `time.js` | America/New_York calendar helpers (`nyDate`, session keys) | history-data, chart-render, risk view; tests | Trading-calendar logic |
| `ema-crossover.js` | Simple reference EMA-crossover engine (homepage + JS↔Python parity) | home illustrative-backtest; `tests/unit/research-parity.test.js` | Parity engine (keep numbers matched to Python) |

## `frontend/research/validation/` — DORMANT research results UI

Not mounted by any page (navigation removed in commit `7ce58f6`). Kept as the
extension point for showing `/api/research/experiment` records; see the
folder's `README.md` before wiring it up.

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `api.js` | Client for `/api/research/*` (capabilities, experiment, reproduce) | (dormant) | Research API client changes |
| `store.js` | Experiment persistence (`stocksai.research.experiments`) + report export | (dormant) | Storage/export |
| `panels.js` | Pure render panels per statistic block (walk-forward, Monte Carlo, sensitivity, regimes, evidence…) using `#lib/format.js` + `svg-charts.js` | (dormant) | Panel rendering |

## `frontend/styles/`

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `tokens.css` | Canonical design tokens (colors, type, spacing, radii, shell vars) | imported by base.css/terminal.css/home.css/portfolio & maritime main.js | Design-token changes |
| `base.css` | Element defaults/reset on top of tokens | same | Global element styling |
| `terminal.css` | Workspace theme (shared by terminal + backtesting) | terminal/backtesting `main.js` | Workspace theme |

## `backend/` — Python server

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `server.py` | FastAPI app factory + module-level `app`: handlers `handle_chart/summary/symbols/health/providers/ais_status/ais_positions/static`, `QuoteHub` WebSocket, mounts `research_router`, serves `dist/` or source HTML at `/`, `/terminal`, `/backtest`, `/portfolio`, `/maritime`; `main()` runs uvicorn :4185 | `api/index.py`, `npm run backend/start`, uvicorn; `tests/backend/test_recovery.py` | Routes, WS behavior, static serving |
| `ai_gateway.py` | FreeLLMAPI: `gateway_status`, `gateway_models`, `analyze_chart`; env `FREELLMAPI_*`; credential-safe errors | `server.py`; `tests/backend/test_ai_gateway.py` | AI routing/prompts |
| `__init__.py` | Package marker | — | — |

### `backend/providers/`

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `manager.py` | `ProviderManager`: failover chains, TTL caches, dedup, circuit breaker, freshness labels; candle chain twelvedata*→massive*→finnhub*→yahoo→nasdaq→stooq**, quote chain finnhub*→twelvedata*→yahoo→nasdaq→chart-derived | `server.py`, `research/data.py`; tests | Adding/reordering providers |
| `base.py` | Shared contract: `HttpProvider`, `ProviderError`, `DataEnvelope`, symbol normalization, candle validation/aggregation/alignment, session keys, `make_session` | all providers, research, server; tests | Normalization/validation rules |
| `yahoo.py` | Yahoo Finance chart API — keyless primary candles/quotes | `manager.py` | Yahoo behavior |
| `nasdaq.py` | Nasdaq public API — keyless daily history + quotes fallback | `manager.py`, `research/data.py`; tests | Nasdaq behavior |
| `twelvedata.py` | Twelve Data — keyed primary historical | `manager.py` | TD behavior |
| `massive.py` | Massive (Polygon) — keyed secondary historical | `manager.py` | Massive behavior |
| `finnhub.py` | Finnhub — keyed quotes (+paid candles) | `manager.py` | Finnhub behavior |
| `stooq.py` | Stooq CSV — keyed daily/weekly/monthly fallback | `manager.py`, `research/data.py` | Stooq behavior |
| `instruments.py` | `InstrumentData.dataset()`: routes `/api/instrument/{resource}` to adapters, display-license switches | `server.py`; `tests/backend/test_instruments.py` | Instrument resources |
| `sources.py` | Shared transport/provenance helpers for instrument adapters | instrument adapters | Transport behavior |
| `edgar.py` | SEC EDGAR submissions + GAAP company facts | `instruments.py` | EDGAR datasets |
| `financials.py` | Statement normalization (reported vs calculated vs forecast) | `instruments.py` | Statement fields |
| `feeds.py` | Headline discovery via published feeds (no scraping) | `instruments.py` | News sources |
| `funds.py` | Issuer-published fund holdings | `instruments.py` | Fund datasets |
| `index_data.py` | Whole-index measures independent of ETF look-through | `instruments.py` | Index datasets |
| `calendar_data.py` | Release schedules, corporate actions | `instruments.py` | Calendar datasets |
| `asset_context.py` | Non-corporate datasets (never replaces a selected quote) | `instruments.py` | Asset context |
| `ais.py` | `AisCache`, `ais_status` and vessel data normalization | `server.py`; `tests/backend/test_market_engine.py` (AIS cache) | AIS behavior |

### `backend/research/` — research & validation engine (v1.1.0)

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `__init__.py` | `ENGINE_NAME`, `ENGINE_VERSION` (1.1.0), `EXECUTION_MODEL` | api, experiment; tests | Engine version bump |
| `api.py` | Router `/api/research`: `capabilities`, `schema`, `history`, `POST experiment`, `experiments`, `experiments/{id}`, `reproduce` | `server.py` | Route contracts |
| `contracts.py` | Pydantic request/response models (`ExperimentRequest`, `HistoryRequest`, `ReproduceRequest`, `ANALYSES`) | api, experiment; tests | Request schemas |
| `data.py` | `HistoricalDataService`: real adjusted daily history (Nasdaq → Stooq), provenance, `content_hash` | api, experiment; tests | Data sourcing |
| `strategy.py` | `CostModel`, `StrategyParams`, `run_ema_crossover`, `run_buy_and_hold` (next-bar fills) | experiment, validation, stress, sensitivity; tests | Strategy execution |
| `metrics.py` | Performance metrics — parity with `frontend/lib/quant/metrics.js` | validation, montecarlo, sensitivity, experiment; tests, parity fixture | Metric definitions |
| `statistics.py` | Inference helpers (skew, kurtosis, PSR/DSR inputs, quantiles) | validation; tests | Statistics |
| `montecarlo.py` | Block bootstrap, trade bootstrap, random-entry null | validation, experiment; tests | Simulation |
| `splits.py` | `chronological_splits`, `walk_forward_folds` | validation, experiment; tests | Split logic |
| `sensitivity.py` | Parameter grids, heatmaps, stability, `SUPPORTED_STATISTICS` | validation, experiment, contracts; tests | Sensitivity |
| `regimes.py` | Causal market-regime classification | validation; tests | Regime labels |
| `stress.py` | Execution-cost stress scenarios | experiment; tests | Stress presets |
| `validation.py` | Assembles the full validation study | experiment; tests | Study assembly |
| `evidence.py` | Conservative evidence synthesis (`assess_evidence`) | experiment; tests | Evidence policy |
| `experiment.py` | `run_experiment`, `ExperimentStore`, reproducibility (seed, hashes, `resultHash`) | api; tests | Experiment lifecycle |

## `api/`

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `index.py` | Vercel function: repo root on `sys.path`, re-exports `backend.server.app` | `vercel.json` rewrite | Never (must stay a thin re-export) |

## `scripts/`

| File | Purpose | Used by | Edit when |
|---|---|---|---|
| `start.ps1` / `start.bat` | Windows one-command launch (prod or `-Dev`) | `npm run stocksAI[:dev]` | Launch behavior |
| `qa/validate-structure.mjs` | Repo layout policy check | `npm run validate:structure`, CI | Policy changes |
| `qa/aureon-qa.mjs` | AUREON browser QA (`STOCKSAI_QA_URL`) | `npm run qa:aureon` | QA checks |
| `qa/browser-check.mjs` | Puppeteer screenshot check (`CHROME_PATH`) | manual | Screenshot checks |
| `qa/mobile-qa.mjs`, `qa/panel-layout.mjs` | Viewport/layout QA captures | manual | Layout QA |
| `qa/tutorial-qa.mjs` | Drives every tour in a real browser; writes `docs/tutorial-screenshots/` (runtime output, git-ignored) | manual | Tour QA |
| `qa/education-inventory.mjs` | Regenerates `docs/education/target-inventory.md` from tour JSON + `frontend/tutorial/*-details.js` | manual | Lesson index |
| `qa/education-research-qa.mjs` | Browser-verification of research tours | manual | Tour QA |
| `utilities/multi_llm_stock_predictor.py` | Screenshot → OpenAI+Gemini 8-point consensus predictor | manual (README) | Predictor |
| `utilities/live_smoke.py` | Live keyless-provider smoke test (network) | `npm run smoke:live` | Smoke checks |
| `utilities/build-land-data.mjs` | Rebuilds `frontend/maritime/land.js` from Natural Earth GeoJSON | manual | Land data |
| `utilities/read-freellmapi-key.cjs` | Reads the local gateway key helper | manual | Key handling |
| `utilities/requirements-predictor.txt` | Extra pip deps for the predictor | documented | Predictor deps |

## `tests/`

| Path | Purpose |
|---|---|
| `tests/unit/*.test.js` | Node test-runner suites for all pure frontend logic + JS↔Python research parity (`npm test`) |
| `tests/backend/test_*.py` | Hermetic Python suites: providers, market engine, recovery, research engine, AI gateway, instruments, instrument intelligence (`npm run test:py`) |
| `tests/e2e/*.mjs` | Browser tests: `app`, `backtest`, `aureon`, `recovery` (+`recovery-qa`), `market-quotes`, `terminal-panels`, `instrument-intelligence` |
| `tests/fixtures/ema_parity.json` | Golden EMA-crossover numbers asserted by both languages |
| `tests/fixtures/aapl_daily_2018_2020.json` | Golden daily history fixture |
| `tests/fixtures/make_parity_fixture.py`, `make_history_fixture.py` | Regenerate the fixtures (import `backend.*`) |

## `docs/` (canonical documents)

| File | Purpose |
|---|---|
| `PROJECT_DIRECTORY_GUIDE.md` | Folder-by-folder orientation (this companion) |
| `FILE_REFERENCE.md` | This file |
| `ARCHITECTURE.md` | System architecture + Mermaid diagrams |
| `architecture/PROJECT_STRUCTURE.md` | Structural policy + instrument provider setup notes |
| `architecture/MARKET_DATA_ARCHITECTURE.md` | Provider engine guarantees |
| `architecture/BACKTEST_TERMINAL.md` / `BACKTEST_DESIGN.md` | Backtesting execution model & design |
| `architecture/RESEARCH_ENGINE.md` | Research API JSON contract (canonical) |
| `architecture/INSTRUMENT_INTELLIGENCE.md` | Instrument datasets, display rights, checks |
| `design/design.md` | Design system (palette, type, layout) |
| `development/TUTORIAL_SYSTEM.md` | Tutorial architecture guide |
| `development/TERMINAL_SHELL_PLAN.md` | Historical shell plan (banner applies) |
| `integrations/FREELLMAPI_INTEGRATION.md` | AI gateway contract (canonical) |
| `deployment/DEPLOYMENT.md` | Vercel + production deployment |
| `progress/PROGRESS.md` | Chronological development log |
| `education/*.json|md` | Tutorial lesson content (JSON is runtime data) |
| `reports/RESTYLE_FINAL_REPORT.md` | Historical restyle report |
| `Archive/` | Superseded handoffs/audits/research (historical text) |

## `public/`

| File | Purpose |
|---|---|
| `licenses/*.txt` | Font/library licenses surfaced in the app (Dockview, Geist, JetBrains Mono, lightweight-charts, Space Grotesk) |
