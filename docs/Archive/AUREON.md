# stocksAI AUREON workstation guide

The [progress log](../progress/PROGRESS.md) tracks verification and remaining work. The [design system](../design/design.md) lists the palette, layout and typography. The four research pages keep their original URLs. The narrative homepage remains separate.

## Run locally

Use the repository's existing Python environment and Node dependencies. Run `npm run backend` for FastAPI on loopback port 4185 and `npm run dev -- --port 4296 --strictPort` for Vite. Open [Terminal](http://127.0.0.1:4296/terminal.html), [Backtesting](http://127.0.0.1:4296/backtest.html), [Portfolio](http://127.0.0.1:4296/portfolio.html) or [Maritime](http://127.0.0.1:4296/maritime.html). A static frontend alone cannot answer the market-data requests.

These pages display historical research. Source limitations, data gaps, commissions and the available period affect the outputs. No broker connection or live order routing was added.

## Workspace controls

Use Ctrl+K or Cmd+K to search for a symbol, action, panel or template. Slash opens the same search. Use the arrow keys and Enter to select, Escape to dismiss and ? for help. The plus in the header, Workspace in the rail and the current layout name in the footer open the workspace manager.

Drag a terminal tab onto a center target to group tabs or an edge to split the view. Resize with the seams. Panel options contain linking, closing and layout controls. On desktop grid panels they also include float and collapse. The corner control maximizes and restores a panel. On phones it hides the app chrome until tapped again. Tap a tab or use Workspace to open another panel.

| Template | Panels and purpose |
| --- | --- |
| AUREON Command Center | Watchlist, market overview and sectors at left, chart and results in the middle, instrument, allocation and correlation at right |
| Technical Research | Larger chart with watchlist, sectors, instrument and historical results |
| Multi-Chart Analysis | Main chart plus a second daily chart with its own symbol |
| Quantitative Research | Chart and historical results with instrument and correlation |
| Portfolio Intelligence | Allocation and correlation centered between market and instrument panels |
| Macro Research | Market overview, sectors, chart, correlation and instrument |
| Historical Replay | Watchlist, chart and instrument. Start replay from the chart footer |
| Minimal Chart | One chart |
| Custom Workspace | Chart and results as a starting arrangement |

The separate Maritime Intelligence entry opens Maritime. Layouts autosave to the browser, separately for phone, tablet and desktop. Duplicate a layout before renaming or deleting the copy. JSON exports carry panel placement and link groups for the current size. Prices, chart drawings and allocation weights stay separate. Reset restores a preset's default arrangement. Browser storage is local to the origin, including the port.

Gold is the initial link group for research panels. Cyan, Violet and Emerald keep separate symbol groups. Independent detaches a panel. Sector and overview selections publish symbols. The chart, watchlist selection, instrument and report can follow the same group. The allocation reads the research basket and the terminal matrix samples up to five symbols when mounted. Neither is a single-symbol panel.

## Chart and annotations

- Pan the plot, scroll or pinch to zoom and drag axes to scale. Double-click an axis to fit it. Drag an indicator boundary to change relative height. Short charts below 214 CSS pixels hide the lower panes until more height is available.
- Chart settings include candles, hollow candles, OHLC, line, area and baseline. Themes include Aureon, Classic, Arctic Blue, Monochrome and High contrast. Indicators include EMA, SMA, VWAP, Bollinger bands, volume, RSI, MACD, ATR, stochastic and OBV. Templates retain indicator settings.
- Select a drawing from the rail or Settings → Drawings. Use the price pane for a line, level, ray, channel, Fibonacci measurement, shape, brush, text or range. Select an existing object to move it or drag a handle to change an endpoint. The floating controls change its appearance. The object list also supports visibility, lock, duplicate and delete.
- Undo and redo use the toolbar or Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z with chart focus. Escape returns to the cursor. The magnet snaps to OHLC. Drawings are stored for the symbol and interval. Chart settings are shared by page path.

## Reading the displays

