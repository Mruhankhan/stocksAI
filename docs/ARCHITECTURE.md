# StocksAI architecture

How the pieces fit together: pages, shell, features, services, the FastAPI
backend, market-data providers, the AI gateway, and the two quantitative
engines (browser and server) — including the exact connections between them.

Companions: [`PROJECT_DIRECTORY_GUIDE.md`](PROJECT_DIRECTORY_GUIDE.md)
(folders), [`FILE_REFERENCE.md`](FILE_REFERENCE.md) (files),
[`START_HERE.md`](../START_HERE.md) (quick map).

---

## 1. System overview

```mermaid
graph TB
  subgraph Browser["Browser (Vite build → dist/, or Vite dev server :4173)"]
    HTML["index.html / terminal.html / backtest.html<br/>portfolio.html / maritime.html"]
    SHELL["frontend/app/shell<br/>rail · command palette · status bar"]
    FEATURES["Features: home · terminal · backtesting<br/>portfolio · maritime · tutorial"]
    SERVICES["frontend/services<br/>market-data.js · instrument-data.js"]
    LIB["frontend/lib<br/>quant/ · analysis/ · portfolio.js · chart-math.js"]
    HTML --> SHELL --> FEATURES
    FEATURES --> SERVICES
    FEATURES --> LIB
  end

  subgraph FastAPI["backend/server.py — FastAPI (:4185)"]
    ROUTES["/api/chart /api/summary /api/symbols /api/health<br/>/api/providers /api/instrument/{resource}<br/>/api/ais/* /api/ai/* /api/research/*"]
    QUOTEHUB["QuoteHub — /ws/quotes WebSocket"]
    STATIC["Static page server<br/>(dist/ when built)"]
  end

  subgraph Providers["backend/providers"]
    MANAGER["manager.py — ProviderManager<br/>failover · cache · circuit breaker"]
    KEYLESS["yahoo.py · nasdaq.py (keyless)"]
    KEYED["twelvedata.py · massive.py · finnhub.py · stooq.py (keyed)"]
    INSTRUMENT["instruments.py + edgar/feeds/financials/<br/>funds/index_data/calendar_data/asset_context"]
    AIS["ais.py — AISstream vessel positions"]
  end

  RESEARCH["backend/research/<br/>experiment engine v1.1.0"]
  AI["backend/ai_gateway.py<br/>FreeLLMAPI gateway"]
  EXT["External APIs: Yahoo · Nasdaq · Twelve Data ·<br/>Massive · Finnhub · Stooq · EDGAR · AISstream · FreeLLMAPI"]

  SERVICES -- "fetch /api/*" --> ROUTES
  SERVICES -. "WebSocket /ws/quotes" .-> QUOTEHUB
  ROUTES --> MANAGER --> KEYLESS --> EXT
  MANAGER --> KEYED --> EXT
  ROUTES --> INSTRUMENT --> EXT
  ROUTES --> AIS --> EXT
  ROUTES --> RESEARCH
  ROUTES --> AI --> EXT
  QUOTEHUB --> MANAGER
  STATIC --> HTML
```

- **Dev mode:** Vite (`npm run dev`, :4173) serves the source pages and proxies
  `/api` and `/ws` to the backend (`vite.config.js`, override with
  `STOCKSAI_API_URL`).
- **Production:** `npm run build` emits `dist/`; `backend/server.py` serves the
  built pages (falling back to the root HTML in dev) and the API on one port
  (`npm run stocksAI` / `python -m backend.server`, :4185).
- **Vercel:** `vercel.json` rewrites `/api/*` to `api/index.py`, which
  re-exports `backend.server.app`. Serverless functions cannot hold
  WebSockets, so the terminal's `LiveFeed` detects that and polls
  `/api/summary` instead.

## 2. Frontend architecture

### 2.1 Pages and entry points

