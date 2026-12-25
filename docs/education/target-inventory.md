# Tutorial target inventory

Generated with `node scripts/qa/education-inventory.mjs`. Each row maps a taught control or pane to its live selector. The lesson text is in the corresponding JSON and the supplemental lesson modules in `frontend/tutorial/`. Data-dependent controls use an explicit unavailable message when their prerequisites are missing.

Navigation, beginner and advanced paths are defined in `frontend/tutorial/tours.js`. They reuse workspace lessons and explain the rail, command palette and shortcuts.

## Shared shell and learning controls

| Pane or control | Selector | Teaching coverage |
| --- | --- | --- |
| Workspace rail and links | `#shell-rail` | Find your way around · Workspace navigation |
| Rail expansion | `#shell-rail-toggle` | Find your way around · Workspace navigation |
| Mobile navigation drawer | `#shell-menu-button` | Find your way around · Workspace navigation |
| Command trigger | `[data-shell-command]` | Find your way around · Search the command palette |
| Command search and results | `#shell-command-input, #shell-command-list` | Find your way around · Search the command palette |
| Shortcut reference | `[data-shell-help], .shell-help-dialog` | Find your way around · Keyboard shortcuts |
| Tutorials panel and workflow list | `[data-tour-help], .tour-menu` | Find your way around · Return to Tutorials |
| Resume and other tutorials | `.tour-menu` | Find your way around · Return to Tutorials |
| Onboarding choices | `.tour-welcome` | StocksAI essentials and Quantitative research path |
| Spotlight navigation | `.stocks-tour-popover, .tour-fallback` | Every workflow · Back, Next, Exit and Finish |
| Connection, feed and market status | `#shell-connection, #shell-feed, #shell-market, #shell-freshness` | Terminal · Provider status |

## Market Terminal

Route: terminal

| Lesson | Target |
| --- | --- |
| Workspace navigation | `#shell-rail` |
| Find a ticker | `#search-form` |
| Read the quote | `.quote-header` |
| Market benchmarks | `#market-overview` |
| Read a candle | `#data-window` |
| Inspect price action | `#chart-stage` |
| Save a symbol | `#watchlist-add-form` |
| Check data freshness | `#shell-feed` |

## Charting and technical analysis

Route: terminal

| Lesson | Target |
| --- | --- |
| Choose an interval | `.timeframe-tabs` |
| Technical studies | `#indicator-menu-toggle` |
| Moving averages and volume | `#indicator-panel` |
| Compare another symbol | `#compare-form` |
| Annotate the chart | `.drawing-rail` |
| Reset the view | `#reset-view` |

## Watchlists and alerts

Route: terminal

| Lesson | Target |
| --- | --- |
| Add a ticker | `#watchlist-add-form` |
| Open a saved symbol | `#watchlist` |
| Remove a saved symbol | `#watchlist` |
| Set a price threshold | `#alert-form` |
| Choose the alert direction | `#alert-condition` |
| Review alerts | `#alert-list` |

## Market intelligence and context

Route: terminal

| Lesson | Target |
| --- | --- |
| Order flow overview | `#orderflow-panel` |
| Volume delta | `#orderflow-delta` |
| Volume by price | `#orderflow-profile` |
| Candle breakdown | `#orderflow-footprint` |
| Support and resistance | `#levels-panel` |
| Multi-timeframe alignment | `#mtf-refresh` |
| Market intelligence sources | `#ai-analysis` |
| Choose analysis source | `#ai-mode` |
| Model routing | `#ai-model` |
| Configured fallback | `#ai-fallback` |
| Analyze the chart | `#ai-analyze` |
| Replay historical candles | `.replay-bar` |
| Open backtesting | `#backtest-toggle` |

## Technical studies

Route: terminal

| Lesson | Target |
| --- | --- |
| Open studies | `#indicator-menu-toggle` |
| Fast moving average | `#ema9-toggle` |
| Slower moving average | `#ema21-toggle` |
| Volume-weighted price | `#vwap-toggle` |
| Volume bars | `#volume-toggle` |
| Volume profile | `#profile-toggle` |
| Support and resistance | `#levels-toggle` |
| Price padding | `#scale-input` |

