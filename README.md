# StocksAI Market Intelligence

A cinematic market-intelligence homepage, a professional charting terminal and a quantitative backtesting terminal for US stocks. The homepage introduces the product with a Three.js market scene; the terminal adds real provider data, six timeframes, indicators, drawings, replay, watchlists, local alerts and optional AI analysis; the backtesting terminal runs rule-based strategies on real adjusted history.

**New to the codebase? Start with [`MASTER_KEY.md`](MASTER_KEY.md)** — the
single master file explaining the whole project — or
[`START_HERE.md`](START_HERE.md), the quick orientation map.

Deeper documentation:

- [`docs/PROJECT_DIRECTORY_GUIDE.md`](docs/PROJECT_DIRECTORY_GUIDE.md) — what every folder is for
- [`docs/FILE_REFERENCE.md`](docs/FILE_REFERENCE.md) — what every source file does
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — how frontend, backend, market data, AI and the quant engines communicate
- [`docs/architecture/PROJECT_STRUCTURE.md`](docs/architecture/PROJECT_STRUCTURE.md) — structural policy and import aliases


Open **Terminal → Instrument** for Overview, News, Fundamentals and Events.
The header's news icon opens a separate reader for the selected symbol, markets,
watchlist and economic calendar. The default local experience needs no API keys.
See [instrument coverage and source permissions](docs/architecture/INSTRUMENT_INTELLIGENCE.md)
for supported datasets, optional configuration and live checks.


## Run locally

Requirements: Node.js 20.18+ (Vite 8 requires 20.19+ or 22.12+) and Python 3.12+.
Install the application dependencies:

```bash
npm install
python -m pip install -r requirements.txt
```

Start the FastAPI backend on port 4185:

```bash
npm run backend      # python -m uvicorn backend.server:app --host 127.0.0.1 --port 4185
```

Start the frontend in another terminal:

```bash
npm run dev
```

Open `http://localhost:4173` for the homepage or `http://localhost:4173/terminal.html` for the trading terminal. Vite proxies `/api` and the `/ws` live-quote WebSocket to the backend on port 4185. The WebSocket needs the `websockets` package from `requirements.txt`. If port 4173 is already occupied, Vite selects the next available port and prints it in the terminal.

## Production

To deploy on Vercel or another host, see `docs/deployment/DEPLOYMENT.md`. A frontend-only deployment has no market data.

```bash
npm run build
python -m backend.server
```

The Python server serves `dist/` when a build exists (`npm start` runs the same command). Open `http://localhost:4185` and `http://localhost:4185/terminal.html`. Build again after frontend changes.

On Windows, `npm run stocksAI` builds and serves the app in one step and opens the browser (`scripts/start.ps1`; `scripts/start.bat` does the same from Explorer). `npm run stocksAI:dev` starts the backend in its own window and the Vite dev server with hot reload instead. Pass `-FinImpulseToken <token>`, `-Port <n>` or `-NoBrowser` to the script for those options.

## Features

