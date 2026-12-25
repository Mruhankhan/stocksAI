<div align="center">

# stocksAI

**AUREON — Quantitative Market Intelligence & Research Platform for US Equities**

Real-provider market charting, rule-based historical backtesting, walk-forward validation, portfolio risk analytics, and optional AI-assisted chart analysis — built around strict data honesty and zero fabricated prices.

<p>
  <img alt="Node.js 20.18+" src="https://img.shields.io/badge/Node.js-20.18%2B-1a1f26?style=flat-square&logo=node.js&logoColor=b9f27c">
  <img alt="Python 3.12+" src="https://img.shields.io/badge/Python-3.12%2B-1a1f26?style=flat-square&logo=python&logoColor=b9f27c">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-Backend-1a1f26?style=flat-square&logo=fastapi&logoColor=b9f27c">
  <img alt="Vite 8" src="https://img.shields.io/badge/Vite-8.4-1a1f26?style=flat-square&logo=vite&logoColor=b9f27c">
  <img alt="React 19 + Three.js" src="https://img.shields.io/badge/React%20%2B%20Three.js-Landing-1a1f26?style=flat-square">
</p>

<p>
  <a href="https://stocksai-pied.vercel.app/"><strong>Live Demo</strong></a> ·
  <a href="#getting-started"><strong>Quick Start</strong></a> ·
  <a href="MASTER_KEY.md"><strong>Master Docs</strong></a> ·
  <a href="docs/ARCHITECTURE.md"><strong>Architecture</strong></a> ·
  <a href="#limitations-and-transparency"><strong>Disclosures</strong></a>
</p>

<br>

<img src="docs/assets/screenshots/terminal-desktop.png" alt="stocksAI Market Intelligence Terminal showing AAPL candlestick chart, EMA overlays, overview tape, watchlist, and local price alerts" width="100%">

<sub>Market intelligence terminal (`/terminal.html`) running real Yahoo Finance delayed data with explicit freshness labeling, drawing tools, replay controls, and watchlist persistence.</sub>

</div>

---

## Table of Contents

