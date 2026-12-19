# StocksAI workspace education

Open **Tutorials** beside Command and Shortcuts in the Terminal rail. On small screens use the visible Tutorials button. Choose a workflow or open **All other tutorials**. Other workspaces and the homepage have no Tutorials entry point or onboarding prompt. A lesson started in the Terminal can guide you to its workspace.

## Content and coverage

The [target inventory](target-inventory.md) lists each taught pane and control. The lesson content is in [Terminal](terminal.json), [Backtesting](backtesting.json), and [Portfolio, Maritime and Home](portfolio-maritime-home.json). Additional control-level explanations live in `src/tutorial/terminal-details.js`, `research-details.js` and `workspace-details.js`. Run `node scripts/education-inventory.mjs` after changing content to regenerate the target index.

| Workspace | Coverage |
| --- | --- |
| Shared shell | Workspace links, expanded rail, command search, shortcuts, Help and onboarding. Beginner and advanced paths reuse workspace lessons. |
| Terminal | Search, quote header, benchmark pills, candle values, chart navigation, intervals, comparison, drawing rail and reset, indicators and their settings, watchlist add/select/remove, alerts, provider status, order flow, levels and multi-timeframe fetch, AI source/model/fallback, replay controls and backtesting entry. |
| Strategy | Name, presets, market and dates, direction, benchmark, entry/exit groups, operands, periods, comparisons, All/Any, add/remove, sizing, capital, stops, targets, trailing stops, position limit, costs, fill assumptions, validation and library. |
| Explorer | Range, drawing and study controls, oscillator, date inspection and available history. Explorer inspects the active market; the strategy library is in Strategy. |
| Backtest | Run status, coverage, assumptions, benchmark, equity, drawdown, chart fills, trade table, export and run history. |
| Replay | Start date, cash, short permission, start, playback, stepping, speed, jump, pause on fills, chart, manual ticket, brackets, orders, journal, save and resume. Replay does not automatically execute the strategy's entry rules. |
| Analytics | Return, annualization, benchmark measures, risk-adjusted ratios, trades, costs, monthly heatmap, distributions, breakdowns and rolling statistics. |
| Risk | Historical VaR/CVaR, drawdowns, downside deviation, worst windows, exposure, loss episodes, distribution, concentration and qualified ruin estimate. |
| Optimize | Parameter selection and ranges, grid/random methods, objective, training share, minimum trades, walk-forward folds and windows, cancellation and applying a result. |
| Paper | Simulated account, equity, ticket, side, order types, quantity, protective levels, orders, fills, positions, outside-hours setting and reset. No broker orders are sent. |
| Portfolio | Allocation, weights, capital, benchmark, history, report, equity/drawdown, position statistics, risk metrics, correlation, concentration, diversification and benchmark comparison. |
| Maritime | AIS availability and capabilities, reference map, live vessel card, simulated fleet banner, port activity and delayed market intelligence. Demo markers are not selectable. |
| Research home | Chapter navigation, illustrative strategy/backtest/risk/optimization story and editable illustrative workbench. |

## Interaction and limitations

The spotlight uses Driver.js. Lessons describe what the control does, why it matters, how to use it and what to look for. The next lesson is named in the popover. Actions on selected controls are verified against application state, including locally saved watchlist entries. There is no exercise-skip control. Back and Exit remain available. Conditional controls show their explanation and an explicit unavailable message when prerequisites are missing.

The app has no identified account system. Onboarding, completion and resume positions remain in browser storage. Session storage carries active tours across page changes. Data-dependent charts and results require the market-data service. Live AIS requires a configured key.

## Educational research

The implementation uses contextual, task-focused guidance and progressive disclosure. References include [Driver interactive tours](https://driverjs.com/docs/interactive-tours), [popover](https://driverjs.com/docs/popover), [configuration](https://driverjs.com/docs/configuration) and [multi-page tours](https://driverjs.com/docs/multi-page-tours). [Nielsen Norman Group](https://www.nngroup.com/articles/onboarding-tutorials/) discusses contextual help and the limitations of front-loaded tutorials. [TradingView](https://www.tradingview.com/support/solutions/43000562362-what-are-strategies-backtesting-and-forward-testing/) distinguishes historical tests and forward testing. [Schwab](https://www.schwab.com/learn/story/thinkorswim-papermoney-stock-trading-simulator) illustrates the sequence of simulated order entry and review. StocksAI lessons follow its own controls and execution assumptions.

## Review and verification

See [terminal UX review](ux-review.md), [research browser QA](qa-research.md), [workspace browser QA](qa-workspaces.md) and [live workflow checks](qa-live.md). The workspace reports distinguish source inspection, rendered target checks and actual backend-dependent workflows.

The local production build passed, as did 96 JavaScript tests and 156 Python tests, with one Python test skipped. The build reported a large-chunk warning. The interactive tutorial smoke test passed rail Help, real watchlist persistence, Back and Next, exit, resume, refresh and mobile Help checks without page errors. Run `node scripts/tutorial-qa.mjs` to repeat it with the local app and backend running.
