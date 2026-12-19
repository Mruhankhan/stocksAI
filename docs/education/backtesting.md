# Backtesting education

The eight workspaces share one active strategy. Open them at
`/backtest.html?tab=<name>`. The tab buttons are `#tab-<name>`, and their
panels are `#panel-<name>`. The tour specifications live in
`docs/education/backtesting.json`.

## Strategy

Start with `#bt-preset`, then inspect `#bt-rules-title`. Each
`[data-rule]` group has conditions, All/Any logic, and an
`[data-add]` button. Operand and comparison controls use
`[data-operand]` and `[data-path]`. The inspector sets the market,
dates, direction, sizing, stops, costs and fill assumptions. Explain
how changing these affects the simulation. The library
(`#bt-library-title`, `#bt-lib-save`) saves configurations locally.
Validation warns about incomplete or optimistic settings. The engine
uses closed candles, models costs and assumes the stop first when both
stop and target are reached within a bar.

## Explorer

Use `[data-range]` to change the visible window, `[data-tool]` for
drawings, `[data-study]` for overlays and `#ex-osc` for RSI or MACD.
Inspect a specific date with `#ex-inspect-form`. Historical coverage
depends on the provider and timeframe. Without candles the chart shows
an unavailable-data message.

## Backtest

Run with `#bt-run` after checking the strategy. A successful run
populates `#bt-res-chart`, `#bt-res-equity`, `#bt-res-dd` and
`#bt-res-trades`. Entry/exit markers and selectable trade rows help
explain fills. Sort with `[data-sort]` and export with
`[data-export]`. Experiment history is stored in the browser.
Historical data must load successfully before results can be produced.

## Replay

Set a starting date and capital in `#rp-setup` and start replay.
With a session active, use `[data-act="step"]`, `[data-act="play"]`
and `#rp-speed` to reveal bars. `#rp-chart` shows revealed history.
The `#rp-ticket` form places simulated orders and `#rp-journal`
records activity. Save or resume a session using the corresponding
controls. Historical candles are required and reloaded when resuming.

## Analytics

Run a backtest before opening analytics. `#an-metrics` summarizes
performance, `#an-monthly` groups returns by month, and `#an-dist`
shows distributions. Rolling measures need enough observations.
Examine trade counts and sample size alongside return and risk ratios.

## Risk

Run a backtest first. `#rk-top` reports historical VaR and CVaR,
drawdown and a qualified risk-of-ruin estimate when available.
`#rk-under` shows distance from the running equity peak and
`#rk-exposure` separates long and short exposure. Historical tail
estimates depend on the sample and are not forecasts. The strategy
uses one symbol, so diversification across names is not modeled here.

## Optimize

In `#op-form`, select up to three parameters using `[data-param]`
and set ranges. Choose grid or random search with `#op-mode` and
the ranking measure with `#op-objective`. `#op-go` starts the
search; `#op-cancel` cancels it. Set folds and rolling or anchored
windows for `#op-wf-go`. Compare training and test results before
using `#op-apply` to update the strategy. Searches require historical
data and are bounded by trial limits.

## Paper trading

`#pp-summary` and `#pp-equity` describe the simulated account.
Use `#pp-ticket` to select side, order type and quantity, then
submit a simulated order. Review `#pp-orders`, `#pp-positions`
and `#pp-fills`. Orders can wait for regular market hours, and
execution depends on available delayed quotes. The account never
routes orders to a broker. `#pp-reset` resets the simulated account.

## Verification

Headless Chrome on the local Vite server opened each of the eight
tabs and confirmed the selected tab and visible panel. Strategy,
explorer, results, replay, analytics, risk, optimization and paper
panels rendered. The local market-data API was unavailable during
this check, so successful data loading, result calculation, replay
execution, optimization and quote-based fills were not verified.
Control behavior and metrics above were inspected in the source.

## Metric and workflow inventory

### Strategy assumptions

The name, preset, symbol and interval establish the experiment.
The date range controls the trading window. Each rule uses indicator
or numeric operands and a comparison. All combines conditions with
AND, Any with OR. Direction controls long and short groups. Position
sizing can use risk percentage, equity percentage or fixed notional.
Risk percentage requires a stop. Max positions allows adding on
later signals. Stop-loss, take-profit and trailing stop values of
zero disable those controls. Commission, slippage and spread model
execution costs. Next-open execution uses the next candle; signal-close
execution may be optimistic. The local library supports save, copy,
load, duplicate and delete.

### Backtest and explorer

The explorer supports visible ranges, trend/level/box drawings,
study overlays, oscillator selection and date inspection. Backtest
results link trade markers to trade rows. Equity comparison and
drawdown charts provide context for headline performance. Trade
sorting, paging, CSV/JSON export and saved-run comparison are
available after a successful run.

### Replay execution

Choose start date, starting cash and short-selling permission.
Play, pause, step, restart, advance ten bars or jump forward.
Speed and pause-on-fill control the pace. Orders are simulated
from the next candle, with market orders at its open and spread
and slippage from the active strategy. A position can receive
stop-loss and take-profit brackets. Orders, account equity and
journal provide a record. Saved sessions retain order and position
state and reload candles from the provider on resume.

### Analytics interpretation

Returns include initial capital, final equity, net profit, total
return, CAGR, annualized return and span. Benchmark and excess
return depend on benchmark availability. Annualized volatility
measures dispersion. Sharpe uses overall variability, Sortino uses
downside variability and Calmar relates annualized return to maximum
drawdown. Longest drawdown measures time below a prior peak. Beta,
annualized alpha and information ratio describe benchmark-relative
behavior. Short samples may make ratios unreliable.

Trade count and win rate describe frequency and winning fraction.
Profit factor compares gross gains with gross losses. Expectancy
is average profit per trade. Average win, average loss, payoff ratio,
best and worst trade show outcome size. Holding bars/days, maximum
win/loss streaks, exposure, annual turnover and costs describe
trading behavior. Monthly heatmaps use New York dates and can
include partial months. Distributions cover trade return, daily
return, holding period and trade P&L. Breakdowns group by side,
entry weekday and exit reason. Rolling charts require sufficient
history and rolling win rate requires at least 20 closed trades.

### Risk interpretation

Historical VaR is a loss threshold at a stated confidence level.
CVaR summarizes losses beyond that threshold. The view reports
95% and 99% values, daily observation count and a dollar estimate
at final equity. Drawdown reports peak-to-trough loss, duration,
worst one-, five- and 21-day windows. The underwater curve and
episode table identify recovery dates. Exposure is shown by side.
The risk-of-ruin estimate depends on assumptions and trade sample
size. Correlation needs additional series. Concentration reflects
the single-symbol strategy.

### Optimization interpretation

Select up to three tunable parameters, their ranges and step sizes.
Grid search enumerates combinations, while random search samples
them. The objective ranks candidates and minimum trades filters
weak samples. The chronological training share separates training
from test history. Walk-forward uses rolling or anchored windows.
Review diagnostics and out-of-sample results before applying a
candidate. A strong in-sample result alone cannot establish future
performance. Search is bounded and runs in a cancellable worker.

### Paper account

The account shows equity, return, cash, buying power, gross
exposure and realized/unrealized P&L. Enter symbol, side, type,
quantity and any required limit or stop prices. Optional protective
levels can be set on the ticket. Working orders can be cancelled,
positions closed and order history inspected. Delayed quote
availability and session rules affect fills. Outside-hours fills
can be enabled explicitly at the last delayed price. Resetting
the account clears its simulated state. Storage is browser-local.