| Page (root HTML) | Entry module | Feature folder | Shell |
|---|---|---|---|
| `/` (index.html) | `frontend/home/main.jsx` | `home/` (React + Three.js + GSAP) | none (cinematic) |
| `/terminal.html` | `frontend/terminal/main.js` | `terminal/` | `app/shell/shell.js` |
| `/backtest.html` | `frontend/backtesting/main.js` | `backtesting/` | `app/shell/shell.js` |
| `/portfolio.html` | `frontend/portfolio/main.js` | `portfolio/` | `app/shell/shell.js` |
| `/maritime.html` | `frontend/maritime/main.js` | `maritime/` | `app/shell/shell.js` |

Every page also loads `frontend/tutorial/controller.js` (guided tours).
`portfolio.html` and `maritime.html` additionally link
`frontend/app/shell/shell.css` in `<head>` to avoid a flash of unstyled chrome.

### 2.2 Layering rules

```mermaid
graph TD
  P["Page entries<br/>(home, terminal, backtesting, portfolio, maritime)"]
  SHELL["app/shell (navigation, palette, status)"]
  COMP["components/ (icons, brand, allocation, charts/)"]
  SVC["services/ (market-data, instrument-data)"]
  L["lib/ (quant/, analysis/, portfolio.js, chart-math.js, format.js)"]
  STYLES["styles/ (tokens.css → base.css → terminal.css)"]

  P --> SHELL
  P --> COMP
  P --> SVC
  P --> L
  P --> STYLES
  SHELL --> SVC
  SHELL --> COMP
  COMP --> L
  SVC --> L
```

- **Features may import shared layers; shared layers never import features.**
- `lib/quant/` and `lib/analysis/` are pure calculation (no DOM), which is why
  `tests/unit/` can import them directly under Node.
- `services/` owns every `fetch()` to the backend except feature-specific
  clients (`backtesting/history-data.js`, `terminal/ai-analysis.js`,
  `maritime/main.js`, `research/validation/api.js`), each of which reuses the
  shared error helpers from `services/market-data.js`
  (`BACKEND_UNREACHABLE`, `apiError`).
- Import aliases (`package.json` + `vite.config.js`): `#app` → `frontend/app`,
  `#components` → `frontend/components`, `#lib` → `frontend/lib`,
  `#services` → `frontend/services`, `#styles` → `frontend/styles`.

### 2.3 State management

