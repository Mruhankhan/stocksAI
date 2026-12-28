# MASTER_KEY

**The single master file for StocksAI.** This document explains what the
project is, how the repository is organized, where everything lives, how the
pieces communicate, and how to run, test and navigate it. It is deliberately
text-only: no screenshots, no images — every claim here points at real files
you can open.

Start here, then use the linked documents for depth:

| Document | Teaches you |
|---|---|
| **`MASTER_KEY.md`** (this file) | The whole project in one place |
| [`START_HERE.md`](START_HERE.md) | Quick orientation + "I want to change X, where do I go?" |
| [`docs/PROJECT_DIRECTORY_GUIDE.md`](docs/PROJECT_DIRECTORY_GUIDE.md) | Every folder: purpose, contents, non-contents |
| [`docs/FILE_REFERENCE.md`](docs/FILE_REFERENCE.md) | Every source file: purpose, consumers, dependencies |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | System architecture with Mermaid diagrams |
| [`docs/reports/2026-12-24-structure-overhaul.md`](docs/reports/2026-12-24-structure-overhaul.md) | The deletion/rename/migration manifest with evidence |

---

## 1. What StocksAI is

A financial technology platform for US stocks with six browser pages, one
Python backend, and two quantitative engines that must agree number-for-number:

- **Cinematic homepage** (`/`) — React + Three.js market world, GSAP scroll
  story, clearly-labelled illustrative demo only.
- **Market terminal** (`/terminal.html`) — real provider data, six
  timeframes, candlestick charting with drawings and studies, watchlists,
  local price alerts, instrument intelligence (fundamentals, news, events),
  optional AI chart analysis, live WebSocket quotes.
- **Backtesting terminal** (`/backtest.html`) — rule-based strategy builder,
  historical explorer, backtests on real adjusted history, candle-by-candle
  replay, analytics, risk, optimisation with walk-forward.
- **Paper trading** (`/paper.html`) uses the independent `frontend/paper/` workspace and the browser’s saved simulation account.
- **Portfolio research** (`/portfolio.html`) — allocation, correlation and
  risk analytics from real daily candles.
- **Maritime research** (`/maritime.html`) — interactive world map, keyless Open Waters and Fintraffic reports, delayed maritime quotes.

Hard product rules, enforced by tests: **real market data only** (never
fabricate prices — the sole exception is the labelled homepage demo), missing
statistics render as `—` and never as `0`, provider failures surface honest
errors with per-provider reasons.

## 2. The repository at a glance

```
stocksAI/
├── MASTER_KEY.md  START_HERE.md  README.md  AGENTS.md   ← read me first
├── index.html  terminal.html  backtest.html
├── paper.html  portfolio.html  maritime.html     ← the six deployment entry points
│                                        (Vite/Vercel publish these exact
│                                         URLs; they load frontend/ only)
├── frontend/      ← ALL browser code (110 files)
├── backend/       ← ALL Python server code (FastAPI, providers, research)
├── api/index.py   ← Vercel serverless entry (re-exports backend.server.app)
├── scripts/       ← qa/ (verification tools) + utilities/ (operational tools)
├── tests/         ← unit/ (JS) · backend/ (Python) · e2e/ (browser) · fixtures/
├── docs/          ← architecture, design, education, progress, reports, Archive
├── public/        ← static assets (font/library licenses)
└── package.json · vite.config.js · vercel.json · requirements.txt · .env.example
```

**Retired trees — never recreate:** root `src/`, `providers/`, `research/`,
`styles/` were deleted in the December 2026 overhaul (they were stale
snapshots; `frontend/` and `backend/` are the only authoritative source
trees). `npm run validate:structure` fails if they return, and CI enforces it.

## 3. Where everything lives

### Frontend (`frontend/`) — organized by feature + shared layers

| Folder | Responsibility | Entry |
|---|---|---|
| `app/shell/` | Global chrome: navigation rail, command palette, keyboard map, status bar, AUREON header | loaded by every workspace page |
| `home/` | Cinematic homepage: scenes, 3D world, illustrative workbench | `main.jsx` |
| `terminal/` | Terminal desk, watchlist, markets, instrument panels, AI panel, research tab | `main.js` |
| `backtesting/` | Backtesting controller + one file per tab in `views/` | `main.js` |
| `portfolio/` | Portfolio workspace | `main.js` |
| `maritime/` | Maritime map + AIS panel | `main.js` |
| `tutorial/` | Guided tours on every page (lesson JSON lives in `docs/education/`) | `controller.js` |
| `components/` | Shared UI: `icons.js`, `brand.js`, `allocation.*`, and the chart engine in `charts/` (`TerminalChart.js` full canvas chart, `LineChart.js` simple, `chart-render/studies/drawings/tools`, `svg-charts.js` research SVGs) | imported by features |
| `services/` | API clients: `market-data.js` (`/api/chart`, `/api/summary`, `/api/symbols`), `instrument-data.js` (`/api/instrument/*`, deduplicated) | imported by features |
| `lib/` | Pure logic: `quant/` (the backtesting engine — strategy, backtest, indicators, analytics, metrics, optimize+worker, replay, simbook, paper, time, ema-crossover), `analysis/` (order flow, price levels), `portfolio.js`, `chart-math.js`, `format.js` | imported by features/components |
| `research/validation/` | **Dormant** walk-forward/Monte-Carlo results UI for backend experiment records (navigation removed deliberately; see its README to re-wire) | not mounted |
| `styles/` | `tokens.css` (canonical design tokens) → `base.css` → `terminal.css` | imported by pages |

