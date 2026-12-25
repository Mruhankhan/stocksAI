# StocksAI — Market Data Architecture

Status: **implemented and verified** (backend engine + WebSocket live feed + honest labeling).

---

## 1. What was broken and why

The terminal showed `Market data could not be loaded. / Market data unavailable (502)`.

**Root cause chain:**

1. `vite.config.js` proxies `/api/*` → `http://127.0.0.1:4185`.
2. The FastAPI backend (`python -m backend.server`) was **not running on 4185** (default `PORT` was 4173, colliding with the Vite dev server).
3. When the proxy target refuses the connection, **Vite itself returns `502 Bad Gateway`** — that is the literal "Market data unavailable (502)" string produced by `frontend/services/market-data.js` when `response.ok` is false.
4. Additionally, with no API keys configured, the only provider was Yahoo Finance, which rate-limits hard (HTTP 429) under polling; earlier code translated any upstream failure into a bare 502 with no retry, no failover, and (in an earlier patch) fabricated "illustrative" prices — which masked the failure instead of fixing it.

**Fixes applied:**

- Backend defaults clarified: dev backend on **4185** (`PORT=4185`), Vite on 4173; `scripts/start.ps1` (formerly `run-app.bat`) launches the FastAPI backend with the right port.
- Unified provider engine with failover, retries, circuit breakers, request deduplication, caching and stale-serving (details below).
- Live WebSocket quote feed (`/ws/quotes`) with heartbeat + auto-reconnect.
- **All synthetic-price generation removed from the market path.** Every candle and quote shown is real provider data; when everything fails the UI shows an explicit error + retry (never fake candles).

---

## 2. Providers

| Provider | Role | Key | Free-tier limits | Intervals | Sessions | Real-time? |
|---|---|---|---|---|---|---|
| **Twelve Data** | Primary historical + quotes (when key set) | `TWELVEDATA_API_KEY` | 8 credits/min, 800/day (1 credit per symbol/request) | 1m,5m,15m,30m,1h,1D,1W,1M — **10m aggregated from 5m** | Regular only (extended hours need Pro) | Yes (US equities); WS available |
| **Massive** (formerly Polygon.io) | Secondary historical (when key set) | `MASSIVE_API_KEY` | 5 REST req/min, 2y history, EOD/15-min delayed | 1,5,**10**,15,30,60 × minute/hour + day/week/month (all native) | Regular | **No — always labeled delayed** |
| **Finnhub** | Real-time quotes + **live WebSocket trades** (free); historical candles are **paid** | `FINNHUB_API_KEY` | 60 calls/min | `/stock/candle` 403s on free tier → capability auto-blocked after first 403 | Regular | **Yes** — `/quote` + `wss://ws.finnhub.io` trades |
| **Yahoo Finance** | Keyless default historical + quotes (query1 → query2 host fallback) | none | unofficial; ~1k req/hr, 429 on abuse | 1m,5m,15m,30m,1h(60m),1D,1W,1M (10m/4h aggregated) | **Pre + regular + post** (`includePrePost`) | Delayed/unofficial — labeled |
| **Nasdaq** (`api.nasdaq.com`) | Keyless second source for daily/weekly/monthly candles and quotes | none | unofficial; needs `assetclass=stocks` or `etf` and Origin/Referer headers; windows over ~5y error | 1D (1W/1M aggregated by calendar); intraday has no OHLC, so unsupported | Regular | Delayed — labeled |
| **Stooq** | Optional daily fallback | `STOOQ_API_KEY` | keys are now issued via a CAPTCHA; without one Stooq serves a JS proof-of-work page, so it is skipped | 1D,1W,1M | Regular (EOD) | No — labeled delayed |

### Failover chain

```
candles:  twelvedata → massive → finnhub → yahoo → nasdaq(1D/1W/1M) → stooq(1D/1W/1M, key only)
quotes:   finnhub    → twelvedata → yahoo → nasdaq → (chart-derived summary, labeled delayed)
live WS:  finnhub WS → twelvedata WS → engine polling (5s, delayed)
```

Only providers with configured keys enter the chain (Yahoo and Nasdaq are keyless and always on; Stooq needs `STOOQ_API_KEY`). Cboe's public CDN was evaluated and rejected (Cloudflare 307 challenge). A provider whose key is missing is skipped instantly; Finnhub is dropped from the *candle* chain permanently after the first 403 (free plan) but keeps serving live quotes.

---

## 3. Engine guarantees (`backend/providers/manager.py`)

