# Start Here — StocksAI

Welcome. [`MASTER_KEY.md`](MASTER_KEY.md) is the single master file for the
whole project; this file is the quick-orientation map. Use the links below
when you need depth.

| Document | Teaches you |
|---|---|
| [`MASTER_KEY.md`](MASTER_KEY.md) | The whole project in one file: structure, data flow, navigation |
| [`docs/PROJECT_DIRECTORY_GUIDE.md`](docs/PROJECT_DIRECTORY_GUIDE.md) | What every folder is for, and what does *not* belong in it |
| [`docs/FILE_REFERENCE.md`](docs/FILE_REFERENCE.md) | What every individual source file does and what connects to it |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | How frontend, backend, market data, AI, charts and the quant engines communicate (with diagrams) |
| [`README.md`](README.md) | Product overview, run instructions, feature list |
| [`AGENTS.md`](AGENTS.md) | Repository rules for AI coding agents (and for you) |

## How the project is organized

```
stocksAI/
├── index.html  terminal.html  backtest.html  paper.html  portfolio.html  maritime.html
│     ↑ The six deployment entry points. Vite and Vercel publish these exact
│       URLs, so they stay at the root — but they contain no logic, they only
│       load modules from frontend/.
├── frontend/     ALL browser application code (pages, components, services, libs, styles)
├── backend/      ALL Python server code (FastAPI server, market-data providers,
│                 quantitative research engine, AI gateway)
├── api/          Vercel serverless entry point (api/index.py re-exports backend.server.app)
├── scripts/      Developer automation: qa/ (checks, tours, screenshots) and utilities/
├── tests/        unit/ (JS), backend/ (Python), e2e/ (browser), fixtures/ (golden data)
├── docs/         Architecture, design, education content, progress, archive
├── public/       Static assets served as-is (font licenses)
├── package.json  npm scripts, Vite aliases (#app #components #lib #services #styles)
├── vite.config.js  Build inputs (the six HTML pages) + /api and /ws dev proxies
├── vercel.json   Deployment: static build + /api/* → api/index.py
└── requirements.txt  Python dependencies for the backend
```

The retired root folders `src/`, `providers/`, `research/` and `styles/` were
removed in the December 2026 structure overhaul. **Never recreate them** —
`frontend/` and `backend/` are the only authoritative source trees
(enforced by `npm run validate:structure`).

## Where things live

- **Frontend (all pages, UI, charts, state):** `frontend/`
  - App shell (navigation rail, command palette, status bar): `frontend/app/shell/`
  - Cinematic homepage (React + Three.js): `frontend/home/`
  - Market terminal: `frontend/terminal/`
  - Backtesting terminal: `frontend/backtesting/` (UI) + `frontend/lib/quant/` (engine)
  - Portfolio research: `frontend/portfolio/` + `frontend/lib/portfolio.js`
  - Maritime research: `frontend/maritime/`
  - Tutorial system: `frontend/tutorial/`
  - Shared chart components: `frontend/components/charts/`
  - API clients: `frontend/services/market-data.js`, `frontend/services/instrument-data.js`
  - Design tokens & global CSS: `frontend/styles/`
- **Backend (FastAPI, port 4185):** `backend/`
  - HTTP + WebSocket server: `backend/server.py`
  - Market-data providers & failover: `backend/providers/` (`manager.py` orchestrates)
  - Instrument intelligence (financials, news, funds, EDGAR…): `backend/providers/instruments.py` + siblings
  - Quantitative research & validation engine: `backend/research/`
  - AI gateway (FreeLLMAPI): `backend/ai_gateway.py`
- **Market data flow:** browser → `/api/chart`, `/api/summary`, `/api/symbols`,
  `/ws/quotes` → `backend/server.py` → `backend/providers/manager.py` →
  Yahoo / Nasdaq (keyless) → Twelve Data / Massive / Finnhub / Stooq (when keyed).
- **Charts:** canvas engine in `frontend/components/charts/` (`TerminalChart.js`
  full-featured, `LineChart.js` simple, `svg-charts.js` for research panels);
  `lightweight-charts` is used only by the terminal's research tab.
- **AI functionality:** `backend/ai_gateway.py` (server-side, key stays in `.env`)
  + `frontend/terminal/ai-analysis.js` (UI panel). Endpoints: `/api/ai/status`,
  `/api/ai/models`, `/api/ai/analyze`.
- **Backtesting:** engine `frontend/lib/quant/` (`backtest.js`, `strategy.js`,
  `indicators.js`, `analytics.js`, `optimize.js`, `replay.js`, `paper.js`,
  `simbook.js`, `metrics.js`); terminal UI `frontend/backtesting/`.
- **Quantitative research:** server engine `backend/research/` (experiments,
  walk-forward, Monte Carlo, sensitivity, evidence) exposed under `/api/research/*`;
  browser-side parity engine `frontend/lib/quant/ema-crossover.js`; dormant
  results UI `frontend/research/validation/`.
- **Tests:** `tests/unit/*.test.js` (JS, `npm test`), `tests/backend/test_*.py`
  (Python, `npm run test:py`), `tests/e2e/*.mjs` (browser), `tests/fixtures/`
  (golden parity data).

## How to start the application

Requirements: Node.js 20.18+ and Python 3.12+.