Import aliases (defined in `package.json` + `vite.config.js`): `#app`,
`#components`, `#lib`, `#services`, `#styles` → the matching `frontend/` folder.

### Backend (`backend/`) — FastAPI, port 4185

| Module | Responsibility |
|---|---|
| `server.py` | App factory + `app`: REST routes, `/ws/quotes` WebSocket (`QuoteHub`), research router mount, static page serving (`dist/` when built) |
| `ai_gateway.py` | FreeLLMAPI integration (model discovery, structured chart analysis). The key lives only in `.env` |
| `providers/manager.py` | The market-data engine: failover chains, TTL caches, circuit breakers, freshness labels (`live`/`delayed`/`cached`/`stale`/`end-of-day`) |
| `providers/` adapters | Keyless: `yahoo.py`, `nasdaq.py`. Keyed: `twelvedata.py`, `massive.py`, `finnhub.py`, `stooq.py`. Instrument intelligence: `instruments.py` + `edgar/feeds/financials/funds/index_data/calendar_data/asset_context`. Maritime: `ais.py` and `digitraffic.py` (Fintraffic), `frontend/maritime/open-waters.js` (live stream) |
| `research/` | Quantitative research & validation engine v1.1.0 (`/api/research/*`): reproducible experiments, walk-forward splits, Monte Carlo, sensitivity, regimes, stress, evidence synthesis |

### API surface (frontend → backend)

| Endpoint | Served by | Consumed by |
|---|---|---|
| `GET /api/chart` | `server.py` → ProviderManager | `services/market-data.js`, `backtesting/history-data.js` |
| `GET /api/summary` | server → ProviderManager | market-data client (quotes, WS polling fallback) |
| `GET /api/symbols` | server | market-data client, shell command palette |
| `GET /api/instrument/{resource}` | server → InstrumentData | `services/instrument-data.js` |
| `GET /api/ais/status` · `/positions` | server → AisCache | `maritime/main.js` |
| `GET /api/ai/status` · `/models` · `POST /api/ai/analyze` | `ai_gateway.py` | `terminal/ai-analysis.js` |
| `GET /api/research/{capabilities,schema,history,experiments…}` · `POST experiment/reproduce` | `research/api.py` | `backtesting/history-data.js`, dormant validation UI |
| `WS /ws/quotes` | `QuoteHub` | terminal `LiveFeed` (Vercel: polls instead) |

## 4. How a request flows (30-second architecture)

```
Browser page (root HTML → frontend/<feature>/main.js)
  → services/market-data.js  ──fetch──▶  backend/server.py /api/*
                                          → providers/manager.py failover chain
                                            twelvedata* → massive* → finnhub*
                                            → yahoo → nasdaq → stooq**   (*keyed)
  → candles + freshness label + provenance back to the canvas chart engine
  WS /ws/quotes: terminal subscribes to symbols; QuoteHub pushes quote updates
  AI: terminal panel → /api/ai/analyze → ai_gateway.py → FreeLLMAPI (key in .env)
  Research: /api/research/* → backend/research engine (numbers parity-locked
            with frontend/lib/quant via tests/fixtures/ema_parity.json)
```

Deployment: local prod = `npm run build` + `python -m backend.server` (serves
`dist/` + API on :4185); Vercel = static `dist/` + `api/index.py` function for
`/api/*` (no WebSocket support — the terminal polls); dev = Vite :4173 proxying
`/api` and `/ws` to the backend.

## 5. Running and testing

```bash
npm install
python -m pip install -r requirements.txt

npm run backend     # FastAPI  http://127.0.0.1:4185
npm run dev         # Vite     http://127.0.0.1:4173  (proxies /api and /ws)

npm run stocksAI    # Windows one-shot: build + serve everything on :4185
```

No API keys needed for real data (Yahoo + Nasdaq are keyless). Optional keys
in `.env` (see `.env.example`): Twelve Data, Massive, Finnhub, Stooq,
FreeLLMAPI, FMP/EDGAR display switches.

```bash
npm run validate:structure   # repo layout policy (CI runs this first)
npm run build                # production build
npm test                     # 117 JS unit tests (tests/unit/)
npm run test:py              # 186 Python tests (tests/backend/, hermetic)
node tests/e2e/app.e2e.mjs   # browser E2E (needs a running app + Chromium)
node tests/e2e/backtest.e2e.mjs
node tests/e2e/recovery.e2e.mjs   # provider outage → honest error → recovery
```

