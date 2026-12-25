# StocksAI — Development Handoff

Status as of 2026-12-05, branch `claude/cool-carson-t6o77t`.
Read with `docs/handoffs/PROJECT_RECOVERY_AUDIT.md` (root causes),
`docs/architecture/MARKET_DATA_ARCHITECTURE.md` (providers) and `docs/architecture/RESEARCH_ENGINE.md`
(quantitative engine).

## 0. Repository layout (restructured 2026-12-05)

The repository was reorganised on this date. **Start with
`docs/architecture/PROJECT_STRUCTURE.md`**: it gives the folder layout, the
dependency rules between layers and the `#app`, `#components`, `#lib`,
`#services`, `#styles` import aliases. In short:

- Frontend: `src/app/shell` (page chrome), `src/components` (charts, icons),
  `src/lib` (pure logic, incl. the `quant/` backtesting engine),
  `src/services/market-data.js` (the only market-data API client),
  `src/styles`, and one folder per page in `src/features/`.
- Backend: the `backend/` package (`server.py`, `ai_gateway.py`,
  `providers/`, `research/`); run it with `python -m uvicorn backend.server:app`.
- Tests: `tests/unit` (JS), `tests/backend` (Python), `tests/e2e` (browser),
  `tests/fixtures`.
- Launchers: `scripts/start.ps1` and `scripts/start.bat` replace `run-app.bat`
  and `start-server.ps1`.
- Removed after checking nothing reached them: the old `src/home` prototype
  (Market Lab), `src/scene`, `src/charts/MarketChart.js`, unused cinematic
  scene components, root `app.js` and `styles.css`, `styles/home.css`, the
  `LEFT/` folder (its notes are in `docs/handoffs/archive/`) and the tracked
  PowerShell output logs.

Documents written before this date (the archive and
`PROJECT_RECOVERY_AUDIT.md`) use the old paths.

## 1. What was done

**Market data (the 502 / CONNECTING / 0-of-8 / portfolio failures)**

- `backend/providers/base.py`: proxy-aware sessions (`trust_env=True`), symbol
  normalisation (`BRK-B`/`brk.b` → `BRK.B`), error kinds (`not_found` and
  `unsupported` never trip the circuit breaker), detection of HTML challenge
  pages, DST-aware daily timestamp alignment (09:30 New York), and calendar
  aggregation by ISO week and month.
- `backend/providers/yahoo.py`: rewritten. It falls back from query1 to query2, rejects
  data for the wrong symbol, offers a lightweight `quote()`, computes a correct
  previous close, and returns 5 years of daily history.
- `backend/providers/nasdaq.py` (new): a keyless second source for daily candles and
  quotes.
- `backend/providers/stooq.py`: used only when `STOOQ_API_KEY` is set, because Stooq
  now serves a proof-of-work page without one.
- `backend/providers/manager.py`: rewritten.
  - Candle chain: keyed providers → yahoo → nasdaq → stooq. Quote chain: keyed
    providers → yahoo → nasdaq → a summary derived from the chart.
  - Responds 404 when no provider knows the symbol, 422 when the request is
    unsupported, and 502 with each provider's reason otherwise.
  - Labels freshness, has a 25 s chart deadline, caches and de-duplicates
    quotes, and shields in-flight requests from client cancellation.
- `requirements.txt` adds `websockets`. Without it uvicorn rejected every
  `/ws/quotes` upgrade, which left the terminal stuck on CONNECTING.
  `vite.config.js` proxies `/ws`.
- `backend/server.py`: serves the production build correctly (an `is_file` bug), keeps
  the symbol list with a TTL, and prefers `dist/` for app routes.
- Frontend (`src/services/market-data.js`, `src/features/terminal/main.js`,
  `src/features/portfolio/main.js`):
  - Separates "backend unreachable" from "provider failed" and "symbol not
    found".
  - Shows honest LIVE/DELAYED/END-OF-DAY/UNAVAILABLE badges.
  - The overview loads quotes in parallel.

**Quantitative research engine** (backend only, `backend/research/`; engine 1.1.0)

- Fixed kurtosis/skewness, walk-forward indicator warm-up, the fold cap (now
  applied before evaluation), break-even cost, and reproducible result hashes
  (dividend back-adjustment and number canonicalisation).
- Added `backend/research/evidence.py`, a conservative evidence label. It never
  reports a proven edge.
- Added Nasdaq as a fallback history source. Its data is unadjusted and
  flagged as such.

**Tooling**: `npm run backend`, `npm run test:py`, `npm run smoke:live`,
`tests/e2e/app.e2e.mjs`.

## 2. How to run

Hosting (Vercel or a long-running server): see `docs/deployment/DEPLOYMENT.md`.


```bash
npm install
python -m pip install -r requirements.txt
npm run backend          # FastAPI on 127.0.0.1:4185
npm run dev              # Vite on 4173, proxies /api and /ws
# production: npm run build && python -m backend.server
```

No API key is needed. Optional keys go in `.env` (see `.env.example`):
`TWELVEDATA_API_KEY`, `MASSIVE_API_KEY`, `FINNHUB_API_KEY`, `STOOQ_API_KEY`,
`AISSTREAM_API_KEY`, `FREELLMAPI_API_KEY`.