## Navigation and shortcuts

Route: terminal

| Lesson | Target |
| --- | --- |
| Command palette | `[data-shell-command]` |
| Keyboard shortcuts | `[data-shell-help]` |

## Chart drawing tools

Route: terminal

| Lesson | Target |
| --- | --- |
| Crosshair and pan | `[data-tool="cursor"]` |
| Trend line | `[data-tool="trend"]` |
| Horizontal price level | `[data-tool="level"]` |
| Vertical time marker | `[data-tool="vertical"]` |
| Rectangle zone | `[data-tool="box"]` |
| Text annotation | `[data-tool="text"]` |
| Clear drawings | `#clear-drawings` |

## Strategy builder

Route: backtest · tab strategy

| Lesson | Target |
| --- | --- |
| Name the experiment | `[data-path="name"]` |
| Choose a starting point | `#bt-preset` |
| Choose the market | `[data-path="symbol"]` |
| Set the timeframe | `[data-path="interval"]` |
| Set the test window | `[data-path="start"]` |
| Choose the end date | `[data-path="end"]` |
| Choose trade direction | `[data-path="direction"]` |
| Set a comparison | `[data-path="benchmark"]` |
| Read the entry rules | `#bt-rules-title` |
| Choose an operand | `[data-operand^="rules."]` |
| Indicator periods | `[data-path$=".period"]` |
| Compare the two sides | `[data-path$=".op"]` |
| Combine conditions | `[data-logic]` |
| Add a condition | `[data-add="longEntry"]` |
| Remove a condition | `[data-remove]` |
| Define exits | `[data-rule="longExit"]` |
| Choose position sizing | `[data-path="sizing.mode"]` |
| Starting capital | `[data-path="capital.initial"]` |
| Risk per trade | `[data-path="sizing.value"]` |
| Maximum positions | `[data-path="risk.maxPositions"]` |
| Set a protective stop | `[data-path="risk.stopLossPct"]` |
| Take-profit | `[data-path="risk.takeProfitPct"]` |
| Trailing stop | `[data-path="risk.trailingStopPct"]` |
| Model execution costs | `[data-path="costs.slippageBps"]` |
| Commission and spread | `[data-path="costs.commissionBps"]` |
| Choose fill timing | `[data-path="execution.fill"]` |
| Run and inspect | `#bt-run` |
| Save for later | `#bt-lib-save` |
| Save a separate copy | `#bt-lib-save-as` |

## Strategy explorer

Route: backtest · tab explorer

| Lesson | Target |
| --- | --- |
| Choose a range | `[data-range="1M"]` |
| Inspect candles | `#ex-chart` |
| Draw a trend line | `[data-tool="trend"]` |
| Toggle studies | `[data-study]` |
| Choose momentum | `#ex-osc` |
| Inspect a date | `#ex-inspect-form` |

## Backtest results

Route: backtest · tab backtest

| Lesson | Target |
| --- | --- |
| Run the current strategy | `#bt-run` |
| Read the headline | `#bt-res-headline` |
| Inspect simulated fills | `#bt-res-chart` |
| Compare equity | `#bt-res-equity` |
| Inspect drawdown | `#bt-res-dd` |
| Review trades | `#bt-res-trades` |
| Compare saved runs | `#bt-res-history` |

## Historical replay

Route: backtest · tab replay

| Lesson | Target |
| --- | --- |
| Prepare replay | `#rp-setup` |
| Choose the replay date | `#rp-start-date` |
| Set starting cash | `#rp-capital` |
| Allow short selling | `#rp-shorts` |
| Start the session | `#rp-start` |
| Control playback | `.bt-replay-bar` |
| Playback speed | `#rp-speed` |
| Pause on fills | `#rp-pause-fill` |
| Jump forward | `#rp-jump` |
| Read the revealed chart | `#rp-chart` |
| Place a practice order | `#rp-ticket` |
| Strategy settings during replay | `#rp-ticket` |
| Choose an order type | `#rp-ticket [name="type"]` |
| Read the account | `#rp-account` |
| Manage a position | `#rp-bracket` |
| Review order status | `#rp-orders` |
| Read the journal | `#rp-journal` |
| Save and resume | `[data-act="save"]` |
| Resume a saved session | `#rp-saved` |

