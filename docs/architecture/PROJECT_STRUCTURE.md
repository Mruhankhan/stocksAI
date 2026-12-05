# Project structure

How the StocksAI repository is laid out, what each part may depend on, and where new code goes. Read this before adding a module or moving a file.

## Top level

```
index.html, terminal.html,        Vite page entries (one per page; must stay at the root)
backtest.html, portfolio.html,
maritime.html
src/                              Frontend (vanilla JS pages + one React page)
backend/                          FastAPI backend (Python package)
api/index.py                      Vercel serverless entry: `from backend.server import app`
scripts/                          Launchers and developer tools (not imported by the app)
tests/                            unit (JS), backend (Python), e2e (browser), fixtures
docs/                             architecture, deployment, development, integrations, handoffs
vite.config.js                    Multi-page build + /api and /ws dev proxy to the backend
package.json                      npm scripts and the `#alias/*` import map
requirements.txt                  Backend Python dependencies
requirements-predictor.txt        Extra dependencies for scripts/multi_llm_stock_predictor.py
vercel.json                       Vercel build, rewrites and function config
.env.example                      Every environment variable the backend reads
```

Generated or local-only folders (`dist/`, `captures/`, `node_modules/`, `__pycache__/`) are git-ignored.

## Frontend: `src/`

```
src/
  app/shell/          Shared page chrome (top bar, navigation, symbol search) used by the terminal pages
  components/         Reusable UI with no page knowledge
    icons.js            SVG icon set
    charts/             TerminalChart (canvas candles), LineChart, svg-charts (small SVG plots)
  lib/                Pure logic: no DOM, no fetch; unit-tested with node --test
    chart-math.js       Candle aggregation, EMA, VWAP, technical snapshot
    format.js           Number, percent and date formatting
    portfolio.js        Portfolio maths
    analysis/           levels (support/resistance), orderflow
    quant/              Backtesting engine: indicators, strategy compiler, backtest, metrics,
                        analytics, optimisation (+ Web Worker), replay, paper account, sim order book
  services/
    market-data.js      The only client for the market-data API (/api/chart, /api/summary,
                        /api/symbols); shared error handling and freshness metadata
  styles/             Global CSS: tokens.css (design tokens), base.css, terminal.css
  features/           One folder per page; each owns its main.js entry and page-specific UI
    home/               React + Three.js cinematic homepage (index.html)
    terminal/           Charting terminal (terminal.html), incl. AI chart analysis
    backtesting/        Backtesting terminal (backtest.html): data loading, store, views/ per workspace
    portfolio/          Portfolio page (portfolio.html)
    maritime/           Maritime/AIS map (maritime.html)
    research-validation/  Client + panels for the Python research engine (/api/research).
                          Not mounted on any page yet; kept for the planned validation workspace.