QA artifacts (`captures/`, `qa-output/`, `test-results/`,
`docs/tutorial-screenshots/`, `.tools/`, `.hallmark/`) are git-ignored and are
**not** part of the repository — they are regenerated locally and must never
be committed.

## 6. I want to change something. Where do I go?

| I want to… | Go to |
|---|---|
| Change the homepage | `frontend/home/` (scenes in `scenes/`, 3D in `scene/MarketWorld.jsx`) |
| Change the chart | `frontend/components/charts/` — `TerminalChart.js` wiring, `chart-render.js` painting, `chart-studies.js` studies/themes, `chart-drawings.js` tools |
| Change the terminal layout | `frontend/terminal/desk.js`, `workspace.js`, `page.js`, `desk.css` |
| Change navigation / palette / status bar | `frontend/app/shell/shell.js` + `aureon.js` |
| Add a market-data provider | `backend/providers/` (adapter) → register in `manager.py` chain → document key in `.env.example` |
| Change an indicator | `frontend/lib/quant/indicators.js` (engine) / `frontend/lib/chart-math.js` (charts) / `backend/research/` (server parity) |
| Modify the backtesting engine | `frontend/lib/quant/backtest.js` + `strategy.js` + `analytics.js`; docs `docs/architecture/BACKTEST_TERMINAL.md` |
| Modify backtesting UI tabs | `frontend/backtesting/views/*.js`, controller `frontend/backtesting/main.js` |
| Change walk-forward / optimization | `frontend/lib/quant/optimize.js` + `optimize.worker.js`; server: `backend/research/{splits,sensitivity,validation}.py` |
| Add an AI model | `backend/ai_gateway.py` (routing/prompts); UI `frontend/terminal/ai-analysis.js`; docs `docs/integrations/FREELLMAPI_INTEGRATION.md` |
| Change the portfolio | `frontend/portfolio/main.js`, `frontend/lib/portfolio.js`, `frontend/components/allocation.js` |
| Change instrument panels | `frontend/terminal/instrument-*.js` + `backend/providers/instruments.py` (+ adapters) |
| Change maritime / AIS | `frontend/maritime/main.js`, `backend/providers/ais.py`, `frontend/maritime/reference.js` |
| Modify tutorials | `frontend/tutorial/tours.js` + `controller.js`; lessons in `docs/education/*.json` (runtime data!) + `frontend/tutorial/*-details.js` |
| Change colors / type / spacing | `frontend/styles/tokens.css` (canonical), `base.css`, `terminal.css`; system doc `docs/design/design.md` |
| Change an API route | `backend/server.py` / `backend/research/api.py` — update `frontend/services/` clients in the same change |
| Change deployment | `vercel.json`, `api/index.py`, `docs/deployment/DEPLOYMENT.md` |
| Add a test | JS `tests/unit/` · Python `tests/backend/` · browser `tests/e2e/` (see `tests/README.md`) |

## 7. Ground rules

1. **Real data only.** No synthetic prices outside the labelled homepage demo.
2. **Never fabricate numbers.** Missing → `—`, never `0`; insufficient samples are reported, not hidden.
3. **One authoritative implementation per responsibility.** No copies, no
   legacy twins — duplicates were purged in the overhaul; don't reintroduce them.
4. **Keep the root HTML entry points** — public URLs depend on them.
5. **`frontend/` and `backend/` are the only source trees.** Never recreate
   `src/`, root `providers/`, `research/`, `styles/`.
6. **JS and Python quant numbers are parity-locked** through
   `tests/fixtures/ema_parity.json` — change one side, change both, run both suites.
7. **Run before pushing:** `npm run validate:structure`, `npm run build`,
   `npm test`, `npm run test:py` (CI does the same).
8. **No artifacts in the repo:** logs, screenshots, caches and QA output stay
   git-ignored and out of commits.

## 8. State you should know about

- **Browser persistence** (all `localStorage`, per feature): `stocksai.shell.*`,
  `stocksai.watchlist`, `stocksai.alerts`, `stocksai.drawings`,
  `stocksai.aureon.workspace.v1`, `stocksai.bt.*`, `stocksai.paper.v1`,
  `stocksai.portfolio`, `stocksai.tutorial.v1` — full table in
  `docs/ARCHITECTURE.md` §2.3. Renaming a key orphans user data.
- **Dormant feature:** `frontend/research/validation/` — kept intentionally,
  documented, unmounted. Wire it up or remove it deliberately; never silently.
- **Historical documents** live in `docs/Archive/` and keep their original
  paths; banners mark stale references. `docs/progress/PROGRESS.md` is an
  append-only log.

*End of MASTER_KEY. Keep this file honest: when the structure changes, update
this file in the same commit.*
