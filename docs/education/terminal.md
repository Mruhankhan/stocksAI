# Market Terminal education specification

## Scope and delivery

Use the live terminal at /terminal.html. Each selector below identifies a real control or panel in src/features/terminal/page.js. Attach stable data-tour IDs to these elements when rendering. Keep the introductory tour short and offer the remaining topics separately in Help Center. Open collapsed panels with their existing controls and restore their previous state on exit where practical.

## Essentials

| Target | What and why | How / expected action |
| --- | --- | --- |
| #shell-rail | The navigation rail connects the terminal to portfolio, maritime and the research home. | Choose a workspace from the rail. During the tour, explain the links without navigating away unless the user chooses to. |
| #search-form | Symbol search loads the chart and quote for a ticker. | Enter a ticker such as AAPL and submit. The tutorial checks the loaded symbol and data status. |
| .quote-header | The quote header summarizes the selected security, OHLC and volume. | Read the symbol and session values before interpreting the chart. |
| #chart-stage | Candles show price movement over the selected interval. | Move over the chart to inspect a candle. Drag to pan and scroll to zoom. |
| #watchlist-add-form | The locally saved watchlist keeps frequently researched symbols available. | Submit a ticker, then select its row to load the chart. Detect addition to the watchlist. |

## Charting and technical analysis

| Target | What and why | How / expected action |
| --- | --- | --- |
| .timeframe-tabs | Intervals change the aggregation of each candle. | Select 1D or 1h and compare the chart. Detect an interval change. |
| #indicator-menu-toggle | The indicator menu overlays studies on the chart. | Open Indicators, then highlight #indicator-panel. Toggle EMA 9 or EMA 21 to compare smoothing. |
| #vwap-toggle | VWAP provides a volume-weighted reference price where supported by the loaded series. | Toggle VWAP and inspect its position relative to price. |
| #volume-toggle | Volume bars provide context for price movement. | Toggle volume and inspect the lower chart. |
| #profile-toggle | The volume profile is an estimate of volume by price. | Enable it and compare the displayed price distribution. |
| #levels-toggle | Swing-based support and resistance provide reference levels. | Enable levels and inspect the chart. |
| #scale-input | Price padding controls vertical space around the plotted prices. | Move the slider to adjust chart spacing. |
| #compare-form | Symbol comparison puts another ticker alongside the selected chart. | Enter a ticker and press Add. Use #clear-compare to remove it. |
| .drawing-rail | Drawing tools annotate price and time. | Select a trend line, horizontal level, vertical marker, rectangle or text tool, then draw on the chart. Use #clear-drawings to remove drawings for the current symbol and interval. |
| #reset-view | Reset returns the chart to its default view. | Pan or zoom, then select Reset. |

## Watchlists and alerts

| Target | What and why | How / expected action |
| --- | --- | --- |
| #watchlist-panel | The watchlist displays saved symbols and their latest available quotes. | Select a row to load that symbol. Use its remove control to remove it. Open the panel through the rail or mobile toggle when collapsed. |
| #watchlist-add-form | Add a symbol for later research. | Enter a ticker and submit. Detect the resulting new entry. |
| #alert-form | Price alerts monitor a threshold for the selected symbol. | Choose Above or Below, enter a price and save. Alerts appear in #alert-list. Alert delivery depends on incoming quotes. |

## Market context and research tools

| Target | What and why | How / expected action |
| --- | --- | --- |
| #market-overview | Overview pills provide quick access to market benchmarks. | Select a loaded pill to change the symbol. Provider availability determines whether quotes appear. |
| #orderflow-panel-toggle | Order flow summarizes activity inferred from loaded OHLCV candles. | Open the panel and highlight #orderflow-panel. Review delta and profile as estimates when tick or bid/ask data is unavailable. |
| #levels-panel-toggle | Levels and timeframes compare swing-based levels and alignment. | Open #levels-panel, then use #mtf-refresh to request additional timeframes. Results depend on provider coverage. |
| #ai-panel-toggle | Market intelligence analyzes loaded candles using the local engine or an optional configured model. | Open #ai-analysis. Choose an available analysis source and select #ai-analyze. Read the symbol and interval with the result. |
| #replay-start | Replay reveals historical candles incrementally. | Start or pause replay. Use #replay-back and #replay-step for individual candles, #replay-speed for speed and #replay-position to seek. #replay-stop returns to the latest view. Replay controls require loaded candles. |
| #backtest-toggle | Backtest opens the strategy research terminal for the current symbol. | Explain that the destination contains strategy rules and historical simulation. Launch the separate backtesting tour through Help Center. |

## Verification status

Selectors, control descriptions and behavior were reviewed against the terminal markup and event handlers. A local headless Edge check confirmed the welcome, Help Center and terminal spotlight on desktop. The check also found an inaccessible Help button in the collapsed mobile rail at 800 pixels and a Next action that appeared to remain on the first step. These issues were reported to the implementation lead. Live provider responses, alert delivery, drawing gestures and individual chart studies were not independently verified in this review.

## Structured lessons

The companion terminal.json contains the lessons for Market Terminal, Charting and technical analysis, Watchlists and alerts, Market intelligence and context, Technical studies, and Navigation and shortcuts. Each lesson names a target and explains what it does, why it matters, how to use it and what to look for. Panel preparation opens the corresponding existing control when needed.

Order flow delta, profile and candle breakdown use available candle data and can be estimates. The levels panel computes swing levels and floor pivots. Fetch all timeframes requests additional intervals and may show unavailable data. AI analysis offers a local technical engine and an optional configured model source, with model routing and fallback controls. Replay stepping and timeline controls activate after replay starts.

The JSON defines the watchlist exercise with the watchlist-add action kind so the tutorial can verify a change in the saved list. Provider availability, alert delivery, drawing gestures and model responses remain dependent on the running environment.
