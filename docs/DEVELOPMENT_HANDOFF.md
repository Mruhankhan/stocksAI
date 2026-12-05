# StocksAI — Development Handoff

Status as of 2026-12-05, branch `claude/cool-carson-t6o77t`.
Read with `docs/PROJECT_RECOVERY_AUDIT.md` (root causes),
`MARKET_DATA_ARCHITECTURE.md` (providers) and `docs/RESEARCH_ENGINE.md`
(quantitative engine).

## 1. What was done

**Market data (the 502 / CONNECTING / 0-of-8 / portfolio failures)**

- `providers/base.py`: proxy-aware sessions (`trust_env=True`), symbol
  normalisation (`BRK-B`/`brk.b` → `BRK.B`), error kinds (`not_found` and
  `unsupported` never trip the circuit breaker), detection of HTML challenge
  pages, DST-aware daily timestamp alignment (09:30 New York), and calendar
  aggregation by ISO week and month.
- `providers/yahoo.py`: rewritten. It falls back from query1 to query2, rejects
  data for the wrong symbol, offers a lightweight `quote()`, computes a correct
  previous close, and returns 5 years of daily history.
- `providers/nasdaq.py` (new): a keyless second source for daily candles and
  quotes.
- `providers/stooq.py`: used only when `STOOQ_API_KEY` is set, because Stooq
  now serves a proof-of-work page without one.
- `providers/manager.py`: rewritten.
  - Candle chain: keyed providers → yahoo → nasdaq → stooq. Quote chain: keyed
    providers → yahoo → nasdaq → a summary derived from the chart.
  - Responds 404 when no provider knows the symbol, 422 when the request is
    unsupported, and 502 with each provider's reason otherwise.
  - Labels freshness, has a 25 s chart deadline, caches and de-duplicates
    quotes, and shields in-flight requests from client cancellation.
- `requirements.txt` adds `websockets`. Without it uvicorn rejected every
  `/ws/quotes` upgrade, which left the terminal stuck on CONNECTING.
  `vite.config.js` proxies `/ws`.
- `server.py`: serves the production build correctly (an `is_file` bug), keeps
  the symbol list with a TTL, and prefers `dist/` for app routes.
- Frontend (`src/charts/data.js`, `src/terminal/main.js`,
  `src/workspaces/portfolio/main.js`):
  - Separates "backend unreachable" from "provider failed" and "symbol not
    found".
  - Shows honest LIVE/DELAYED/END-OF-DAY/UNAVAILABLE badges.
  - The overview loads quotes in parallel.

**Quantitative research engine** (backend only, `research/`; engine 1.1.0)

- Fixed kurtosis/skewness, walk-forward indicator warm-up, the fold cap (now
  applied before evaluation), break-even cost, and reproducible result hashes
  (dividend back-adjustment and number canonicalisation).
- Added `research/evidence.py`, a conservative evidence label. It never
  reports a proven edge.
- Added Nasdaq as a fallback history source. Its data is unadjusted and
  flagged as such.

**Tooling**: `npm run backend`, `npm run test:py`, `npm run smoke:live`,
`tests/e2e/app.e2e.mjs`.

## 2. How to run

Hosting (Vercel or a long-running server): see `docs/DEPLOYMENT.md`.


```bash
npm install
python -m pip install -r requirements.txt
npm run backend          # FastAPI on 127.0.0.1:4185
npm run dev              # Vite on 4173, proxies /api and /ws
# production: npm run build && python server.py
```

No API key is needed. Optional keys go in `.env` (see `.env.example`):
`TWELVEDATA_API_KEY`, `MASSIVE_API_KEY`, `FINNHUB_API_KEY`, `STOOQ_API_KEY`,
`AISSTREAM_API_KEY`, `FREELLMAPI_API_KEY`.

Outbound hosts the backend needs without keys: `query1.finance.yahoo.com`,
`query2.finance.yahoo.com` and `api.nasdaq.com`.

## 3. API contracts

Market data (`server.py`, `providers/manager.py`):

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

Research (`research/api.py`, prefix `/api/research`):

- `GET /capabilities` and `GET /schema`.
- `GET /history?symbol=&start=&end=` returns candles and provenance. It
  responds 404 for an unknown symbol.
- `POST /experiment` returns a full record. Its schema is in
  `docs/RESEARCH_ENGINE.md` §2.4 and includes `evidence`.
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

1. **The research UI panels** (`src/backtesting/research/*`) are built but not
   mounted. The backtesting terminal (`docs/BACKTEST_TERMINAL.md`) now has the
   tab controller, and its Optimize tab is the natural place to mount them for
   EMA strategies via `/api/research/experiment`.
2. **Unreachable legacy files** were left in place because ownership is
   unclear. They are listed in the audit §4. Delete them after the owner
   confirms.
3. **Stale UTF-16 PowerShell logs** are tracked in Git: `test-output.txt`,
   `py-test-output.txt` and `build-output.txt`. Delete them or regenerate them.
4. **FastAPI `on_event` deprecation**: migrate to lifespan handlers.
5. Experiment records are stored in memory. Add persistence if needed.
6. A personal cloud environment named "stocksAI" was created for this session.
   It allows the Yahoo, Nasdaq and Cboe hosts. Cboe is unused and can be
   removed.
7. Skills: no skill was loaded for this work. The chart is a custom canvas,
   not lightweight-charts, and no visual redesign was in scope.

## 6. Tests

```bash
npm run test:py                  # python -m unittest discover -s tests -p "test_*.py"
npm test                         # JavaScript unit tests
npm run build
npm run smoke:live               # live providers; backend must be running
E2E_BASE=http://127.0.0.1:4173 node tests/e2e/app.e2e.mjs
                                 # browser E2E; backend + Vite running.
                                 # Set PLAYWRIGHT_CHROMIUM=/path/to/chrome if the
                                 # bundled Playwright cannot find its browser.
```

Last verified results are listed in the commit message and in
`MARKET_DATA_ARCHITECTURE.md` (Verification after the recovery).
