# Backtesting terminal

`/backtest.html` (also `/backtest`) is a full-screen workspace for strategy research and simulated trading.
It replaces the small "Strategy backtest" modal that the terminal's **Backtest** button used to open.
The button now opens this page with the symbol and timeframe already on screen.

Nothing on this page talks to a broker.
Replay and paper orders are simulated in the browser.

## Layout

The header shows:

- the ticker, exchange and last price (a delayed quote, or the last close if no quote is available);
- the timeframe;
- the real data coverage (first candle, last candle and bar count);
- the candle-data status and provider (*Historical*, *Delayed*, *Cached*, *Live*, *Stale* or *Unavailable*), coloured by meaning;
- the market session;
- the run status;
- Save, Run backtest and Paper. On screens narrower than 900 px these move to a bar at the bottom of the screen.

Alt+1 to Alt+8 switch between the tabs, and Ctrl+Enter runs the backtest.
The visual design is described in `BACKTEST_DESIGN.md`.

The left rail summarises the active strategy and its last run.
Below 1200 px the rail becomes a one-line summary above the workspace; below 900 px it starts collapsed.

There are eight tabs:

| Tab | What it does |
| --- | --- |
| Strategy | Rule builder: indicators, AND/OR groups, long/short entry and exit, stop-loss, take-profit, trailing stop, sizing, max positions, costs, execution, dates, capital and benchmark. Also the strategy library (new, save, save as copy, load, duplicate, delete) and presets. |
| Explorer | Candles with zoom, pan and crosshair; OHLC data window; 1M to All range buttons; go to date; drawing tools (trend line, level, box); studies (EMA, SMA, Bollinger, VWAP, volume); RSI or MACD pane; backtest trade markers; data coverage; a "what happened on this date" inspector. |
| Backtest | Headline metrics; price chart with executed trades, stops and targets; equity vs benchmark; drawdown; warnings; a sortable, paged trade log (select a row to jump to it on the chart; CSV and JSON export); execution assumptions; data provenance with run id and hashes; experiment history with a side-by-side comparison of two runs and reload of a past setup. |
| Replay | Pick a start date and step through history one candle at a time. Controls: restart, step back, play/pause, step, +10, speed, jump forward to a date, pause on fills. Order ticket for market, limit, stop and stop-limit orders with bracket stop-loss and take-profit. Shows the account, orders, closed trades and a journal. Sessions can be saved and resumed. |
| Analytics | Full metric set grouped as returns, risk-adjusted and trades. Monthly return heatmap; distributions of trade return, daily return, holding period and trade P&L; long vs short; P&L by entry weekday; exit reasons; rolling return, volatility, drawdown and Sharpe. |
| Risk | Historical 1-day VaR and CVaR at 95% and 99%; drawdown statistics; worst 1, 5 and 21 days; risk of ruin (labelled as an estimate); underwater curve; exposure over time; largest drawdown episodes; daily return distribution with the VaR tail marked; correlation matrix; concentration and sizing. |
| Optimize | Grid or random search over up to three parameters, with a chronological train/test split. Includes an overfitting verdict and diagnostics, in-sample and out-of-sample heatmaps, the top trials, "apply best" (with a warning) and walk-forward (rolling or anchored). Runs in a Web Worker and can be cancelled. |
| Paper | Virtual account, $100,000 by default and resettable to any balance after confirmation. Market, limit, stop and stop-limit orders, with optional stop-loss and take-profit. Shows positions (with close), working orders (with cancel), order history, closed trades and equity history. Quotes are polled every 15 s. Stored in `localStorage`. |

## Code map

The engine has no DOM; the views only render and are kept separate from it.

| Path | Role |
| --- | --- |
| `frontend/lib/quant/indicators.js` | SMA, EMA, RSI (Wilder), MACD, Bollinger, ATR, session VWAP and price fields. All are causal: value *i* uses bars ≤ *i* only. |
| `frontend/lib/quant/strategy.js` | Strategy schema, presets, validation, and the rule compiler (`compileGroup`), with a shared indicator cache. |
| `frontend/lib/quant/backtest.js` | Rules engine `runStrategyBacktest` (see execution model below) and `cleanCandles`. |
| `frontend/lib/quant/analytics.js` | All performance and risk statistics, including the "insufficient data" guards. |
| `frontend/lib/quant/hash.js` | SHA-256 fingerprint: config hash, data hash, run id. |
| `frontend/lib/quant/optimize.js`, `optimize.worker.js` | Search, train/test, walk-forward, overfitting diagnostics. |
| `frontend/lib/quant/simbook.js` | Order book shared by replay and paper: net positions, four order types, brackets, buying-power check. |
| `frontend/lib/quant/replay.js` | `ReplaySession`: candles after the cursor are kept in a private field and never exposed. |
| `frontend/lib/quant/paper.js` | Paper account on top of `simbook`, with regular-session gating and persistence. |
| `frontend/backtesting/main.js` | Controller: shared state, data loading, run, header, rail and tabs. |
| `frontend/backtesting/history-data.js` | Loads candles from the existing endpoints, aggregates weekly/monthly bars, and fetches quotes and symbol search. |
| `frontend/backtesting/chart.js` | `ResearchChart` extends the existing `TerminalChart` with overlays, trade marks and levels. `SeriesChart` extends `LineChart` with a value formatter. |
| `frontend/backtesting/views/*.js` | One module per tab. |
| `frontend/backtesting/store.js` | `localStorage` persistence (keys below). |
| `frontend/backtesting/backtest.css` | Page styles and design tokens (graphite palette, IBM Plex). Only the backtest entry imports it, so the tokens on `html:root` do not reach other pages; the canvas charts read them from the document element. |