- Lazy-loaded Three.js cinematic scene with reduced-motion and WebGL fallbacks.
- Quantitative backtesting engine (`frontend/lib/quant/`): rules engine with next-open execution, intrabar protective stop-loss and take-profit fills (conservative stop-before-target ordering, no same-candle re-entry), fees, slippage, position sizing, an equity ledger, and verified metrics (CAGR, Sharpe, Sortino, drawdown, VaR/CVaR, profit factor, expectancy, losing streaks). The reference EMA-crossover engine (`frontend/lib/quant/ema-crossover.js`) is kept in exact numeric parity with the Python research engine.
- Backtesting terminal (`/backtest.html`, opened by the terminal's Backtest button): rule-based strategy builder, historical explorer, backtests on real adjusted history with explicit execution assumptions, candle-by-candle replay trading, analytics, risk, optimisation with out-of-sample validation and walk-forward, and a simulated paper account. See `docs/architecture/BACKTEST_TERMINAL.md`.
- Six timeframes: 1m, 5m, 10m, 15m, 30m, and 1H.
- High-DPI candlesticks, volume, crosshair, cursor-centered zoom, panning, and keyboard chart controls.
- EMA 9, EMA 21, VWAP, normalized comparison, and price padding.
- Saved price levels, vertical markers, zones, trend lines, and text annotations.
- Historical replay with play, pause, forward/back steps, speed, and timeline controls.
- Watchlist quotes, local price alerts, and responsive/collapsible panels.
- Deterministic technical analysis from the actual displayed candles.
- Optional FreeLLMAPI model discovery, structured analysis, and routed-model/fallback metadata.

Market data comes from Yahoo Finance and Nasdaq (keyless) plus optional keyed providers through the local Python backend, with optional FinImpulse summary enrichment. Do not treat polling or delayed provider data as a licensed real-time feed.

## Market data without API keys

The terminal, overview and portfolio load **real** market data with no API key: Yahoo Finance first, then Nasdaq (daily/weekly/monthly) — plus Twelve Data, Massive and Finnhub when their keys are set, and Stooq when `STOOQ_API_KEY` is set. Every response is labelled `live`, `delayed`, `cached`, `stale` or `end-of-day`. When no provider can serve a symbol, the terminal says so (`UNAVAILABLE`, 404 for unknown symbols, 502 with per-provider reasons otherwise) — **it never substitutes illustrative or another symbol's prices**. Only the cinematic homepage scenes use illustrative data, and they are labelled as such. See `docs/architecture/MARKET_DATA_ARCHITECTURE.md`.

## Optional FreeLLMAPI provider

Copy `.env.example` to `.env` and set `FREELLMAPI_API_KEY` using the unified key from your local FreeLLMAPI dashboard. See `docs/integrations/FREELLMAPI_INTEGRATION.md` for endpoints and routing modes. No API key is required for charts or local technical analysis.

## Tests

```bash
npm test                 # JavaScript unit tests
npm run test:py          # Python unit tests (hermetic, no network)
npm run build
npm run smoke:live       # live checks against real providers (needs network + running backend)
node tests/e2e/app.e2e.mjs   # browser E2E (needs backend + `npm run dev`; set PLAYWRIGHT_CHROMIUM if needed)
node tests/e2e/backtest.e2e.mjs   # backtesting terminal: 20 browser scenarios + accounting checks
node tests/e2e/recovery.e2e.mjs   # provider outage -> error state, then recovery on retry (starts its own servers)
```

The browser tests use Playwright (`E2E_BASE` sets the app URL, default `http://127.0.0.1:4173`). Screenshots go to `captures/`, which is not committed.

The JavaScript tests cover candle aggregation, EMA/VWAP calculations, technical snapshots, and the backtesting engine: deterministic entries and exits at the next open, intrabar stop-loss/take-profit fills (including gaps, same-candle protective exits, and stop-before-target ordering), fee and slippage accounting, position sizing, equity identities, end-of-data liquidation, input validation, wrapper compatibility with the homepage contracts, and hand-computed performance metrics. Python tests cover the market-data providers and failover chain, symbol normalisation, timestamp alignment, freshness labels, the quantitative research engine (`docs/architecture/RESEARCH_ENGINE.md`), structured AI responses, credential-safe status, and input validation. `scripts/qa/browser-check.mjs` is an older Puppeteer screenshot check that drives an installed Chrome (`CHROME_PATH`).

## Multi-LLM predictor

`scripts/utilities/multi_llm_stock_predictor.py` captures a chart screenshot every 15 minutes during regular US market hours, sends the same image concurrently to OpenAI and Gemini, then prints a strict 8-point consensus decision.

Set API keys:

```powershell
$env:OPENAI_API_KEY = "YOUR_OPENAI_API_KEY"
$env:GEMINI_API_KEY = "YOUR_GEMINI_API_KEY"
```

Test the consensus pipeline without API calls:

```powershell
python scripts/utilities/multi_llm_stock_predictor.py --once --mock --input-image .\captures\sample-chart.png
```

Capture the active screen every 15 minutes during market hours:

```powershell
python scripts/utilities/multi_llm_stock_predictor.py --symbol AAPL
```

Capture a cropped chart window:

```powershell
python scripts/utilities/multi_llm_stock_predictor.py --symbol AAPL --region 100,80,1400,850
```

Capture a local chart URL with Playwright:

```powershell
python scripts/utilities/multi_llm_stock_predictor.py --symbol AAPL --chart-url http://localhost:4173 --playwright-selector .chart-panel --playwright-timeframes 1m,5m,30m
```

Use `--once` for a single cycle. Use `--include-after-hours` if you want the loop to ignore the regular 9:30 AM-4:00 PM Eastern market window. The script only prints analysis and consensus labels; it does not place broker orders.