```bash
npm install
python -m pip install -r requirements.txt
```

**Development (hot reload):**

```bash
npm run backend   # FastAPI on http://127.0.0.1:4185
npm run dev       # Vite on http://127.0.0.1:4173 (proxies /api and /ws to 4185)
```

Open `http://127.0.0.1:4173/` (home), `/terminal.html`, `/backtest.html`, `/paper.html`,
`/portfolio.html`, `/maritime.html`.

**Production-style (one command, Windows):** `npm run stocksAI` builds the
frontend and serves everything from `http://127.0.0.1:4185` (`scripts/start.ps1`).

No API keys are required for real market data — Yahoo and Nasdaq work keyless.
Optional keys (Twelve Data, Massive, Finnhub, Stooq, FreeLLMAPI) go
in `.env`; see `.env.example` and `docs/integrations/FREELLMAPI_INTEGRATION.md`.

## I want to change something. Where do I go?

| I want to… | Go to |
|---|---|
| Change the homepage (cinematic scene) | `frontend/home/` — scenes in `scenes/`, 3D world in `scene/MarketWorld.jsx`, styles in `home.css` |
| Change the chart (candles, drawings, studies) | `frontend/components/charts/` — `TerminalChart.js` (wiring), `chart-render.js` (painting), `chart-studies.js` (indicators/themes), `chart-drawings.js` (drawing tools), `chart-tools.js` (toolbar UI) |
| Change the terminal layout | `frontend/terminal/desk.js` (panel layout), `workspace.js` (dockview tabs), `page.js` (DOM scaffold), `desk.css`/`instrument.css` (styles) |
| Change the navigation rail / command palette / status bar | `frontend/app/shell/shell.js` + `shell.css`; AUREON header in `aureon.js` + `aureon.css` |
| Add a market-data provider | `backend/providers/` — copy an existing adapter (e.g. `yahoo.py`), then register it in the failover chain in `manager.py` and add its key to `.env.example` |
| Change symbol normalization / candle validation / freshness labels | `backend/providers/base.py` |
| Change an indicator (RSI, EMA, MACD…) | Browser: `frontend/lib/quant/indicators.js` (engine) or `frontend/lib/chart-math.js` (chart snapshots). Server parity: `backend/research/metrics.py` + `statistics.py` |
| Modify the backtesting engine (execution model, fills, costs) | `frontend/lib/quant/backtest.js` (rules engine), `strategy.js` (schema/validation), `analytics.js` (metrics). Docs: `docs/architecture/BACKTEST_TERMINAL.md` |
| Modify the paper workspace | `frontend/paper/main.js` and `frontend/paper/account-view.js` |
| Modify the backtesting UI (tabs, builder, replay) | `frontend/backtesting/views/*.js` (one file per tab), controller `frontend/backtesting/main.js` |
| Change walk-forward / optimization | `frontend/lib/quant/optimize.js` + `optimize.worker.js` (browser), `backend/research/splits.py` + `sensitivity.py` + `validation.py` (server) |
| Add a new AI model or change AI analysis | Server: `backend/ai_gateway.py` (routing, prompts, failover). UI: `frontend/terminal/ai-analysis.js`. Docs: `docs/integrations/FREELLMAPI_INTEGRATION.md` |
| Change the portfolio workspace | `frontend/portfolio/main.js` + `page.js`; analytics in `frontend/lib/portfolio.js`; allocation UI in `frontend/components/allocation.js` |
| Change instrument fundamentals/news/events panels | `frontend/terminal/instrument-*.js` (UI) and `backend/providers/instruments.py` + `financials.py`/`feeds.py`/`edgar.py` (data). Docs: `docs/architecture/INSTRUMENT_INTELLIGENCE.md` |
| Change maritime / AIS behavior | `frontend/maritime/main.js` (UI), `frontend/maritime/open-waters.js` (stream), `backend/providers/digitraffic.py` (snapshots), `frontend/maritime/reference.js` (static port data) |
| Modify the tutorial system | `frontend/tutorial/tours.js` (tour assembly), `controller.js` (driver.js interaction), lesson content in `docs/education/*.json` + `frontend/tutorial/*-details.js`. Docs: `docs/development/TUTORIAL_SYSTEM.md` |
| Change colors / typography / spacing tokens | `frontend/styles/tokens.css` (canonical tokens), `base.css` (element defaults), `terminal.css` (workspace theme) |
| Change a backend API route | `backend/server.py` (routes) — keep the JSON contracts; `frontend/services/market-data.js` is the client |
| Change deployment / Vercel behavior | `vercel.json`, `api/index.py`, `docs/deployment/DEPLOYMENT.md` |
| Add a test | JS unit: `tests/unit/`; Python: `tests/backend/`; browser: `tests/e2e/`. See `tests/README.md` |

## Ground rules

1. **Real data only.** No synthetic prices outside the clearly-labelled
   illustrative homepage demo (`frontend/home/illustrative-backtest.js`).
2. **Never fabricate numbers.** Missing statistics render as `—`, never `0`.
3. **Keep the root HTML entry points** — public URLs depend on them.
4. **Run `npm run validate:structure` before committing** structural changes.
5. **Run `npm test`, `npm run test:py` and `npm run build`** before pushing;
   CI does the same (`.github/workflows/ci.yml`).