The old EMA engine `frontend/lib/quant/ema-crossover.js` is unchanged. Its tests and the homepage still use it.

## Data

- **Daily, weekly, monthly.**
  - Source: `GET /api/research/history?includeCandles=true` (adjusted daily bars from the provider chain, about 1995 onward for large US stocks).
  - Weekly and monthly bars are built from those daily bars.
  - Extra bars before the start date are loaded so indicators warm up on real past data.
  - Provenance (provider, adjustment, content hash, gaps) is shown in Explorer and Backtest.
- **Intraday (1m to 4h).**
  - Source: `GET /api/chart`.
  - History is limited to the provider's window, typically about 7 days for 1m, about 60 days for 5m–30m and about 2 years for 1h. The exact window comes from the provider.
  - When a range has no candles, the message gives the provider window.
  - Switching to intraday clears the daily date bounds.
- **Quotes.** `GET /api/summary`, shown with the provider's freshness label (normally `delayed`).
- **Symbol search.** `GET /api/symbols?q=`.

No prices are fabricated. If data cannot be loaded, the badge reads *Unavailable* and the error is shown. Nothing is substituted.

## Execution model (rules engine)

The same list appears in the UI under "Execution assumptions":

- **Signals.** Computed on closed candles only, from values at the signal bar and the bar before it.
- **Fills.** Market orders fill at the next candle's open. A "fill at signal close" option exists and is marked as optimistic.
- **Costs.** Each fill pays half the spread plus slippage against the trade, plus commission (bps and per-order).
- **Stops and targets.**
  - A gap fills at the open; otherwise the fill is at the level.
  - If both are touched in one candle, the stop is assumed to have hit first.
  - Trailing stops use completed candles only.
- **Accounting.** No leverage: gross exposure stays at or below equity. Shorts are cash-collateralised; borrow fees and short dividends are not modelled.
- **Positions.**
  - Fractional shares.
  - One new entry per candle, up to `maxPositions`.
  - An opposite signal reverses the position.
  - Positions still open at the end are closed at the last close, with a warning.
- **Annualised statistics are withheld when the data is too short.**
  - CAGR, annualised return and Calmar need at least 182 days.
  - Volatility, Sharpe, Sortino, VaR and beta need at least 30 daily returns.
  - In those cases the UI shows "—" with a note. This fixes the old modal's results on 3 days of 1-minute data, such as CAGR −100% and Sharpe −540.

## Reproducibility

Each run stores a canonical SHA-256 of the strategy (`configHash`) and of the cleaned candles (`dataHash`), and derives the `runId` from both.

The same configuration on the same data gives the same run id and the same trades.
The experiment history keeps the latest 40 runs with these hashes, and "Load setup" restores any of them.

## Replay and paper order timing

**Replay**

- An order placed while candle *i* is the latest visible candle is evaluated from candle *i + 1*.
- Market orders fill at that candle's open plus costs.
- You can step back only over candles with no order activity, so a decision can't be re-made with hindsight.

**Paper**

- Orders fill on the next delayed quote that satisfies them.
- Outside the regular session (09:30–16:00 New York, Monday–Friday) orders wait for the session.
- The exception is when "allow fills outside regular hours" is on. Those fills are labelled as outside hours.
- Exchange holidays are not detected.

## Persistence (`localStorage`)

| Key | Contents |
| --- | --- |
| `stocksai.bt.draft.v1` | Active strategy |
| `stocksai.bt.strategies.v1` | Saved strategies |
| `stocksai.bt.experiments.v1` | Run history (latest 40, downsampled equity) |
| `stocksai.bt.replays.v1` | Saved replay sessions (latest 20; candles are reloaded, not stored) |
| `stocksai.bt.ui.v1` | Last tab |
| `stocksai.paper.v1` | Paper account |

## Tests

- `node --test tests/unit/quant-engine.test.js tests/unit/quant-sim.test.js` checks the engine against hand-computed cases:
  - next-open fills, costs, gaps, stops before targets, trailing stops, shorts, reversals;
  - no-look-ahead checks, analytics guards and optimiser splits;
  - simbook order types, replay hiding and paper sessions.
- `node tests/e2e/backtest.e2e.mjs` (needs the backend and `npm run dev`) runs the 20 browser scenarios from the brief on real provider data. It also:
  - checks that every trade's P&L reconciles to price × quantity − costs;
  - checks that no fill happens on its own signal bar;
  - checks that the final equity equals capital plus the sum of trade P&L;
  - compares two runs and runs an optimisation and a walk-forward.

## Limitations

- **Data**
  - Intraday history is only as long as the provider window.
  - Yahoo and Nasdaq endpoints are unofficial, so personal research use only.
  - Daily bars are dividend- and split-adjusted; intraday bars are not.
- **Instruments.** Single-symbol strategies only. There is no portfolio of several symbols, and no sector or factor data, so concentration is shown as single-name.
- **Costs and market model.** Borrow fees, short dividends, market impact beyond fixed slippage, partial fills and exchange holidays are not modelled.
- **Storage.** Saved data lives in one browser. There is no account sync.
- **Python validation.** The server's statistical validation (`/api/research/experiment`: deflated Sharpe, PBO, Monte Carlo) supports only the EMA-crossover strategy and is not wired into this page yet. The unmounted panels in `frontend/research/validation/` are the extension point.
- **Data entitlements.** Real-time or full-depth intraday history would need a licensed feed such as Polygon, Databento or IEX Cloud. The provider layer in `docs/architecture/MARKET_DATA_ARCHITECTURE.md` is where one would be added.