| Display | Meaning and limits |
| --- | --- |
| Overview and sectors | Index, commodity and FX categories use labeled ETF proxies. The sector view offers one day or five or 21 sessions. Tile area can use equal weights or reported volume. Hover for ticker and source, then select to open the ETF. No holdings feed is connected. |
| Instrument | The displayed range uses up to 252 available daily bars. Missing profile data, valuation fields, news and events remain unavailable. Daily labels use UTC bucket dates. Intraday chart times follow the browser and the footer clock uses New York time. |
| Allocation | Saved research weights are normalized. The terminal ring counts assets and Portfolio uses initial research capital. The bundled starting basket is editable and does not represent a brokerage balance. Hover, focus or pin a segment, or expand it for detail. |
| Correlation | Pearson correlations use shared daily close returns with matching start and end timestamps. Filter symbols and periods, inspect pairs with the sample size or export CSV. Dashes flag an undefined coefficient. |
| Terminal history | A compact daily run uses the default strategy, available chart history, modeled costs and a same-asset benchmark. The gold and blue lines show cumulative returns. |
| Backtesting | The separate workspace uses the selected period, rule settings, data and benchmark. Its results can differ from Terminal. Study the assumptions alongside historical curves, drawdown, distributions, monthly returns and the ledger. Optimization views remain unpopulated until a search runs. |
| Portfolio | The report uses overlapping history for the basket. Check the exclusions and reweighting notice when data is missing. Fund classifications and constituents are never inferred. |
| Maritime | The map remains a reference view without AIS credentials. The optional demonstration fleet is explicitly simulated. No historical AIS archive is connected. |

## Implementation map

- `src/app/shell/{shell,aureon}.{js,css}` and `src/styles/` provide navigation, keyboard handling, status, layout offsets, color tokens and interaction states.
- `src/features/terminal/{main,desk,workspace,markets,research}.js` integrates the active terminal, panel lifecycles, link groups, quote metadata and historical comparisons. Dockview renders active tabs in place. Inactive and closed nodes move to a hidden container so existing handlers and queries keep working.
- `src/components/charts/` contains the primary Canvas renderer, overlays, studies, gestures, drawing editor and settings. The secondary equity comparison uses Lightweight Charts. `src/components/allocation.*` shares the allocation and matrix widgets across pages.
- `src/services/market-data.js` normalizes provider bars before aggregation. `src/lib/portfolio.js` aligns return windows. The existing quantitative engines are reused.
- `src/features/backtesting/` contains the strategy layout, results views and controls. `src/features/portfolio/` owns basket inputs and report panels. `src/features/maritime/` shows AIS capability and map states.
- `package.json` and the lockfile capture dependencies. `tests/unit/aureon.test.js`, `tests/e2e/aureon.e2e.mjs` and `scripts/aureon-qa.mjs` cover data, interactions and responsive captures.

## Dependencies and references

[Dockview](https://dockview.dev/docs/core/overview/) 8.11.1 provides panel docking and serialization. [Lightweight Charts](https://www.tradingview.com/lightweight-charts/) 5.4.0 by TradingView renders the terminal equity comparison. Local copies of the [Dockview license](../../public/licenses/dockview.txt) and [Lightweight Charts license](../../public/licenses/lightweight-charts.txt) are in public/licenses. Playwright is a direct development dependency pinned to the version already resolved by the installed CLI. The checks launch the Chrome channel.

Fontsource packages supply Geist Variable 5.3.1, JetBrains Mono Variable 5.3.1 and the existing Space Grotesk Variable package. The local licenses cover [Geist](../../public/licenses/geist.txt), [JetBrains Mono](../../public/licenses/jetbrains-mono.txt) and [Space Grotesk](../../public/licenses/space-grotesk.txt).

The supplied images guided the visual design. Additional implementation references included [TradingView layouts](https://www.tradingview.com/support/solutions/43000746975-tradingview-layouts-a-quick-guide/), [chart scales](https://tradingview.github.io/lightweight-charts/docs/5.0/price-scale), [historical report organization](https://www.quantconnect.com/docs/v2/cloud-platform/backtesting/results) and [Fontsource setup](https://fontsource.org/fonts/geist/use).