```

### Dependency rules

The arrows point from importer to importee. Nothing points back up.

```
features/*  ──►  app/  ──►  components/  ──►  lib/
     │             │                          ▲
     └──────────►  services/  ────────────────┘
```

- `lib/` imports only other `lib/` modules. It never touches the DOM, `fetch` or storage, so it runs under `node --test`.
- `services/` does network I/O and may use `lib/`. Pages never call `fetch('/api/chart' | '/api/summary' | '/api/symbols')` themselves; they use `fetchMarketChart`, `fetchSummary` and `searchSymbols`.
- `components/` and `app/` may use `lib/` and `services/` but know nothing about a specific page.
- `features/<page>/` may use everything above, but not another feature. Code two pages need moves down into `lib/`, `components/` or `services/`.
- Feature-specific endpoints stay with their feature: `features/backtesting/data.js` reads `/api/research/history`, `features/terminal/ai-analysis.js` calls `/api/ai/*`, `features/maritime` reads `/api/ais/*`.

There are no import cycles; keep it that way.

### Import aliases

`package.json` declares Node subpath imports, which both Vite and `node --test` resolve without extra config:

| Alias | Folder |
| --- | --- |
| `#app/*` | `src/app/*` |
| `#components/*` | `src/components/*` |
| `#lib/*` | `src/lib/*` |
| `#services/*` | `src/services/*` |
| `#styles/*` | `src/styles/*` |

Conventions:

- Cross-layer imports use an alias with the file extension: `import { fetchSummary } from '#services/market-data.js'`.
- Imports inside one feature or inside `lib/` stay relative (`./store.js`, `../quant/time.js`).
- The optimisation worker is created with `new URL('../../../lib/quant/optimize.worker.js', import.meta.url)`. It must stay a relative URL so Vite emits the worker chunk.
- HTML entries reference their script by absolute path, e.g. `/src/features/terminal/main.js`.

## Backend: `backend/`

```
backend/
  server.py         FastAPI app: market-data routes, AI routes, AIS routes, /ws/quotes,
                    static serving of dist/ (or the source tree in development)
  ai_gateway.py     FreeLLMAPI client with model discovery and failover
  providers/        Market-data providers and the failover manager
                    (yahoo, nasdaq, twelvedata, massive, finnhub, stooq; ais for vessels)
  research/         Quantitative research engine, mounted at /api/research
                    (history, strategy runs, validation, Monte Carlo, regimes, stress, sensitivity)
```

`backend` is a package with relative imports (`from .providers.manager import ...`). Run it as a module from the repository root: `python -m uvicorn backend.server:app` or `python -m backend.server`. `server.py` treats its parent's parent as the repository root, which is where it finds `dist/` and the HTML entries.

### API surface

| Route | Used by |
| --- | --- |
| `GET /api/chart`, `/api/summary`, `/api/symbols` | `services/market-data.js` |
| `GET /api/health`, `/api/providers` | health checks, terminal status |
| `GET /api/research/*` | `features/backtesting/data.js` (history), `features/research-validation` |
| `GET /api/ai/status`, `/api/ai/models`, `POST /api/ai/analyze` | `features/terminal/ai-analysis.js` |
| `GET /api/ais/status`, `/api/ais/positions` | `features/maritime` |
| `WS /ws/quotes` | live quotes in the terminal |

Every market-data response carries its provider and freshness (`live`, `delayed`, `cached`, `stale`, `end-of-day`). When no provider can serve a request, the API returns an error with each provider's reason; it never fills in illustrative prices. See `MARKET_DATA_ARCHITECTURE.md`.

## Running

| Command | What it does |
| --- | --- |
| `npm run backend` | Backend on 127.0.0.1:4185 |
| `npm run dev` | Vite on 127.0.0.1:4173, proxying `/api` and `/ws` to `STOCKSAI_API_URL` (default the backend above) |
| `npm run build` then `npm start` | Production build served by the backend on 4185 |
| `npm run stocksAI` / `stocksAI:dev` | Windows one-step launcher (`scripts/start.ps1`) |

## Testing

| Command | Covers |
| --- | --- |
| `npm test` | `tests/unit/*.test.js`: lib/ and services/ logic |
| `npm run test:py` | `tests/backend/test_*.py`: providers, failover, research engine, AI gateway (no network) |
| `node tests/e2e/app.e2e.mjs` | Terminal in a browser (needs backend + dev server) |
| `node tests/e2e/backtest.e2e.mjs` | Backtesting terminal scenarios and accounting checks |
| `node tests/e2e/recovery.e2e.mjs` | Provider outage then recovery; starts its own servers on 4187/4175 |
| `npm run smoke:live` | Live provider checks (network) |

Fixtures live in `tests/fixtures/`; the `make_*_fixture.py` scripts there regenerate them.

## Adding code

- **New page:** add `<name>.html` at the root, `src/features/<name>/main.js`, the entry in `vite.config.js` `build.rollupOptions.input`, a route in `backend/server.py` and a rewrite in `vercel.json`.
- **New calculation:** put it in `src/lib/` with a unit test in `tests/unit/`.
- **New market-data call:** add a function to `src/services/market-data.js` rather than calling `fetch` from a page.
- **New provider:** add a module in `backend/providers/`, register it in `manager.py`, document its key in `.env.example`, and add tests in `tests/backend/test_providers.py`.
- **New research analysis:** add a module in `backend/research/` and a route in `research/api.py`.
- **New environment variable:** read it in the backend only (never ship keys to the browser) and list it in `.env.example`.