1. **Real data only.** No module in the market path generates prices. If every provider fails: serve the last cached **real** payload with `meta.stale = true, meta.status = "STALE"`, or fail with a 502 whose `detail` lists each provider's failure.
2. **Caching + dedup.** Per `(symbol, interval)` TTL cache (1m:10s, 5m:20s, 10–30m:40s, 1h:90s, 1D+:900s). Concurrent identical requests share one in-flight fetch.
3. **Retries with backoff.** Each provider retries up to 3 attempts with exponential backoff + jitter on 429/5xx/timeouts; 401/403/451 are non-retryable.
4. **Circuit breaker.** 3 consecutive failures open the provider for 120s (half-open retry after). Skipped providers appear in the failure list.
5. **Stale detection.** During an active US session, candles older than `max(3×interval, 15min)` are flagged `stale: true`. On closed sessions, up to 6 days of age is acceptable.
6. **Honest metadata on every response** (`providerMeta`): `provider`, `status` (OK/CACHED/STALE), `cached`, `stale`, `delayed`, `attempts`, `fetchedAt`, `sourceTime`, `capabilities`.
7. **Honest errors.** `not_found` and `unsupported` errors describe the request, not the provider's health, and never trip the circuit breaker. If every provider says the symbol does not exist → **404**; if the interval is unsupported everywhere → **422**; otherwise **502** with each provider's reason. HTML/challenge pages and redirects are classified as `blocked`. A response for a different symbol than requested is rejected — data is never substituted across symbols.
8. **Timestamp alignment.** Every daily bar is stamped at 09:30 America/New_York on its trading date (DST-aware), whatever the provider's convention, so providers can be mixed and compared. Weekly/monthly bars are built by ISO week / calendar month.
9. **Freshness label** on every chart (`meta.freshness`): `live`, `delayed`, `cached`, `stale` or `end-of-day`. The terminal badge shows LIVE only when a provider explicitly reports real-time data.
10. **Proxy-aware HTTP.** All aiohttp sessions use `trust_env=True` so `HTTPS_PROXY` is honoured (without it every provider looked "unreachable" behind a proxy). Chart requests have a 25s overall deadline; quotes are cached for 15s and de-duplicated.
11. **Status leaks no secrets.** `/api/health` and `/api/providers` report boolean `configured` flags only.

---

## 4. Live feed

- **Backend** `ws://…/ws/quotes` (`backend/server.py: QuoteHub`):
  - Upstream priority: Finnhub WS trades → Twelve Data WS quotes → **engine polling every 5s** (no-key mode; still real data, marked delayed).
  - Heartbeat: server pings clients every 15s; upstream silence > 60s triggers reconnect with exponential backoff (1s → 30s max).
  - Normalized message: `{type:"quote", symbol, price, volume, time, provider, realtime, delayed}` plus `{type:"status"}` and `{type:"ping"}`.
- **Frontend** (`frontend/terminal/main.js: LiveFeed`):
  - Subscribes to the active symbol + full watchlist; dynamic re-subscribe on symbol change.
  - Auto-reconnect with exponential backoff; watchdog forces reconnect if the server goes silent 45s.
  - Quotes update the **last candle in place** (extend high/low, roll into a new bucket on interval boundary), the quote header, watchlist rows, and trigger **price alerts** — the chart updates without a page refresh.
  - Footer badge (`#data-provider`) always shows the true state: `LIVE · provider` / `DELAYED · provider` / `STALE · provider`.

---

## 5. Connected features (single data engine)

| Feature | Source of truth | Notes |
|---|---|---|
| Charts (all intervals) | `ProviderManager.chart` → `/api/chart` | Yahoo-shape envelope preserved; 10m aggregated server-side |
| Indicators (EMA9/21, VWAP) | `frontend/lib/chart-math.js` on the same candles | Recomputed on every live tick render |
| Quote header / OHLCV | `/api/summary` (finnhub→twelvedata→chart-derived) | `delayed`/`realtime` flagged |
| Watchlist | Same WS quotes + `/api/summary` bootstrap | Rows update live |
| **Price alerts** | Checked on every WS quote + 15s poll | Trigger while the terminal is open |
| Replay | `state.fullCandles` (same engine data) | Live ticks paused during replay |
| Comparison | Second `fetchMarketChart` via same engine | Normalized overlay |
| AI analysis | `state.candles` (same candles) | Local engine + optional FreeLLMAPI |
| Backtesting | `state.fullCandles` (same candles) | Runs on real data only |
| Order-flow panels | OHLCV-derived **estimates only** | `/api/providers` reports `orderFlow.level2=false, aggressor=false` |