Outbound hosts the backend needs without keys: `query1.finance.yahoo.com`,
`query2.finance.yahoo.com` and `api.nasdaq.com`.

## 3. API contracts

Market data (`backend/server.py`, `backend/providers/manager.py`):

| Endpoint | Returns | Errors |
|---|---|---|
| `GET /api/chart?symbol=&interval=` (1m,5m,10m,15m,30m,1h,4h,1D,1W,1M) | `{chart: {result: [Yahoo-compatible chart], error}, providerMeta}` | 404 unknown symbol, 422 unsupported interval, 502 every provider failed (the detail lists each reason) |
| `GET /api/summary?symbol=` | `{result: {symbol, current_price, previous_close, regular_market_*, currency, market_state, ...}, providerMeta}` | 404 / 502 |
| `GET /api/symbols` | Symbol directory (cached for 12 h) | |
| `GET /api/health`, `GET /api/providers` | Provider chain, breakers, and `configured` booleans (never keys) | |
| `WS /ws/quotes` | Subscribe/unsubscribe protocol. Pushes quotes and status (`live`, `degraded`, `reconnecting`) | |
| `GET /api/ais/positions` | 501 without `AISSTREAM_API_KEY` (no fabricated ships) | |

`providerMeta` contains:

- Source: `provider`, `symbol`, `interval`, `sourceInterval`, `aggregated`,
  `bars`, `capabilities`
- Status: `status` (OK, CACHED or STALE), `freshness` (live, delayed, cached,
  stale or end-of-day), `cached`, `stale`, `delayed`
- Timing: `fetchedAt`, `sourceTime`, `ageSeconds`, `attempts`
- `failures` when a fallback was used

Research (`backend/research/api.py`, prefix `/api/research`):

- `GET /capabilities` and `GET /schema`.
- `GET /history?symbol=&start=&end=` returns candles and provenance. It
  responds 404 for an unknown symbol.
- `POST /experiment` returns a full record. Its schema is in
  `docs/architecture/RESEARCH_ENGINE.md` §2.4 and includes `evidence`.
- `GET /experiments` and `GET /experiments/{id}`. Records are kept in memory
  only and are lost on restart.
- `POST /reproduce {experimentId}` reruns the experiment and compares the data
  and result hashes.

## 4. Research assumptions and limitations

- Signals are generated on the close and filled at the next bar's open. Stops
  are checked intrabar. Walk-forward warm-up uses only bars before the test
  window.
- Yahoo history is back-adjusted for dividends and split-adjusted by Yahoo.
  Nasdaq fallback history is **unadjusted** and the record says so.
- **Survivorship bias**: only currently listed symbols are available; no
  point-in-time universe exists.
- The evidence label `consistent-with-edge` still does not prove an edge.
  `provesEdge` is always `false`.
- Yahoo and Nasdaq endpoints are unofficial and undocumented. They can change
  or rate-limit at any time, and their terms restrict redistribution. Use them
  for personal research only.

## 5. Open items (not done, intentionally)

1. **The research UI panels** (`src/features/research-validation/*`) are built but not
   mounted. The backtesting terminal (`docs/architecture/BACKTEST_TERMINAL.md`) now has the
   tab controller, and its Optimize tab is the natural place to mount them for
   EMA strategies via `/api/research/experiment`.
2. **Legacy files and logs** listed in the audit §4 were removed in the
   2026-12-05 restructure (see §0).
3. **Unused npm dependencies**: `express`, `cors` and `dotenv` are not imported
   anywhere since the backend moved to Python. Removing them changes the
   lockfile, so it was left for a separate change.
4. **FastAPI `on_event` deprecation**: migrate to lifespan handlers.
5. Experiment records are stored in memory unless `STOCKSAI_RESEARCH_STORE`
   names a directory, in which case each record is also written there as JSON.
6. A personal cloud environment named "stocksAI" was created for this session.
   It allows the Yahoo, Nasdaq and Cboe hosts. Cboe is unused and can be
   removed.
7. Skills: no skill was loaded for this work. The chart is a custom canvas,
   not lightweight-charts, and no visual redesign was in scope.

## 6. Tests

```bash
npm run test:py                  # python -m unittest discover -s tests/backend -p "test_*.py"
npm test                         # JavaScript unit tests
npm run build
npm run smoke:live               # live providers; backend must be running
E2E_BASE=http://127.0.0.1:4173 node tests/e2e/app.e2e.mjs
                                 # browser E2E; backend + Vite running.
                                 # Set PLAYWRIGHT_CHROMIUM=/path/to/chrome if the
                                 # bundled Playwright cannot find its browser.
E2E_BASE=http://127.0.0.1:4173 node tests/e2e/backtest.e2e.mjs
node tests/e2e/recovery.e2e.mjs  # starts its own backend (4187) and Vite (4175)
```

Last verified results are listed in the commit message and in
`docs/architecture/MARKET_DATA_ARCHITECTURE.md` (Verification after the recovery).