There is no global store library. State is either **in-memory controller
state** (each page's `main.js` owns one app state object and re-renders views)
or **persisted in `localStorage`**:

| Key | Owner | Content |
|---|---|---|
| `stocksai.shell.railExpanded`, `stocksai.shell.panelWidth`, `stocksai.commands.v1` | `app/shell/shell.js` | rail state, watchlist column width, command history |
| `stocksai.watchlist`, `stocksai.alerts`, `stocksai.drawings`, `stocksai.backtest` | `terminal/storage.js` | watchlist symbols, price alerts, chart drawings, last backtest settings |
| `stocksai.aureon.workspace.v1` | `terminal/workspace.js` | dockview layout |
| `stocksai.news.view` | `terminal/instrument-news.js` | news reader tab |
| `stocksai.bt.strategies.v1`, `stocksai.bt.draft.v1`, `stocksai.bt.experiments.v1`, `stocksai.bt.replays.v1`, `stocksai.bt.ui.v1` | `backtesting/store.js` | saved strategies, draft, experiment summaries, replay bookmarks, UI state (candles are never stored) |
| `stocksai.paper.v1` | `lib/quant/paper.js` | paper-trading account |
| `stocksai.portfolio` | `portfolio/main.js` + `components/allocation.js` | allocation weights |
| `stocksai.tutorial.v1` (+ sessionStorage `stocksai.tutorial.active`) | `tutorial/controller.js` | onboarding/tour progress |
| `stocksai.research.experiments` | `research/validation/store.js` (dormant) | cached experiment records |

### 2.4 Terminal data flow

```mermaid
sequenceDiagram
  participant U as User (terminal)
  participant M as terminal/main.js
  participant S as services/market-data.js
  participant API as backend /api
  participant WS as backend /ws/quotes (QuoteHub)

  U->>M: select symbol / interval
  M->>S: fetchMarketChart(symbol, interval)
  S->>API: GET /api/chart?symbol=&interval=
  API-->>S: candles + freshness + provenance
  S-->>M: { candles, status, freshness }
  M->>M: TerminalChart renders (components/charts/)
  M->>WS: new WebSocket → {type:"subscribe", symbols:[...]}
  loop every heartbeat
    WS-->>M: {type:"ping"} / quote updates
    M-->>U: watchlist & chart prices tick live
  end
  Note over M,WS: Vercel (no WebSocket): LiveFeed falls back to<br/>polling GET /api/summary for subscribed symbols
```

The watchlist/quote polling cap and the WS protocol (`subscribe`, `ping`,
`pong`) are implemented in `terminal/main.js` (`LiveFeed`) and
`backend/server.py` (`QuoteHub`).

## 3. Market-data architecture (backend)

`backend/providers/manager.py` (`ProviderManager`) is the single market-data
engine. Guarantees (enforced by `tests/backend/test_market_engine.py`,
`test_providers.py`, `test_recovery.py`):

- **Real data only.** No synthetic prices; total failure raises
  `ProviderError` → HTTP 404 (unknown symbol) or 502 (providers failed, with
  per-provider reasons). The only fallback is previously fetched real data,
  labelled `stale: true`.
- **Freshness labels** on every response: `live`, `delayed`, `cached`,
  `stale`, `end-of-day`.
- **Circuit breaker:** 3 consecutive genuine failures skip a provider for
  120 s. `not_found`/`unsupported` never trip it.
- **Caches:** per-interval TTL chart cache, 15 s quote cache, request
  deduplication; whole-chain deadline 25 s (`CHART_DEADLINE`).
- **Timestamp alignment:** daily bars from every provider share
  09:30 America/New_York on the trading date, so multi-symbol research aligns.

Failover chains:

```mermaid
graph LR
  subgraph Candles
    TD["Twelve Data*"] --> MA["Massive*"] --> FH["Finnhub*"] --> YH["Yahoo"] --> NQ["Nasdaq (1D/1W/1M)"] --> ST["Stooq** (1D/1W/1M)"]
  end
  subgraph Quotes
    FH2["Finnhub*"] --> TD2["Twelve Data*"] --> YH2["Yahoo"] --> NQ2["Nasdaq"] --> CD["chart-derived summary"]
  end
```

`*` keyed provider (`.env`), `**` only with `STOOQ_API_KEY`. Yahoo and Nasdaq
are keyless, so the app works with zero configuration.

Instrument intelligence (`/api/instrument/{resource}`) is served by
`backend/providers/instruments.py`, which routes each resource
(overview, fund, holdings, sectors, statements, news, events, …) to the
right adapter: `edgar.py` (SEC filings/GAAP facts), `financials.py`
(statement normalization), `feeds.py` (headline discovery), `funds.py`
(issuer-published holdings), `index_data.py` (whole-index measures),
`calendar_data.py` (release schedules), `asset_context.py` (non-corporate
datasets). All share `sources.py` (transport + provenance) and `base.py`
(HTTP session, symbol normalization, candle validation/aggregation).

## 4. AI architecture

```mermaid
graph LR
  UI["terminal/ai-analysis.js<br/>(AI panel in the terminal)"] -->|GET /api/ai/models| GW["backend/ai_gateway.py"]
  UI -->|POST /api/ai/analyze| GW
  ST["GET /api/ai/status"] --> GW
  GW -->|OpenAI-compatible chat| FL["FreeLLMAPI gateway<br/>FREELLMAPI_BASE_URL (default http://127.0.0.1:3001/v1)"]
  ENV[".env: FREELLMAPI_API_KEY,<br/>FREELLMAPI_DEFAULT_MODEL / _FAST_MODEL"] -.-> GW
```

- The key lives only in the server environment; the frontend never sees it.
- `ai_gateway.py` performs model discovery, sends the chart's technical
  snapshot (`frontend/lib/chart-math.js → technicalSnapshot`) plus the user's
  question, and returns structured analysis with routed-model/fallback
  metadata.
- Without credentials, `/api/ai/status` reports "not configured" and the UI
  degrades gracefully (`tests/backend/test_ai_gateway.py` covers the
  credential-safe paths).
- Contract doc: [`integrations/FREELLMAPI_INTEGRATION.md`](integrations/FREELLMAPI_INTEGRATION.md).

## 5. Quantitative research architecture (backend)

`backend/research/` is a self-contained validation engine (v1.1.0) mounted
into the server (`app.include_router(research_router)`).

```mermaid
graph TD
  API["api.py — /api/research/*<br/>capabilities · schema · history · experiment ·<br/>experiments · reproduce"]
  CONTRACTS["contracts.py — pydantic request/response models"]
  DATA["data.py — HistoricalDataService<br/>(Nasdaq → Stooq via ProviderManager; never fabricates)"]
  STRAT["strategy.py — CostModel, StrategyParams,<br/>run_ema_crossover, run_buy_and_hold"]
  METRICS["metrics.py — performance metrics (parity with JS)"]
  STATS["statistics.py — inference helpers"]
  MC["montecarlo.py — block bootstrap, trade bootstrap,<br/>random-entry null"]
  SPLITS["splits.py — chronological splits, walk-forward folds"]
  SENS["sensitivity.py — parameter grids, heatmaps, stability"]
  REGIMES["regimes.py — causal market-regime labels"]
  STRESS["stress.py — execution-cost stress scenarios"]
  VAL["validation.py — assembles the full study"]
  EVID["evidence.py — conservative evidence synthesis<br/>(never claims an edge without core checks)"]
  EXP["experiment.py — ExperimentStore, run_experiment,<br/>reproducible records (seed + hashes)"]

  API --> CONTRACTS --> EXP
  EXP --> DATA --> STRAT
  EXP --> VAL
  VAL --> METRICS --> STATS
  VAL --> MC
  VAL --> SPLITS
  VAL --> SENS
  VAL --> REGIMES
  VAL --> STRESS
  VAL --> EVID
```

Hard rules (enforced by `tests/backend/test_research_engine.py` and golden
fixtures): real historical data only; no look-ahead (signals on closes, fills
on the next bar); no shuffling of time series outside labelled null
simulations; chronological ordering; **numbers identical to the browser
engine** — `tests/fixtures/ema_parity.json` is asserted from Node
(`tests/unit/research-parity.test.js`) *and* Python; every experiment
reproducible (seed, engine version, request, data content hash, `resultHash`).

Full JSON contract: [`architecture/RESEARCH_ENGINE.md`](architecture/RESEARCH_ENGINE.md).

The browser-side counterpart is `frontend/lib/quant/` (see §6). The
experiment-results UI (`frontend/research/validation/`) exists but is
currently **not mounted** on any page — see its README; the backend engine is
fully reachable via `/api/research/*` and is used by the backtesting
terminal's history endpoint.

## 6. Backtesting architecture (browser)

The backtesting terminal (`/backtest.html`) runs everything client-side on
real provider history:

```mermaid
graph TD
  MAIN["backtesting/main.js — controller<br/>(shared state, data loading, tabs)"]
  HD["backtesting/history-data.js<br/>/api/research/history + /api/chart"]
  VIEWS["backtesting/views/*<br/>strategy · explorer · backtest · replay ·<br/>analytics · risk · optimize · paper · laboratory · curves"]
  CHART["backtesting/chart.js — ResearchChart/SeriesChart<br/>extends components/charts/{TerminalChart,LineChart}"]
  Q["lib/quant/<br/>strategy.js (schema+compiler) · backtest.js (rules engine)<br/>indicators.js · analytics.js · metrics.js · hash.js<br/>optimize.js + optimize.worker.js · replay.js<br/>simbook.js · paper.js · time.js · ema-crossover.js"]
  STORE["backtesting/store.js — localStorage persistence"]
  HOME["home/illustrative-backtest.js<br/>(homepage demo, labelled illustrative)"]

  MAIN --> HD --> API2["backend /api/research/history, /api/chart"]
  MAIN --> VIEWS --> CHART
  VIEWS --> Q
  MAIN --> STORE
  MAIN --> Q
  HOME --> Q
```

Execution model (documented in `architecture/BACKTEST_TERMINAL.md` and
enforced by `tests/unit/backtesting*.test.js`): signals evaluate on **closed**
candles; fills happen at the **next open**; protective stop-loss/take-profit
are checked intrabar with conservative stop-before-target ordering; fees,
slippage, position sizing and an equity ledger are accounted explicitly;
insufficient samples are reported, never zero-filled.

`optimize.js` runs in a Web Worker (`optimize.worker.js`) with train/test
splits and walk-forward folds. `ema-crossover.js` is the simple reference
engine kept for homepage and JS↔Python parity.

## 7. Maritime / AIS

`maritime.html` → `frontend/maritime/main.js` renders a schematic world map
(`land.js`, generated by `scripts/utilities/build-land-data.mjs`), projection
helpers (`geo.js`) and static port/market-intel reference data
(`reference.js`). Live vessel positions come only from the backend AIS cache:
`GET /api/ais/status` (configured?) → `GET /api/ais/positions`. Without
`AISSTREAM_API_KEY` the page honestly reports AIS as unavailable
(`backend/providers/ais.py`, AISstream websocket client). Delayed quotes for
maritime-related symbols flow through the standard market-data engine.

## 8. API communication map

| Frontend module | Backend endpoint(s) |
|---|---|
| `services/market-data.js` | `GET /api/chart`, `GET /api/summary`, `GET /api/symbols` |
| `services/instrument-data.js` | `GET /api/instrument/{resource}` |
| `terminal/main.js` (LiveFeed) | `WS /ws/quotes` (fallback: `GET /api/summary` polling) |
| `terminal/ai-analysis.js` | `GET /api/ai/models`, `POST /api/ai/analyze`, `GET /api/ai/status` |
| `maritime/main.js` | `GET /api/ais/status`, `GET /api/ais/positions` |
| `backtesting/history-data.js` | `GET /api/research/history`, `GET /api/chart` |
| `research/validation/api.js` (dormant) | `/api/research/{capabilities,schema,experiment,experiments,reproduce}` |
| `app/shell/shell.js` (command palette) | `GET /api/symbols` |

Backend route definitions: `backend/server.py` (market data, AIS, AI, static
pages) and `backend/research/api.py` (research engine).

## 9. WebSocket communication

- Server: `QuoteHub` in `backend/server.py` accepts `/ws/quotes`, keeps a
  client registry, subscribes to the `ProviderManager` polling feed for each
  client's symbol set, and sends JSON messages.
- Protocol: client → `{type:"subscribe", symbols:[…]}`; server →
  `{type:"ping", time}` heartbeat and quote messages; client → `{type:"pong"}`.
- Dev: Vite proxies `/ws` (webSocket: true) to the backend.
- Vercel: unavailable (serverless); `LiveFeed` in `terminal/main.js` detects
  the failure and polls `/api/summary` within a symbol cap instead.

## 10. Deployment

| Target | Build | Serve |
|---|---|---|
| Local prod | `npm run build` → `dist/` | `python -m backend.server` (:4185) serves `dist/` + API |
| Windows one-shot | `npm run stocksAI` (`scripts/start.ps1`) | same as local prod |
| Vercel | `npm run build` → `dist/` | static hosting; `/api/*` → `api/index.py` (FastAPI); no WebSocket |
| CI | `.github/workflows/ci.yml` | `validate:structure` → `build` → `npm test` |

## 11. Testing strategy

- `tests/unit/*.test.js` — pure logic under Node: quant engine (execution
  model, accounting, metrics, optimization, replay/paper/simbook), chart
  math, analysis, portfolio, maritime geo, terminal instruments, UI-module
  helpers, and JS↔Python research parity against `tests/fixtures/ema_parity.json`.
- `tests/backend/test_*.py` — hermetic (no network): providers & failover,
  symbol normalization, freshness, research engine, AI gateway, instrument
  intelligence, recovery/error paths.
- `tests/e2e/*.mjs` — real browsers (Playwright/Puppeteer) against a running
  app: homepage, backtest scenarios, provider-outage recovery, market quotes,
  terminal panels, instrument intelligence.
- `scripts/qa/*` — manual/auxiliary QA (structure validation, tutorial tours,
  mobile/layout captures).
