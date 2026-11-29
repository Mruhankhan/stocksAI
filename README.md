# StocksAI Market Intelligence

A cinematic market-intelligence homepage and a professional charting terminal for US stocks. Explore a Three.js market scene, test actual chart interactions in Market Lab, then move into the full terminal with Yahoo Finance data, six timeframes, indicators, drawings, replay, watchlists, local alerts, and optional AI analysis.

## Run locally

Requirements: Node.js 20.18+ (Vite 8 requires 20.19+ or 22.12+) and Python 3.12+.

Install the application dependencies:

```bash
npm install
python -m pip install -r requirements.txt
```

Start the FastAPI backend on port 4185:

```bash
python -c "import os,uvicorn; os.environ['PORT']='4185'; import server; uvicorn.run(server.app,host='127.0.0.1',port=4185)"
```

Start the frontend in another terminal:

```bash
npm run dev
```

Open `http://localhost:4173` for the homepage or `http://localhost:4173/terminal.html` for the trading terminal. Vite proxies `/api` to the backend on port 4185. If port 4173 is already occupied, Vite selects the next available port and prints it in the terminal.

## Production

```bash
npm run build
python server.py
```

The Python server serves `dist/` when a build exists. Open `http://localhost:4173` and `http://localhost:4173/terminal.html`. Build again after frontend changes.

## Features

- Lazy-loaded Three.js cinematic scene with reduced-motion and WebGL fallbacks.
- Interactive Market Lab with clearly labeled illustrative data and optional provider data.
- Six timeframes: 1m, 5m, 10m, 15m, 30m, and 1H.
- High-DPI candlesticks, volume, crosshair, cursor-centered zoom, panning, and keyboard chart controls.
- EMA 9, EMA 21, VWAP, normalized comparison, and price padding.
- Saved price levels, vertical markers, zones, trend lines, and text annotations.
- Historical replay with play, pause, forward/back steps, speed, and timeline controls.
- Watchlist quotes, local price alerts, and responsive/collapsible panels.
- Deterministic technical analysis from the actual displayed candles.
- Optional FreeLLMAPI model discovery, structured analysis, and routed-model/fallback metadata.

Market data comes from Yahoo Finance through the local Python backend, with optional FinImpulse summary enrichment. Do not treat polling or delayed provider data as a licensed real-time feed. Market Lab defaults to deterministic illustrative data and labels it explicitly.

## Optional FreeLLMAPI provider

Copy `.env.example` to `.env` and set `FREELLMAPI_API_KEY` using the unified key from your local FreeLLMAPI dashboard. See `docs/FREELLMAPI_INTEGRATION.md` for verified endpoints, routing modes, testing, and the optional separate Claude launcher. No API key is required for charts or local technical analysis.

## Tests

```bash
npm test
python -m unittest discover -s tests -p "test_*.py"
npm run build
```

The JavaScript tests cover candle aggregation, EMA/VWAP calculations, reproducible illustrative data, and technical snapshots. Python tests cover structured AI responses, credential-safe status, and input validation. Browser verification uses the local Puppeteer development dependency and an installed Chrome browser.

## Multi-LLM predictor

`multi_llm_stock_predictor.py` captures a chart screenshot every 15 minutes during regular US market hours, sends the same image concurrently to OpenAI, Gemini, and Anthropic vision models, then prints a strict 8-point consensus decision.

Install:

```powershell
python -m pip install -r requirements-predictor.txt
python -m playwright install chromium
```

Set API keys:

```powershell
$env:OPENAI_API_KEY = "YOUR_OPENAI_API_KEY"
$env:GEMINI_API_KEY = "YOUR_GEMINI_API_KEY"
$env:ANTHROPIC_API_KEY = "YOUR_ANTHROPIC_API_KEY"
```

Test the consensus pipeline without API calls:

```powershell
python .\multi_llm_stock_predictor.py --once --mock --input-image .\captures\sample-chart.png
```

Capture the active screen every 15 minutes during market hours:

```powershell
python .\multi_llm_stock_predictor.py --symbol AAPL
```

Capture a cropped chart window:

```powershell
python .\multi_llm_stock_predictor.py --symbol AAPL --region 100,80,1400,850
```

Capture a local chart URL with Playwright:

```powershell
python .\multi_llm_stock_predictor.py --symbol AAPL --chart-url http://localhost:4173 --playwright-selector .chart-panel --playwright-timeframes 1m,5m,30m
```

Use `--once` for a single cycle. Use `--include-after-hours` if you want the loop to ignore the regular 9:30 AM-4:00 PM Eastern market window. The script only prints analysis and consensus labels; it does not place broker orders.
