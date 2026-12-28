<div align="center">

# stocksAI

**New to the codebase? Start with [`MASTER_KEY.md`](MASTER_KEY.md)** — the
single master file explaining the whole project — or
[`START_HERE.md`](START_HERE.md), the quick orientation map.

Deeper documentation:

- [`docs/PROJECT_DIRECTORY_GUIDE.md`](docs/PROJECT_DIRECTORY_GUIDE.md) — what every folder is for
- [`docs/FILE_REFERENCE.md`](docs/FILE_REFERENCE.md) — what every source file does
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — how frontend, backend, market data, AI and the quant engines communicate
- [`docs/architecture/PROJECT_STRUCTURE.md`](docs/architecture/PROJECT_STRUCTURE.md) — structural policy and import aliases

**AUREON — Quantitative Market Intelligence & Research Platform**

Open **Terminal → Instrument** for Overview, News, Fundamentals and Events.
The header's news icon opens a separate reader for the selected symbol, markets,
watchlist and economic calendar. The default local experience needs no API keys.
See [instrument coverage and source permissions](docs/architecture/INSTRUMENT_INTELLIGENCE.md)
for supported datasets, optional configuration and live checks.


Real-provider market charting, rule-based historical backtesting, portfolio risk analytics, and optional AI-assisted chart commentary — built around strict data honesty and zero fabricated prices.

<p>
  <img alt="Node.js 20.19+ / 22.12+" src="https://img.shields.io/badge/Node.js-20.19%2B%20%7C%2022.12%2B-1a1f26?style=flat-square&logo=node.js&logoColor=b9f27c">
  <img alt="Python 3.12+" src="https://img.shields.io/badge/Python-3.12%2B-1a1f26?style=flat-square&logo=python&logoColor=b9f27c">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-Backend-1a1f26?style=flat-square&logo=fastapi&logoColor=b9f27c">
  <img alt="Vite 8.4" src="https://img.shields.io/badge/Vite-8.4-1a1f26?style=flat-square&logo=vite&logoColor=b9f27c">
  <img alt="React 19 + Three.js" src="https://img.shields.io/badge/React%2019%20%2B%20Three.js-Landing-1a1f26?style=flat-square">
</p>

<p>
  <a href="https://stocksai-pied.vercel.app/"><strong>Live Demo</strong></a> ·
  <a href="https://stocksai-pied.vercel.app/terminal.html"><strong>Terminal</strong></a> ·
  <a href="https://stocksai-pied.vercel.app/backtest.html"><strong>Backtesting</strong></a> ·
  <a href="https://stocksai-pied.vercel.app/portfolio.html"><strong>Portfolio</strong></a> ·
  <a href="https://stocksai-pied.vercel.app/maritime.html"><strong>Maritime</strong></a> ·
  <a href="#getting-started"><strong>Quick Start</strong></a>
</p>

<br>

<img src="docs/assets/screenshots/terminal-desktop.png" alt="stocksAI AUREON Command Center showing AAPL candlestick chart, EMA 9/21, RSI 14, MACD, sector heatmap, backtest results, instrument overview, allocation, and correlation matrix" width="100%">

<sub><strong>AUREON Command Center</strong> (<code>/terminal.html</code>) - Real market data, multi-indicator charting, sector heatmap, embedded backtest summary, instrument fundamentals, and correlation matrix in one workspace. Screenshots in this README are illustrative captures; the live demo is the source of truth for the current interface.</sub>

</div>

---

## Table of Contents