- [Project Overview](#project-overview)
- [Feature Showcase](#feature-showcase)
- [Quantitative Research & Methodology](#quantitative-research--methodology)
- [System Architecture](#system-architecture)
- [Technology Stack](#technology-stack)
- [Getting Started](#getting-started)
- [Repository Structure](#repository-structure)
- [Engineering Reliability & Testing](#engineering-reliability--testing)
- [Limitations and Transparency](#limitations-and-transparency)
- [Documentation Navigation](#documentation-navigation)

---

## Project Overview

**stocksAI** is an open-source financial research platform designed to make institutional-style market analysis and quantitative backtesting accessible from a single web application — without requiring paid API keys to get started.

Most retail charting platforms either hide strategy execution assumptions behind optimistic defaults or lock multi-asset analytics, walk-forward validation, and structured research tools behind expensive subscriptions. stocksAI separates visual charting, quantitative simulation, portfolio construction, and shipping/macro intelligence into five focused workspaces backed by a single FastAPI market-data engine.

### Core Design Principles

1. **Real market data only.** Outside the explicitly labeled illustrative homepage demo, stocksAI never fabricates prices, candles, or vessel positions. When upstream providers fail, the interface reports an honest error with per-provider reasons or falls back only to previously fetched real data marked `stale`.
2. **Missing values stay missing.** Undefined statistics render as `—` rather than `0`, and insufficient sample sizes are surfaced explicitly.
3. **Browser and server parity.** Quantitative calculations in JavaScript (`frontend/lib/quant/`) and Python (`backend/research/`) are parity-locked against golden fixtures (`tests/fixtures/ema_parity.json`).
4. **Zero-key local start.** Out of the box, Yahoo Finance and Nasdaq provide real delayed/historical US equity data. Premium providers, AIS vessel tracking, and AI chart analysis are strictly optional.

---

## Feature Showcase

### Market Intelligence Terminal (`/terminal.html`)

The primary workstation combines an interactive HTML5 Canvas candlestick chart (`TerminalChart.js`) with a global navigation rail, keyboard-first command palette (`Ctrl/Cmd+K`), market overview strip, editable watchlist, local price alerts, drawing tools, bar-by-bar historical replay, estimated order-flow panel, support/resistance & multi-timeframe analysis, instrument intelligence (overview, news, fundamentals, events), and optional AI chart analysis.

- **Timeframes:** `1m`, `5m`, `10m`, `15m`, `30m`, `1H`, `1D`, `1W`, `1M` (with `10m` aggregated from `5m` and `1W`/`1M` calendar-aggregated from `1D` on the backend).
- **Overlays & studies:** `EMA 9`, `EMA 21`, session `VWAP`, Volume histogram, Volume Profile estimate (`POC` / Value Area), and swing Support/Resistance levels.
- **Data honesty:** Every quote and chart carries a freshness badge (`LIVE`, `DELAYED`, `END-OF-DAY`, `STALE`, or `UNAVAILABLE`) mirrored in the bottom status bar alongside an America/New_York session clock.

---

### Quantitative Backtesting Terminal (`/backtest.html`)

<img src="docs/assets/screenshots/backtest-desktop.png" alt="stocksAI Quantitative Backtesting Terminal showing the Strategy Builder with EMA trend + RSI filter rules, inspector panels, and execution settings" width="100%">

The backtesting terminal is structured as an eight-tab instrument panel (`Strategy`, `Explorer`, `Backtest`, `Replay`, `Analytics`, `Risk`, `Optimize`, `Paper trading`):

- **Strategy Builder:** Visual `AND` / `OR` entry and exit rule builder across indicators (`SMA`, `EMA`, `RSI`, `MACD`, `Bollinger Bands`, `ATR`, session `VWAP`, `Volume`), five starter presets, validation checks, and browser-persisted strategy library.
- **Execution Simulation:** Causal bar-by-bar evaluation defaulting to next-bar open fills with explicit commission (bps + fixed per-order), slippage, half-spread, stop-loss, take-profit, and trailing-stop rules.
- **Analytics & Risk:** Monthly return heatmaps, trade/return distributions, rolling statistics, underwater drawdown curves, historical 1-day `VaR`/`CVaR` (`95%` and `99%`), exposure tracking, and correlation matrices.
- **Optimization & Walk-Forward:** Off-thread Web Worker grid/random parameter search with chronological in-sample vs. out-of-sample splits, Spearman rank stability checks, 2D heatmaps, and rolling/anchored walk-forward folds.
- **Replay & Paper Trading:** Blind bar-by-bar historical replay (no future-bar look-ahead) and a virtual paper-trading account (`$100,000` default) against delayed quotes.

---

### Portfolio Research & Maritime Intelligence

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/portfolio-desktop.png" alt="stocksAI Portfolio Research workspace showing starter SPY/QQQ/GLD allocation, capital, benchmark, and history controls" width="100%">
      <p><strong>Portfolio Research (<code>/portfolio.html</code>)</strong><br>
      Multi-asset allocation table, automatic weight normalization, equity & drawdown curves versus a benchmark, pairwise daily return correlation matrix, HHI concentration, diversification ratio, and asset-level risk share. <em>(Shown in initial configuration state prior to pressing Build report.)</em></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/maritime-desktop.png" alt="stocksAI Maritime Research workspace showing equirectangular reference world map, global chokepoints, AIS capability status, and delayed energy futures quotes" width="100%">
      <p><strong>Maritime Research (<code>/maritime.html</code>)</strong><br>
      Schematic Natural Earth world map with major ports and global chokepoints, optional live AIS vessel tracking (<code>AISSTREAM_API_KEY</code> required — never fabricated when unconfigured), opt-in simulated demo toggle, and delayed energy/shipping equity quotes.</p>
    </td>
  </tr>
</table>

---

### Responsive Mobile Workspaces

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/screenshots/terminal-mobile.png" alt="stocksAI Market Terminal on a 390px mobile viewport" width="280">
      <p><strong>Mobile Terminal (<code>390px</code>)</strong><br>
      Off-canvas navigation drawer, compact search bar, touch-friendly timeframe strip, and full-width candlestick chart with replay controls.</p>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/screenshots/backtest-mobile.png" alt="stocksAI Backtesting Terminal on a 390px mobile viewport" width="280">
      <p><strong>Mobile Backtesting (<code>390px</code>)</strong><br>
      Responsive action bar, collapsible active-strategy summary rail, and scrollable instrument tabs.</p>
    </td>
  </tr>
</table>

---

### Additional Implemented Workspaces

- **Cinematic Landing Page (`/`):** React 19 + Three.js + GSAP scroll-driven narrative introducing the research workflow with an explicitly labeled illustrative strategy workbench (`frontend/home/illustrative-backtest.js`).
- **Guided Onboarding & Tutorials (`frontend/tutorial/`):** Interactive spotlight tours powered by `driver.js` across workspaces, with lesson definitions stored in `docs/education/*.json`.
- **Optional AI Chart Analysis (`#ai-analysis`):** Local deterministic technical summary (zero keys required) paired with an optional server-side OpenAI-compatible gateway (`FreeLLMAPI`) returning validated seven-section JSON commentary (`trend`, `structure`, `momentum`, `volume`, `levels`, `scenarios`, `risk`).

---

## Quantitative Research & Methodology

All core performance and risk calculations live in `frontend/lib/quant/` (browser) and `backend/research/` (server validation engine v1.1.0). **Historical simulations evaluate how a rule set would have behaved on past prices — they are not forecasts of future returns.**

### Backtesting Execution Model

- **Causal signal evaluation:** Indicators and conditions are evaluated strictly on the completed bar $t$ and earlier bars (never future bars).
- **Fill timing:** Orders default to the next bar's open (`nextOpen`) to avoid look-ahead bias from trading at the same close that generated the signal. An optional `close` fill mode is available with an explicit warning.
- **Transaction costs & slippage:** Each fill applies configurable basis-point commission, fixed per-order commission, slippage, and half-spread.
- **Position sizing:** Supports fixed-notional, `% of equity`, and `% of equity at risk` (`equity × risk% ÷ stop distance`).
- **Intrabar risk rules:** Stop-losses are evaluated before take-profit targets on bars that touch both levels; gaps through a stop fill at the bar open.

### Implemented Return & Risk Metrics

Source of truth: [`frontend/lib/quant/metrics.js`](frontend/lib/quant/metrics.js) (default annualization $N = 252$ trading days, risk-free rate $r_f = 0$, tail confidence $\alpha = 0.95$).

**Compound Annual Growth Rate (CAGR)** — smoothed annualized return over elapsed calendar years $T$:

$$\text{CAGR} = \left(\frac{V_{\text{final}}}{V_{\text{initial}}}\right)^{\frac{1}{T}} - 1$$

**Annualized Sharpe Ratio** — excess return per unit of total return volatility:

$$\text{Sharpe} = \frac{\bar{r}_e}{\sigma(r_e)} \sqrt{252}$$

where $r_e$ are daily returns minus the periodic risk-free rate and $\sigma(\cdot)$ uses the sample standard deviation ($n - 1$).

**Annualized Sortino Ratio** — excess return per unit of *downside* deviation (penalizes only negative excess returns):

$$\text{Sortino} = \frac{\bar{r}_e}{\sqrt{\frac{1}{n-1}\sum_{t=1}^{n}\min(0, r_{e,t})^2}} \sqrt{252}$$

**Maximum Drawdown (Max DD)** — largest peak-to-trough percentage decline along the equity curve:

$$\text{Max DD} = \max_{t}\left(1 - \frac{V_t}{\max_{s \le t} V_s}\right)$$

**Historical Value at Risk (VaR) & Conditional VaR (CVaR / Expected Shortfall)** — computed empirically from sorted daily returns $r_{(1)} \le \dots \le r_{(n)}$ at confidence level $\alpha$:

$$k = \max\left(0,\; \lceil (1 - \alpha)n \rceil - 1\right), \quad \text{VaR}_\alpha = -r_{(k)}, \quad \text{CVaR}_\alpha = -\frac{1}{k+1}\sum_{i=0}^{k} r_{(i)}$$

<details>
<summary><strong>Advanced: Optimization, Validation & Portfolio Math</strong></summary>

- **Walk-forward & out-of-sample testing:** Chronological train/test splits keep parameter search (`in-sample`) separated from evaluation (`out-of-sample`). Rolling and anchored folds stitch out-of-sample windows together to expose overfitting.
- **Optimization engine (`frontend/lib/quant/optimize.js` + `optimize.worker.js`):** Runs grid or random parameter search off the main UI thread (up to 3 parameters) and checks neighbor stability, edge-of-grid optima, and IS→OOS rank correlation.
- **Server research engine (`backend/research/`):** Exposes reproducible experiment records with walk-forward splits, Monte Carlo resampling, sensitivity sweeps, market regime slicing, stress tests, and evidence synthesis under `/api/research/*`.
- **Portfolio analytics (`frontend/lib/portfolio.js`):** Inner-joins daily return timestamps across all tickers, computes sample Pearson correlation, covariance matrix, portfolio volatility $\sqrt{w^T \Sigma w \cdot 252}$, Herfindahl-Hirschman Index ($\text{HHI} = \sum w_i^2$), effective positions ($1 / \text{HHI}$), diversification ratio, and variance risk contributions.
- **Risk of ruin (`estimateRiskOfRuin`):** Explicitly labeled as an illustrative gambler's-ruin heuristic assuming stationary independent trades and constant fractional risk — not a probability guarantee.

</details>

---

## System Architecture

### Overall System Architecture

```mermaid
graph TB
  subgraph Browser["Browser (Vite build → dist/, or dev :4173)"]
    PAGES["index.html · terminal.html · backtest.html<br/>portfolio.html · maritime.html"]
    SHELL["frontend/app/shell<br/>nav rail · command palette · status bar"]
    FEATURES["Features: home · terminal · backtesting<br/>portfolio · maritime · tutorial"]
    SERVICES["frontend/services<br/>market-data.js · instrument-data.js"]
    LIB["frontend/lib<br/>quant/ · analysis/ · portfolio.js · chart-math.js"]
    PAGES --> SHELL --> FEATURES
    FEATURES --> SERVICES
    FEATURES --> LIB
  end

  subgraph FastAPI["backend/server.py — FastAPI (:4185)"]
    ROUTES["/api/chart · /api/summary · /api/symbols<br/>/api/instrument/* · /api/ais/* · /api/ai/* · /api/research/*"]
    QUOTEHUB["QuoteHub — /ws/quotes WebSocket"]
    STATIC["Static dist/ server"]
  end

  subgraph Providers["backend/providers"]
    MANAGER["manager.py — failover · TTL cache · circuit breaker"]
    KEYLESS["yahoo.py · nasdaq.py (keyless)"]
    KEYED["twelvedata.py · massive.py · finnhub.py · stooq.py"]
    INSTR["instruments.py + edgar / feeds / financials"]
    AIS["ais.py (AISstream)"]
  end

  RESEARCH["backend/research/ (engine v1.1.0)"]
  AI["backend/ai_gateway.py (FreeLLMAPI)"]
  EXT["External Data & AI Providers"]

  SERVICES -- "REST /api/*" --> ROUTES
  SERVICES -. "WS /ws/quotes" .-> QUOTEHUB
  ROUTES --> MANAGER --> KEYLESS --> EXT
  MANAGER --> KEYED --> EXT
  ROUTES --> INSTR --> EXT
  ROUTES --> AIS --> EXT
  ROUTES --> RESEARCH
  ROUTES --> AI --> EXT
  QUOTEHUB --> MANAGER
  STATIC --> PAGES
```

### Market Data Failover Pipeline

```mermaid
graph LR
  subgraph Candles["Historical / Intraday Candles"]
    TD["Twelve Data*"] --> MA["Massive*"] --> FH["Finnhub*"] --> YH["Yahoo (keyless)"] --> NQ["Nasdaq (1D/1W/1M)"] --> ST["Stooq** (1D/1W/1M)"]
  end
  subgraph Quotes["Real-Time / Delayed Quotes"]
    FH2["Finnhub*"] --> TD2["Twelve Data*"] --> YH2["Yahoo (keyless)"] --> NQ2["Nasdaq (keyless)"] --> CD["1D chart-derived"]
  end
```

<sub><code>*</code> Keyed providers configured via <code>.env</code>. <code>**</code> Requires <code>STOOQ_API_KEY</code>. Circuit breaker opens for 120 s after 3 consecutive provider failures.</sub>

### Quantitative Backtesting & AI Pipelines

```mermaid
flowchart LR
  S["Strategy Schema<br/>rules · sizing · costs"] --> D["History Loader<br/>/api/research/history or /api/chart"]
  D --> E["Causal Backtest Engine<br/>frontend/lib/quant/backtest.js"]
  E --> A["Analytics & Risk<br/>metrics · drawdown · VaR/CVaR"]
  E --> O["Web Worker Optimizer<br/>IS/OOS · walk-forward"]
  A --> H["Experiment Store<br/>localStorage (latest 40 runs)"]
```

```mermaid
flowchart LR
  C["Active Chart Candles<br/>(last 5–120 bars)"] --> P["POST /api/ai/analyze"]
  P --> G["backend/ai_gateway.py<br/>rate limit · key isolation"]
  G --> L["FreeLLMAPI Gateway<br/>(optional)"]
  L --> V["Strict 7-Section JSON Validation"]
  V --> U["AI Panel Output<br/>(falls back to local summary on error)"]
```

---

## Technology Stack

| Technology | Purpose | Where Used |
| --- | --- | --- |
| **JavaScript (ES Modules)** | Application state, charting, pure quantitative engines, Web Worker optimization | `frontend/`, `tests/unit/` |
| **React 19 + Three.js + GSAP** | Cinematic 3D landing experience and scroll-choreographed story | `frontend/home/` (`index.html`) |
| **HTML5 Canvas 2D** | High-DPI candlestick charts, drawing tools, overlays, and equity/drawdown curves | `frontend/components/charts/` |
| **lightweight-charts** | Supplemental chart view in the terminal research tab | `frontend/terminal/` |
| **dockview** | Dockable multi-panel workspace layout in the terminal | `frontend/terminal/` |
| **driver.js** | Interactive spotlight onboarding tours and step overlays | `frontend/tutorial/` |
| **Vite 8.4** | Multi-page bundler, subpath aliases (`#app`, `#components`, `#lib`, `#services`, `#styles`), `/api` & `/ws` dev proxy | `vite.config.js`, `package.json` |
| **Python 3.12+ & FastAPI** | REST API, WebSocket quote hub, provider failover engine, research validation API, static serving | `backend/`, `api/index.py` |
| **Playwright** | End-to-end browser testing across terminal, backtesting, and recovery flows | `tests/e2e/` |
| **Vercel Serverless** | Production hosting for static `dist/` + `/api/*` rewrite to `api/index.py` (polls instead of WS) | `vercel.json`, `api/index.py` |

---

## Getting Started

### Prerequisites

- **Node.js** `20.18+` (Vite 8 requires `20.19+` or `22.12+`)
- **Python** `3.12+`

### 1. Clone and install dependencies

```bash
git clone https://github.com/Mruhankhan/stocksAI.git
cd stocksAI

npm install
python -m pip install -r requirements.txt
```

### 2. Configure environment variables (optional)

Every API key is **optional** — without a `.env` file, stocksAI runs using real keyless Yahoo Finance and Nasdaq market data.

```bash
cp .env.example .env
```

| Variable | Status | Purpose |
| --- | --- | --- |
| *(none required)* | **Default** | Keyless Yahoo Finance & Nasdaq equities data |
| `TWELVEDATA_API_KEY` | Optional | Primary historical OHLCV & quote provider |
| `MASSIVE_API_KEY` | Optional | Secondary historical provider (native `10m` bars) |
| `FINNHUB_API_KEY` | Optional | Real-time quotes and WebSocket trades |
| `STOOQ_API_KEY` | Optional | Daily/weekly/monthly historical fallback |
| `AISSTREAM_API_KEY` | Optional | Live vessel positions on `/maritime.html` |
| `FREELLMAPI_API_KEY` | Optional | Server-side AI gateway for `/api/ai/analyze` |
| `FREELLMAPI_BASE_URL` | Optional | OpenAI-compatible gateway URL (default `http://127.0.0.1:3001/v1`) |
| `STOCKSAI_RESEARCH_STORE` | Optional | Directory for persisting research experiments as JSON |

See [`.env.example`](.env.example) for the complete list of overrides and display-permission flags.

### 3. Run in development mode

Start the FastAPI backend and Vite dev server in separate terminals:

```bash
# Terminal 1 — FastAPI backend (http://127.0.0.1:4185)
npm run backend

# Terminal 2 — Vite frontend (http://127.0.0.1:4173, proxies /api and /ws)
npm run dev
```

On Windows, a single-command launcher builds and serves everything from port `4185`:

```powershell
npm run stocksAI        # production build + serve on http://127.0.0.1:4185
npm run stocksAI:dev    # separate backend + Vite hot-reload windows
```

### 4. Open the workspaces

| Workspace | URL (Dev `:4173` / Prod `:4185`) |
| --- | --- |
| Landing Page | `/` |
| Market Terminal | `/terminal.html` |
| Backtesting Terminal | `/backtest.html` |
| Portfolio Research | `/portfolio.html` |
| Maritime Research | `/maritime.html` |

### 5. Run tests & production build

```bash
npm run validate:structure   # enforces repo layout policy (runs in CI)
npm test                     # JavaScript unit tests (tests/unit/)
npm run test:py              # Python backend tests (tests/backend/, hermetic)
npm run build                # production Vite bundle → dist/
```

End-to-end Playwright suites (require a running app + Chromium):

```bash
node tests/e2e/app.e2e.mjs
node tests/e2e/backtest.e2e.mjs
node tests/e2e/recovery.e2e.mjs
```

---

## Repository Structure

```text
stocksAI/
├── index.html · terminal.html · backtest.html · portfolio.html · maritime.html
├── frontend/                  # All browser source code
│   ├── app/shell/             # Shared rail, command palette, shortcuts, status bar
│   ├── home/                  # Cinematic React + Three.js landing page
│   ├── terminal/              # Market terminal desk, watchlist, alerts, AI, instrument panels
│   ├── backtesting/           # Backtesting controller and views/ (one file per tab)
│   ├── portfolio/             # Multi-asset portfolio workspace
│   ├── maritime/              # World map, ports, chokepoints, and AIS client
│   ├── tutorial/              # driver.js guided tours
│   ├── components/            # Shared UI and Canvas/SVG charting engine
│   ├── services/              # Backend API clients (market-data.js, instrument-data.js)
│   ├── lib/                   # Pure calculation modules (quant/, analysis/, portfolio.js)
│   ├── research/validation/   # Dormant results UI for backend research records
│   └── styles/                # Canonical design tokens, base styles, workspace theme
├── backend/                   # FastAPI server, provider failover, AI gateway, research engine
│   ├── server.py              # REST routes, /ws/quotes WebSocket Hub, static dist/ serving
│   ├── ai_gateway.py          # Server-side FreeLLMAPI client and JSON validator
│   ├── providers/             # Market-data adapters, circuit breaker, instruments, AIS
│   └── research/              # Reproducible experiment & validation engine (v1.1.0)
├── api/index.py               # Vercel serverless entry point
├── scripts/                   # qa/ (structure & audit scripts) + utilities/ (launchers)
├── tests/                     # unit/ · backend/ · e2e/ · fixtures/
├── docs/                      # Architecture, design system, education JSON, integrations
├── public/                    # Static font/library license assets
├── MASTER_KEY.md              # Single master reference for the entire codebase
└── START_HERE.md              # Quick orientation and file lookup map
```

For file-by-file responsibilities and import relationships, see [`docs/PROJECT_DIRECTORY_GUIDE.md`](docs/PROJECT_DIRECTORY_GUIDE.md) and [`docs/FILE_REFERENCE.md`](docs/FILE_REFERENCE.md).

---

## Engineering Reliability & Testing

| Area | Verified Implementation |
| --- | --- |
| **Provider failover & caching** | Automatic failover chains, per-interval TTL chart cache, 15 s quote cache, in-flight request deduplication, 25 s deadline, and 3-failure / 120 s circuit breaker (`backend/providers/manager.py`). |
| **Freshness classification** | Every market-data payload explicitly declares `live`, `delayed`, `cached`, `stale`, or `end-of-day`. |
| **Honest error handling** | Total outages return HTTP `404` / `502` with per-provider reasons; no synthetic prices are substituted. `STOCKSAI_OFFLINE=1` allows deterministic outage testing. |
| **Credential protection** | All provider, AIS, and AI gateway API keys live exclusively in server-side environment variables (`.env`), never bundled into browser code. |
| **CI verification** | GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs `npm ci`, `npm run validate:structure`, `npm run build`, and `npm test` on every push and pull request. |
| **Test suite** | **16** JS unit test files (`tests/unit/`), **7** hermetic Python backend test modules (`tests/backend/`), and **8** Playwright E2E scripts (`tests/e2e/`). Cross-language parity is locked via `tests/fixtures/ema_parity.json`. |

---

## Limitations and Transparency

- **Market data delays:** Keyless Yahoo Finance and Nasdaq feeds are delayed and rate-limited. Real-time quotes and tick WebSockets require optional Finnhub or Twelve Data API keys.
- **No brokerage execution:** Paper trading and replay operate purely against simulated virtual accounts stored locally in the browser (`localStorage`). No real orders are ever placed.
- **Backtesting assumptions:** Historical simulations simplify fills using OHLC bars, fixed basis-point slippage/spreads, and deterministic intrabar ordering. Results do not guarantee future performance and exclude borrow fees, market impact, and corporate-action edge cases.
- **Order flow estimates:** Without a tick/Level-2 provider, the terminal's order-flow panel explicitly labels buy/sell volume splits as OHLCV-based estimates rather than aggressor-tagged tape data.
- **AI analysis limitations:** Optional LLM commentary (`FreeLLMAPI`) interprets recent chart candles only; it is rate-limited (8 req/min/IP), validates output schema strictly, and falls back to deterministic technical observations on error.
- **Serverless WebSockets:** On Vercel (`api/index.py`), serverless functions cannot hold persistent WebSockets, so the terminal automatically falls back to polling `/api/summary`.
- **Dormant module:** `frontend/research/validation/` (results UI for backend `/api/research/*` experiment records) is preserved in the repository but not currently mounted in navigation.
- **Local-only alerts & persistence:** Watchlists, price alerts, drawings, strategies, paper accounts, and portfolio allocations are saved in browser `localStorage` with no server-side user accounts.

> **Disclaimer:** stocksAI is built for **educational, software engineering, and quantitative research purposes only**. Nothing displayed, simulated, or generated by this software constitutes financial, investment, legal, or tax advice.

---

## Documentation Navigation

| Document | Description |
| --- | --- |
| [`MASTER_KEY.md`](MASTER_KEY.md) | Master architectural & operational reference for the whole repository |
| [`START_HERE.md`](START_HERE.md) | Quick orientation and "I want to change X, where do I go?" lookup |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Full system architecture, layering rules, state keys, and Mermaid diagrams |
| [`docs/PROJECT_DIRECTORY_GUIDE.md`](docs/PROJECT_DIRECTORY_GUIDE.md) | Purpose and boundaries of every folder |
| [`docs/FILE_REFERENCE.md`](docs/FILE_REFERENCE.md) | Per-file reference with consumers and dependencies |
| [`docs/architecture/BACKTEST_TERMINAL.md`](docs/architecture/BACKTEST_TERMINAL.md) | Backtesting terminal design and execution specification |
| [`docs/architecture/MARKET_DATA_ARCHITECTURE.md`](docs/architecture/MARKET_DATA_ARCHITECTURE.md) | Provider failover, normalization, caching, and freshness contract |
| [`docs/architecture/INSTRUMENT_INTELLIGENCE.md`](docs/architecture/INSTRUMENT_INTELLIGENCE.md) | Fundamentals, news, EDGAR, events, and source display permissions |
| [`docs/architecture/RESEARCH_ENGINE.md`](docs/architecture/RESEARCH_ENGINE.md) | Server-side reproducible research & validation engine v1.1.0 |
| [`docs/integrations/FREELLMAPI_INTEGRATION.md`](docs/integrations/FREELLMAPI_INTEGRATION.md) | Optional FreeLLMAPI gateway setup and routing |
| [`docs/deployment/DEPLOYMENT.md`](docs/deployment/DEPLOYMENT.md) | Production and Vercel deployment instructions |
| [`docs/design/design.md`](docs/design/design.md) | Visual design tokens, typography, and layout system |
| [`docs/development/TUTORIAL_SYSTEM.md`](docs/development/TUTORIAL_SYSTEM.md) | Guided tour architecture and lesson schema |
| [`tests/README.md`](tests/README.md) | Unit, backend, E2E, and parity testing guide |