---

## 6. Configuration

Copy `.env.example` → `.env` and set any keys you have (all optional):

```
TWELVEDATA_API_KEY=…   # primary historical
MASSIVE_API_KEY=…      # secondary historical (delayed)
FINNHUB_API_KEY=…      # real-time quotes + live WS trades
STOOQ_API_KEY=…        # optional daily fallback
AISSTREAM_API_KEY=…    # optional maritime AIS layer
FINIMPULSE_TOKEN=…     # optional summary enrichment
FREELLMAPI_API_KEY=…   # optional AI models
```

`.gitignore` already excludes `.env`. Keys are never logged, never returned by status endpoints, and never committed.

### Running

```powershell
# Terminal 1 — backend (dev port 4185)
npm run backend                           # or: $env:PORT=4185; python -m backend.server  /  npm run stocksAI

# Terminal 2 — frontend
npm run dev                               # http://localhost:4173/terminal.html
```

Production: `npm run build` then `python -m backend.server` (serves `dist/` on 4173).

---

## 7. Entitlement / licensing limits (cannot be bypassed)

- **Finnhub historical candles** require a paid plan — free keys get quotes + live trades only. The engine detects the 403 once and reroutes candle history to other providers automatically.
- **Twelve Data extended (pre/post) hours** require the Pro plan; free keys serve regular-session bars only.
- **Massive free tier** is end-of-day/15-min delayed; its data is always labeled `delayed`.
- **Level 2 / aggressor-tagged order flow** is not entitled on any configured provider. Order-flow panels show clearly-labeled OHLCV estimates; `/api/providers.orderFlow` states this explicitly.
- **AIS ship positions** require `AISSTREAM_API_KEY`; `/api/ais/positions` returns **501** without a key instead of fabricating traffic.

## 8. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `Market data unavailable (502)` on every request | Backend not running on 4185 (Vite proxy upstream down) | Start backend: `$env:PORT=4185; python -m backend.server` |
| 502 with "unavailable from all configured providers: yahoo (…)" | Yahoo and Nasdaq both failing (network/429) | Add a provider key to `.env`; engine then fails over automatically |
| Footer shows `STALE · yahoo` | All providers down; cached real candles served | Check network; badge flips back when providers recover |
| No live ticks (quiet market closed) | US session closed; WS falls back to polling | Normal — see session label in header |
| `finnhub candles 403` in provider failures | Free Finnhub key | Expected; candles come from yahoo/td/massive |
| Terminal stuck on `CONNECTING`, WS upgrade returns 404 | `websockets` package missing, so uvicorn rejects WebSocket upgrades | `pip install -r requirements.txt` (adds `websockets`) |
| Every provider "unreachable" behind a corporate/agent proxy | aiohttp ignored `HTTPS_PROXY` | Fixed (`trust_env=True`); make sure the proxy env vars are set |
| `UNAVAILABLE · backend` badge | Frontend cannot reach `/api` | Start the backend (`npm run backend`) |
| 404 `symbol not found` | Every provider reports the symbol unknown | Check the ticker (BRK.B, not BRKB) |
| Watchlist rows show `—` | Summary feed cold-start ordering | They populate as WS/polling quotes arrive |

---

## 9. Verification performed

- `python -m unittest discover -s tests -p "test_*.py"` → **53 tests OK** (failover order, breaker open/reset/skip, stale serving, no-synthetic check, aggregation invariants, status shape, AIS cache, session boundaries).
- `npm test` → **69 tests OK**.
- ASGI smoke: `/api/health` 200; `/api/chart AAPL 1m` → 790 real candles; `10m` → 444 aggregated; `/api/summary` real price; `/api/providers` honest order-flow note; `/api/ais/positions` → 501 without key.
- Browser verification (AAPL/NVDA/MSFT/TSLA × all intervals, console + network, failure simulation) — see final section of the commit message / session log.

### Verification after the recovery

- Python unit tests: 157 ran, OK (1 skipped), including `tests/backend/test_recovery.py` (hermetic provider, alignment, freshness, breaker and research tests).
- `npm test`: 73 pass. `npm run build`: OK.
- `npm run smoke:live` (`scripts/utilities/live_smoke.py`): 12/12 live checks against real providers with no keys configured.
- Browser E2E (`tests/e2e/app.e2e.mjs`): 14/14 in Vite dev mode and against the production build. The terminal shows real SPY candles, the overview loads 8/8 quotes, `/ws/quotes` connects, unknown symbols show "not found", and the portfolio loads SPY/QQQ/GLD.