- [Why stocksAI](#why-stocksai)
- [Workspaces & Visual Showcase](#workspaces--visual-showcase)
- [Example Research Workflow](#example-research-workflow)
- [Quantitative Methodology](#quantitative-methodology)
- [System Architecture](#system-architecture)
- [Technology Stack](#technology-stack)
- [Getting Started](#getting-started)
- [Repository Structure](#repository-structure)
- [Reliability & Testing](#reliability--testing)
- [Limitations & Disclaimer](#limitations--disclaimer)
- [Documentation](#documentation)

---

## Why stocksAI

Most retail stock tools either hide strategy assumptions behind optimistic defaults or lock multi-asset risk analytics behind paid tiers. **stocksAI** brings institutional-style market charting, causal backtesting, and portfolio risk analysis into a single open-source web platform that works out of the box with **zero required API keys**.

- **Real data only:** Outside the clearly labeled illustrative homepage demo, stocksAI never invents prices or vessel traffic. Every quote carries an explicit freshness label (`LIVE`, `DELAYED`, `CACHED`, `STALE`, or `END-OF-DAY`).
- **Honest missing values:** Undefined metrics render as `—` rather than `0`, and insufficient sample sizes are flagged explicitly.
- **Browser & server parity:** Quantitative calculations in JavaScript (`frontend/lib/quant/`) and Python (`backend/research/`) are parity-locked against golden test fixtures.

---

## Workspaces & Visual Showcase

| Workspace | Live Link | Primary Focus |
| --- | --- | --- |
| **Research Home** | [`/`](https://stocksai-pied.vercel.app/) | 3D React + Three.js introduction and illustrative strategy workbench |
| **Market Terminal** | [`/terminal.html`](https://stocksai-pied.vercel.app/terminal.html) | Multi-timeframe candlestick charting, sector heatmap, watchlist, news, fundamentals, and AI analysis |
| **Backtesting** | [`/backtest.html`](https://stocksai-pied.vercel.app/backtest.html) | Visual rule builder, historical simulation, analytics, tail risk, walk-forward optimization and replay |
| **Paper trading** | [`/paper.html`](https://stocksai-pied.vercel.app/paper.html) | Simulated account, positions, orders and history |
| **Portfolio** | [`/portfolio.html`](https://stocksai-pied.vercel.app/portfolio.html) | Multi-asset allocation, equity/drawdown vs. benchmark, correlation matrix, and diversification metrics |
| **Maritime** | [`/maritime.html`](https://stocksai-pied.vercel.app/maritime.html) | Global chokepoints, optional live AIS vessel tracking, and delayed energy/shipping quotes |

### Backtesting Results & Performance Analytics (`/backtest.html`)

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/backtest-results.png" alt="Backtesting terminal results tab showing AAPL EMA trend + RSI filter backtest, executed trades on candles, equity vs benchmark, drawdown, and trade history" width="100%">
      <p><strong>Backtest Results &amp; Trade Log</strong><br>
      Simulates rule-based strategies on adjusted daily history with next-bar open fills, slippage, and commissions. Displays entry/exit markers on candles, equity vs. SPY benchmark, drawdown, and per-trade MAE/MFE.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/backtest-analytics.png" alt="Backtesting analytics tab showing returns, Sharpe, Sortino, Calmar, trade statistics, and monthly returns heatmap" width="100%">
      <p><strong>Performance Analytics &amp; Monthly Heatmap</strong><br>
      Breaks down total return, CAGR, Sharpe, Sortino, Calmar, profit factor, expectancy, and a year-by-month return heatmap to expose regime sensitivity.</p>
    </td>
  </tr>
</table>

### Portfolio Risk & Cinematic Homepage

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/portfolio-desktop.png" alt="Portfolio research dashboard showing SPY/QQQ/GLD allocation donut, equity vs SPY curve, drawdown, risk metrics, correlation matrix, and diversification stats" width="100%">
      <p><strong>Portfolio Risk &amp; Correlation (<code>/portfolio.html</code>)</strong><br>
      Computes normalized weights, equity and drawdown curves vs. a benchmark, pairwise daily return correlation, HHI concentration, diversification ratio, and asset-level risk share.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/home-desktop.png" alt="stocksAI cinematic 3D landing page built with React, Three.js, and GSAP" width="100%">
      <p><strong>Cinematic Landing Experience (<code>/</code>)</strong><br>
      Scroll-choreographed React + Three.js introduction explaining how market structure, strategy rules, risk controls, and validation fit together.</p>
    </td>
  </tr>
</table>

### Maritime Intelligence & Responsive Mobile Layouts

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/maritime-desktop.png" alt="Maritime research workspace with Natural Earth map, chokepoints, AIS capability panel, and delayed energy futures" width="100%">
      <p><strong>Maritime Research (<code>/maritime.html</code>)</strong><br>
      Interactive map with major ports and chokepoints, keyless Open Waters and Fintraffic AIS reports, and delayed energy/tanker quotes.</p>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/screenshots/terminal-mobile.png" alt="Mobile market terminal at 390px" width="190">
      <img src="docs/assets/screenshots/backtest-mobile.png" alt="Mobile backtesting terminal at 390px" width="190">
      <p><strong>Responsive Mobile Workspaces (<code>390px</code>)</strong><br>
      Off-canvas navigation drawer, compact search, touch-friendly timeframe controls, and full-width charts.</p>
    </td>
  </tr>
</table>

---

## Example Research Workflow

A typical end-to-end research session in stocksAI takes four steps:

1. **Inspect the market (`/terminal.html`):** Search `AAPL`, review the `5m` or `1D` candlestick chart with `EMA 9/21`, `RSI`, and `MACD`, and check sector performance in the heatmap.
2. **Test a rule (`/backtest.html`):** Click **Backtest** to open `AAPL` in the Strategy Builder, select the `EMA trend + RSI filter` preset, set realistic slippage/commission (`4 bps/side`), and press `Ctrl+Enter` to run.
3. **Evaluate risk (`/backtest.html` → `Analytics` / `Risk`):** Inspect the equity curve, monthly return heatmap, maximum drawdown, and 1-day `VaR`/`CVaR` rather than looking only at total return.
4. **Check portfolio impact (`/portfolio.html`):** Add `SPY`, `QQQ`, and `GLD`, press **Build report**, and inspect the correlation matrix and risk share to see how assets behave together.

---

## Quantitative Methodology

**Historical simulations evaluate how rules would have behaved on past prices — they are not forecasts of future returns.**

- **Causal execution:** Indicators are evaluated strictly on completed bar $t$ and earlier bars. Orders default to the next bar's open (`nextOpen`) to prevent look-ahead bias.
- **Realistic costs & risk:** Every fill applies configurable commissions, slippage, and half-spread, with stop-losses evaluated before take-profit targets on intrabar touches.
- **Walk-forward & out-of-sample validation:** Chronological train/test splits and rolling/anchored walk-forward folds separate parameter search from evaluation to expose overfitting.

<details>
<summary><strong>Mathematical Specifications (Returns, Indicators, Risk, Portfolio Math, and Monte Carlo)</strong></summary>

Source of truth: [`frontend/lib/quant/metrics.js`](frontend/lib/quant/metrics.js) ($N = 252$ trading days/year, $r_f = 0$, $\alpha = 0.95$).

- **CAGR:** $\text{CAGR} = \left(\frac{V_{\text{final}}}{V_{\text{initial}}}\right)^{\frac{1}{T}} - 1$
- **Simple bar return:** $r_t = \frac{P_t}{P_{t-1}} - 1$. Strategy equity compounds after costs: $V_t = V_{t-1}(1+r_t)-C_t$, where $C_t$ includes commissions and slippage.
- **Log return:** $g_t = \ln(P_t/P_{t-1})$. Log returns are additive across time, while simple returns are the values used for portfolio wealth and trade accounting.
- **EMA:** $\text{EMA}_t = \alpha P_t + (1-\alpha)\text{EMA}_{t-1}$, with $\alpha = 2/(m+1)$ for period $m$. A crossover signal is evaluated only after bar $t$ closes and filled on the next eligible bar.
- **Sharpe Ratio:** $\text{Sharpe} = \frac{\bar{r}_e}{\sigma(r_e)} \sqrt{252}$ (sample standard deviation $n - 1$)
- **Sortino Ratio:** $\text{Sortino} = \frac{\bar{r}_e}{\sqrt{\frac{1}{n-1}\sum_{t=1}^{n}\min(0, r_{e,t})^2}} \sqrt{252}$
- **Maximum Drawdown:** $\text{Max DD} = \max_{t}\left(1 - \frac{V_t}{\max_{s \le t} V_s}\right)$
- **Historical VaR & CVaR:** For sorted daily returns $r_{(1)} \le \dots \le r_{(n)}$ and $k = \max(0, \lceil(1-\alpha)n\rceil - 1)$:
  $$\text{VaR}_\alpha = -r_{(k)}, \quad \text{CVaR}_\alpha = -\frac{1}{k+1}\sum_{i=0}^{k} r_{(i)}$$
- **Portfolio Analytics (`frontend/lib/portfolio.js`):** Inner-joins daily return timestamps, then computes Pearson correlation, covariance matrix, portfolio volatility $\sqrt{w^T \Sigma w \cdot 252}$, Herfindahl-Hirschman Index ($\text{HHI} = \sum w_i^2$), effective positions ($1/\text{HHI}$), diversification ratio, and variance risk share.
- **Portfolio return and risk:** For normalized weights $w$ with $\sum_i w_i=1$, $r_{p,t}=\sum_i w_i r_{i,t}$, $\mathbb{E}[r_p]=w^T\mu$, and annualized volatility is $\sigma_p=\sqrt{252\,w^T\Sigma w}$. The covariance matrix is built from aligned asset returns, so missing dates are not silently treated as zero returns.
- **Monte Carlo path model:** A simulated wealth path is $V_t=V_0\prod_{j=1}^{t}(1+r_j^{*})$, where $r_j^{*}$ is sampled from the selected historical return set or model. The output is a distribution of outcomes—not a prediction—and is sensitive to the sampling window, dependence assumptions, costs, and tail behavior.
- **Bootstrap uncertainty:** For a statistic $\hat{\theta}$, repeated resampled paths produce an empirical interval $[q_{0.025}(\hat{\theta}),q_{0.975}(\hat{\theta})]$. This measures instability in the sample; it does not turn backtest results into guaranteed future performance.
- **Risk of Ruin (`estimateRiskOfRuin`):** Explicitly labeled as an illustrative gambler's-ruin heuristic, not a probability guarantee.

</details>

---

## System Architecture

```mermaid
graph LR
  subgraph Browser["Browser (Vite dist/ or :4173)"]
    UI["5 HTML Workspaces<br/>shell · charts · quant/"]
    SVC["API Clients<br/>market-data · instrument-data"]
    UI --> SVC
  end

  subgraph Backend["FastAPI Backend (:4185)"]
    API["REST /api/* &amp; WS /ws/quotes"]
    MGR["ProviderManager<br/>failover · TTL cache · circuit breaker"]
    RES["Research Engine v1.1.0<br/>AI Gateway (FreeLLMAPI)"]
    API --> MGR
    API --> RES
  end

  EXT["Yahoo · Nasdaq (keyless)<br/>Twelve Data · Massive · Finnhub · Stooq · Fintraffic"]

  SVC -- "REST &amp; WebSocket" --> API
  MGR --> EXT
```

```mermaid
graph LR
  subgraph Candles["Candle Failover Chain"]
    TD["Twelve Data*"] --> MA["Massive*"] --> FH["Finnhub*"] --> YH["Yahoo (keyless)"] --> NQ["Nasdaq (1D/1W/1M)"] --> ST["Stooq**"]
  end
  subgraph Quotes["Quote Failover Chain"]
    FH2["Finnhub*"] --> TD2["Twelve Data*"] --> YH2["Yahoo (keyless)"] --> NQ2["Nasdaq (keyless)"] --> CD["1D Chart"]
  end
```

<sub><code>*</code> Optional keyed providers (<code>.env</code>). <code>**</code> Requires <code>STOOQ_API_KEY</code>. Circuit breaker opens for 120 s after 3 consecutive provider failures.</sub>

---

## Technology Stack

| Technology | Purpose | Where Used |
| --- | --- | --- |
| **JavaScript (ES Modules)** | UI state, Canvas charting, pure quantitative engines, Web Worker optimization | `frontend/`, `tests/unit/` |
| **React 19 + Three.js + GSAP** | 3D landing scene and scroll-choreographed story | `frontend/home/` |
| **HTML5 Canvas 2D + lightweight-charts + dockview** | High-DPI candlestick charts, drawings, supplemental research charts, dockable panels | `frontend/components/charts/`, `frontend/terminal/` |
| **driver.js** | Interactive spotlight onboarding tours | `frontend/tutorial/` |
| **Vite 8.4** | Multi-page bundler, subpath aliases (`#app`, `#components`, `#lib`, `#services`, `#styles`), dev proxy | `vite.config.js`, `package.json` |
| **Python 3.12+ & FastAPI** | REST API, WebSocket quote hub, provider failover, research engine, static serving | `backend/`, `api/index.py` |
| **Playwright** | End-to-end browser verification | `tests/e2e/` |
| **Vercel Serverless** | Static `dist/` hosting + `/api/*` rewrite (polls `/api/summary` instead of WS) | `vercel.json`, `api/index.py` |

---

## Getting Started

### Prerequisites

- **Node.js** `20.19+` or `22.12+` (required by Vite 8)
- **Python** `3.12+`

### 1. Clone & install

```bash
git clone https://github.com/Mruhankhan/stocksAI.git
cd stocksAI

npm install
python -m pip install -r requirements.txt
```

### 2. Environment variables (optional)

No API keys are required — Yahoo Finance and Nasdaq work keyless. Copy `.env.example` to `.env` only if you want optional providers:

```bash
cp .env.example .env
```

<details>
<summary><strong>Optional API Keys (.env)</strong></summary>

| Variable | Purpose |
| --- | --- |
| `TWELVEDATA_API_KEY` | Primary historical OHLCV & quote provider |
| `MASSIVE_API_KEY` | Secondary historical provider (native `10m` bars) |
| `FINNHUB_API_KEY` | Real-time quotes and WebSocket trades |
| `STOOQ_API_KEY` | Daily/weekly/monthly historical fallback |
| `FREELLMAPI_API_KEY` / `FREELLMAPI_BASE_URL` | Server-side AI gateway for `/api/ai/analyze` |
| `STOCKSAI_RESEARCH_STORE` | Directory for saving research experiments as JSON |

</details>

### 3. Run locally

```bash
# Terminal 1 — FastAPI backend (http://127.0.0.1:4185)
npm run backend

# Terminal 2 — Vite dev server (http://127.0.0.1:4173, proxies /api and /ws)
npm run dev
```

Windows one-command launcher:

```powershell
npm run stocksAI        # build + serve on http://127.0.0.1:4185
npm run stocksAI:dev    # separate backend + Vite hot-reload windows
```

### 4. Test & build

```bash
npm run validate:structure   # repository layout policy (runs in CI)
npm test                     # JavaScript unit tests (tests/unit/)
npm run test:py              # Python backend tests (tests/backend/, hermetic)
npm run build                # production bundle → dist/
```

---

## Repository Structure

stocksAI/
├── index.html · terminal.html · backtest.html · paper.html · portfolio.html · maritime.html
├── frontend/                  # Browser source (app/shell, home, terminal, backtesting, portfolio, maritime, tutorial, components, services, lib, styles)
├── backend/                   # FastAPI server, provider failover, AI gateway, research validation engine
├── api/index.py               # Vercel serverless entry point
├── scripts/                   # qa/ (structure & audit scripts) + utilities/ (launchers)
├── tests/                     # unit/ · backend/ · e2e/ · fixtures/
├── docs/                      # Architecture, design system, education JSON, screenshots, guides
├── MASTER_KEY.md              # Single master reference for the entire codebase
└── START_HERE.md              # Quick orientation and file lookup map
```

See [`docs/PROJECT_DIRECTORY_GUIDE.md`](docs/PROJECT_DIRECTORY_GUIDE.md) and [`docs/FILE_REFERENCE.md`](docs/FILE_REFERENCE.md) for file-by-file details.

The JavaScript tests cover candle aggregation, EMA/VWAP calculations, technical snapshots, and the backtesting engine: deterministic entries and exits at the next open, intrabar stop-loss/take-profit fills (including gaps, same-candle protective exits, and stop-before-target ordering), fee and slippage accounting, position sizing, equity identities, end-of-data liquidation, input validation, wrapper compatibility with the homepage contracts, and hand-computed performance metrics. Python tests cover the market-data providers and failover chain, symbol normalisation, timestamp alignment, freshness labels, the quantitative research engine (`docs/architecture/RESEARCH_ENGINE.md`), structured AI responses, credential-safe status, and input validation. `scripts/qa/browser-check.mjs` is an older Puppeteer screenshot check that drives an installed Chrome (`CHROME_PATH`).

---

## Reliability & Testing

- **Provider resilience:** Failover chains, per-interval TTL caching, 15 s quote cache, in-flight deduplication, 25 s deadline, and 3-failure / 120 s circuit breaker (`backend/providers/manager.py`).
- **Credential isolation:** All API keys stay in server-side `.env` variables, never exposed to browser bundles.
- **CI & automated tests:** GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs `npm ci`, `npm run validate:structure`, `npm run build`, and `npm test`. The repository includes **16** JS unit test files (`tests/unit/`), **7** hermetic Python test modules (`tests/backend/`), and **8** Playwright E2E scripts (`tests/e2e/`).

`scripts/utilities/multi_llm_stock_predictor.py` captures a chart screenshot every 15 minutes during regular US market hours, sends the same image concurrently to OpenAI and Gemini, then prints a strict 8-point consensus decision.

---

## Limitations & Disclaimer

- **Delayed keyless feeds:** Default Yahoo Finance and Nasdaq data are delayed and rate-limited; real-time ticks require optional Finnhub or Twelve Data keys.
- **Simulated execution only:** Replay and paper trading use local browser `localStorage` accounts — no real brokerage orders are placed.
- **Backtest simplifications:** Simulations use OHLC bars and fixed basis-point cost assumptions, excluding borrow fees and market impact.
- **Serverless WebSockets:** On Vercel, persistent WebSockets are unavailable, so the terminal automatically polls `/api/summary`.

> **Disclaimer:** stocksAI is for **educational, software engineering, and quantitative research purposes only**. Nothing displayed, simulated, or generated constitutes financial, investment, legal, or tax advice.

```powershell
python scripts/utilities/multi_llm_stock_predictor.py --once --mock --input-image .\captures\sample-chart.png
```

---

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

## Documentation

| Document | Description |
| --- | --- |
| [`MASTER_KEY.md`](MASTER_KEY.md) | Master architectural & operational reference |
| [`START_HERE.md`](START_HERE.md) | Quick orientation and file lookup |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | System architecture, layering, state keys, and Mermaid diagrams |
| [`docs/architecture/BACKTEST_TERMINAL.md`](docs/architecture/BACKTEST_TERMINAL.md) | Backtesting design and execution model |
| [`docs/architecture/MARKET_DATA_ARCHITECTURE.md`](docs/architecture/MARKET_DATA_ARCHITECTURE.md) | Provider failover, normalization, and freshness contract |
| [`docs/architecture/RESEARCH_ENGINE.md`](docs/architecture/RESEARCH_ENGINE.md) | Server-side research & validation engine v1.1.0 |
| [`docs/integrations/FREELLMAPI_INTEGRATION.md`](docs/integrations/FREELLMAPI_INTEGRATION.md) | Optional FreeLLMAPI gateway setup |
| [`docs/deployment/DEPLOYMENT.md`](docs/deployment/DEPLOYMENT.md) | Production and Vercel deployment guide |
| [`tests/README.md`](tests/README.md) | Unit, backend, E2E, and parity testing guide |
