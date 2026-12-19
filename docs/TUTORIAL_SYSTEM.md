# StocksAI tutorial system

## Investigation

Three agents inspected the terminal and shell, quantitative research, and portfolio and maritime source respectively. The lead consolidated their findings before implementing the tours. Initial investigation was source-based because dependencies were absent. Subsequent headless browser review covered the tutorial on desktop and mobile. Live provider workflows and every research calculation were not independently exercised in the browser.

| Workspace | Feature inventory and availability |
| --- | --- |
| Navigation | Terminal, Portfolio, Maritime and Research home links; expandable desktop rail and mobile drawer; command palette, shortcut reference, keyboard chords, status bar and collapsible tools. Backtesting has its own shell. |
| Terminal | Symbol search and market overview; candle intervals, zoom, pan, crosshair, price padding, EMA, VWAP, volume and estimated profile; comparison and drawing tools; replay controls; local watchlist and price alerts. Data-dependent views require a working backend and providers. |
| Terminal research | Order flow and footprint estimates from OHLCV, swing levels and pivots, multi-timeframe fetch, local technical analysis and optional FreeLLMAPI analysis. Order flow is estimated. AI requires the selected provider to be available. |
| Strategy builder | Presets, editable conditions, AND/OR groups, direction, sizing, risk and execution assumptions, validation, save and library. Local persistence. |
| Explorer | Historical chart, studies, date inspection and strategy overlays. Historical candles required. |
| Backtest | Run simulation, inspect equity, drawdown, trades, assumptions and run history. Requires valid strategy and historical data. |
| Replay | Select a start date, play, step, jump, change speed, submit simulated orders and save sessions. Requires candles. |
| Analytics | Return and trade statistics, monthly breakdown and distributions. Requires a completed backtest. |
| Risk | Exposure, drawdown and risk measures from the backtest. Requires a completed run. |
| Optimization | Parameter search, objective and training settings, walk-forward validation and applying a candidate. Requires data and valid rules. |
| Paper trading | Simulated account, order ticket, positions, fills and reset. No broker execution. |
| Portfolio | Add assets and weights, capital, benchmark and history settings, report and reset; equity, drawdown, positions, correlation, diversification and benchmark analysis. Weights normalize on report. Requires overlapping historical data. |
| Maritime | AIS provider status, world map, vessel selection and detail card, port activity and market intelligence. Live positions require AIS configuration. The explicitly simulated demo fleet is separate and off by default. |
| Research home | Cinematic chapters and an illustrative EMA workbench with editable parameters and a run action. Illustrative examples do not represent live prices. |
| Research validation | API and rendering modules support quality, splits, walk-forward, sensitivity, Monte Carlo, statistical tests, stress, regimes, benchmarks and cross-period/asset reports, plus local records and exports. Availability depends on backend capabilities and the mounted workbench. Runtime coverage remains unverified. |

The terminal agent verified source targets and later found the mobile Help button offscreen. The research agent mapped the eight tabs and their data dependencies and found the same mobile issue. The portfolio agent identified data requirements and the simulated AIS distinction. Desktop and mobile reviews informed the Help placement and navigation fixes. The initial review also exposed single-step Driver navigation behavior, so the controller supplies its own controls.

## Design and architecture

The implementation uses Driver.js for the spotlight, scrolling and tooltip positioning. The framework is vanilla JavaScript across separate HTML entry points, making Driver.js a direct fit. Shepherd.js provides an alternative framework-independent tour API. React Joyride is oriented to React components.

The design draws on [Linear’s repeatable introduction](https://linear.app/changelog/2019-05-09-first-time-user-experience), [Notion’s contextual starter choices](https://www.notion.com/en-gb/help/start-with-a-template), [Stripe’s workspace search](https://docs.stripe.com/dashboard/search) and [Intercom’s contextual product tours](https://www.intercom.com/help/en/articles/2900885-product-tours-explained). Library references include [configuration](https://driverjs.com/docs/configuration), [interactive tours](https://driverjs.com/docs/interactive-tours), [theming](https://driverjs.com/docs/theming), [Shepherd usage](https://docs.shepherdjs.dev/guides/usage) and [React Joyride](https://react-joyride.com/docs/getting-started).

* `src/tutorial/tours.js` holds routes, targets, explanations and action requirements.
* `src/tutorial/controller.js` resolves visible targets, waits for rendering, opens required panels, drives navigation and handles actions, Help and welcome.
* `src/tutorial/tutorial.css` styles the charcoal popover, violet controls and responsive Help menu.
* Stable `data-tour` attributes identify application targets. Existing IDs and semantic controls cover remaining targets.
* The overlay dims the surrounding interface at 80%. Driver.js positions the tooltip around the target. Back, Next, Exit and exercise skipping are available through custom controls.
* A missing target presents an unavailable message with navigation controls. Data-dependent results may need a successful run first.

## Tours and persistence

Beginner onboarding covers navigation, symbol search, charts, watchlists and a portfolio introduction. Advanced onboarding introduces quantitative research. Help Center offers workspace navigation, terminal, charting, watchlists and alerts, each of the eight research tabs, portfolio, maritime and the illustrative home workbench. Users can restart a tour or resume its saved position.

The application has no identified login system. Browser-local storage records onboarding dismissal, completed tours and last positions under `stocksai.tutorial.v1`. Session storage holds the active tour across page navigation and refresh. This is local to the browser and does not sync across devices or accounts. Skipping onboarding prevents the welcome from returning. Exiting a tour retains its position for resume.

## Verification

* `npm test` passed 96 JavaScript unit tests.
* `npm run build` completed successfully before the final tutorial refinements. Run it again after changes.
* `node scripts/tutorial-qa.mjs` runs headless Chrome against `npm run dev` and checks welcome, real search submission, Next, Back, refresh, exit, resume, Help on the research, portfolio and maritime routes, and mobile spotlight and Escape.
* Screenshots are in `docs/tutorial-screenshots/`. Browser checks used a frontend without a market-data backend, so the chart displayed its unavailable state.
* Independent desktop and mobile reviews identified and verified the issues described above. Full live data, actual brokerage connectivity, screen-reader testing and every exercise across all routes remain unverified. Paper trading is simulated.

## Changed areas

The five HTML entry points load the controller. The package manifest and lockfile add Driver.js. Shell, terminal, research views, portfolio, maritime and home workbench markup expose tour targets. The tutorial module, browser QA script, screenshots and this report are new.