## Performance analytics

Route: backtest · tab analytics

| Lesson | Target |
| --- | --- |
| Read returns | `#an-metrics` |
| Compare risk-adjusted results | `#an-metrics` |
| Read benchmark sensitivity | `#an-metrics` |
| Assess trade quality | `#an-metrics` |
| Inspect trading intensity | `#an-metrics` |
| Inspect monthly returns | `#an-monthly` |
| Inspect distributions | `#an-dist` |
| Compare breakdowns | `#an-breakdown` |
| Review rolling measures | `#an-roll-ret` |

## Risk management

Route: backtest · tab risk

| Lesson | Target |
| --- | --- |
| Read historical tail risk | `#rk-top` |
| Inspect drawdown risk | `#rk-top` |
| Read the underwater curve | `#rk-under` |
| Review exposure | `#rk-exposure` |
| Check concentration | `#rk-bottom` |

## Optimization

Route: backtest · tab optimize

| Lesson | Target |
| --- | --- |
| Select parameters | `#op-config` |
| Choose a search method | `#op-mode` |
| Choose the ranking measure | `#op-objective` |
| Run the search | `#op-go` |
| Compare validation results | `#op-results` |
| Run walk-forward validation | `#op-wf-go` |
| Apply a candidate | `#op-apply` |

## Paper trading

Route: backtest · tab paper

| Lesson | Target |
| --- | --- |
| Read account balances | `#pp-summary` |
| Inspect equity history | `#pp-equity` |
| Prepare an order | `#pp-ticket` |
| Submit a simulation | `#pp-ticket` |
| Manage working orders | `#pp-orders` |
| Review open positions | `#pp-positions` |
| Review order history | `#pp-fills` |
| Inspect account settings | `#pp-outside` |

## Portfolio research

Route: portfolio

| Lesson | Target |
| --- | --- |
| Choose a holding | `#alloc-symbol` |
| Set relative weight | `#alloc-weight` |
| Edit the allocation | `#allocation-table` |
| Set starting capital | `#portfolio-capital` |
| Choose a benchmark | `#portfolio-benchmark` |
| Select history | `#portfolio-range` |
| Build the report | `#portfolio-run` |
| Compare equity | `#equity-chart` |
| Read drawdown | `#drawdown-chart` |
| Read volatility and Sharpe | `#risk-metrics` |
| Total return and CAGR | `#risk-metrics > div:nth-child(1)` |
| Annualized volatility | `#risk-metrics > div:nth-child(3)` |
| Sharpe ratio | `#risk-metrics > div:nth-child(4)` |
| Maximum drawdown | `#risk-metrics > div:nth-child(6)` |
| Sortino ratio | `#risk-metrics > div:nth-child(5)` |
| Read tail risk | `#risk-metrics` |
| Inspect position contribution | `#positions-table` |
| Compare correlation | `#correlation-holder` |
| Evaluate diversification | `#diversification-metrics` |
| Read benchmark sensitivity | `#benchmark-metrics` |

## Maritime research

Route: maritime

| Lesson | Target |
| --- | --- |
| Check AIS availability | `#ais-state` |
| Read AIS capabilities | `#ais-capabilities` |
| Preview simulated traffic | `#demo-toggle` |
| Inspect a vessel | `#world-map` |
| Read the reference map | `#map-note` |
| Read a live vessel card | `#vessel-card` |
| Read port activity | `#port-activity` |
| Review market quotes | `#market-intel` |

## Explore the research introduction

Route: home

| Lesson | Target |
| --- | --- |
| Navigate the introduction | `.site-header` |
| Explore strategy logic | `#strategy` |
| Play the demonstration | `#backtest` |
| Inspect example risk | `#risk` |
| Understand validation | `#optimization` |
| Change example parameters | `#workbench` |
| Review the example results | `.workbench-results` |

