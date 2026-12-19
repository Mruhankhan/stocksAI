# Deploying StocksAI

StocksAI has two parts:

- **Frontend**: a Vite build of static HTML, JS and CSS.
- **Backend**: a Python FastAPI app (`backend/server.py`) that serves `/api/*` and
  the `/ws/quotes` WebSocket.

The frontend has **no market data of its own**. If only the frontend is
deployed, every chart shows "The StocksAI market-data API is not reachable
from this site". Before this fix the message read "Market data unavailable
(404)".

## Vercel

`vercel.json` and `api/index.py` deploy both parts from one project.

- `npm run build` produces `dist/`, which Vercel serves as static files.
- `api/index.py` imports the FastAPI `app` from the `backend` package and runs as a Python Vercel
  Function (dependencies come from `requirements.txt`).
- Every `/api/*` request is rewritten to that function. FastAPI routes on the
  original path, so the API is the same as when it runs locally.
- `/terminal`, `/backtest`, `/portfolio` and `/maritime` are rewritten to their HTML pages.

**Project settings.** Keep the framework preset as Vite (or "Other"). The build
command and output directory come from `vercel.json`. Optional API keys
(`TWELVEDATA_API_KEY`, `FINNHUB_API_KEY`, `MASSIVE_API_KEY`, `STOOQ_API_KEY`)
go under Settings → Environment Variables. None is required.

**Branches.** Vercel builds production from the production branch (normally
`main`). Other branches get preview URLs. The Vercel config takes effect on
the production URL only after it is merged into that branch.

### Differences from a local run

| Feature | Local / long-running server | Vercel |
|---|---|---|
| Live quotes | WebSocket `/ws/quotes`, pushes every 5s | Vercel Functions cannot hold WebSockets. The terminal detects this after two failed opens and **polls `/api/summary` every 15s** instead. The quotes are the same real, delayed data. |
| Caches, circuit breakers | Shared by all requests | Kept per function instance, and lost when the instance is recycled |
| Research experiment store (`/api/research/experiments`, `/reproduce`) | In memory for the process lifetime | In memory per instance. A record may not be found by a later request that lands on another instance. Rerunning the experiment request is deterministic. |
| Request time limit | none | `maxDuration: 60` s (in `vercel.json`). Long research experiments can exceed this. |

### Provider access from cloud IPs

Yahoo Finance and Nasdaq are unofficial keyless endpoints. Both sometimes
rate-limit or block data-centre IP ranges. Vercel runs on AWS, and the backend
was not tested from Vercel's network. If `/api/health` works but charts return
502 with `yahoo ... 429` or `blocked`, add a keyed provider; Twelve Data has a
free tier. The 502 detail lists each provider's reason.

### Checking a deployment

```
https://<your-app>.vercel.app/api/health                          → 200 JSON
https://<your-app>.vercel.app/api/summary?symbol=AAPL             → 200 with result.current_price
https://<your-app>.vercel.app/api/chart?symbol=AAPL&interval=1D   → 200 with chart.result[0]
```

A 404 HTML page on these URLs means the Python function was not deployed.
Check that `vercel.json` and `api/index.py` are on the deployed branch.

## Long-running server (Render, Fly.io, Railway, a VPS)

Run `pip install -r requirements.txt && npm ci && npm run build`, then start
`python -m uvicorn backend.server:app --host 0.0.0.0 --port $PORT`. The server serves
`dist/` and the API together, and WebSocket live quotes work.

## How this was verified (locally, not on Vercel)

- **API without WebSocket:** `api/index.py` served behind a wrapper that
  refuses every WebSocket upgrade, as a Vercel function does. In a mobile-size
  browser:
  - The terminal loaded AAPL candles and the price.
  - The overview showed delayed quotes, and the badge read `DELAYED · yahoo`.
  - The footer said "Streaming is not available on this host; quotes refresh
    every 15s".
- **Static files only, no API:** the terminal showed the "API is not
  reachable" message instead of a bare 404.
