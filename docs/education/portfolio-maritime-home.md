# Portfolio, maritime and home education inventory

Source inspection only. Runtime checks were not completed in this subtask; live data availability depends on the backend.

## Portfolio — /portfolio.html

The active entry is frontend/portfolio/main.js and page.js.

| Target | What and why | How / expected result |
| --- | --- | --- |
| #alloc-symbol | Select a holding to include in portfolio analysis. | Enter a ticker; suggestions use market search. Submit the adjacent Add button. |
| #alloc-weight | Set the relative allocation for a holding. | Enter a percentage before adding. Existing rows use [data-weight-for] to change weights and [data-remove] to remove holdings. |
| #portfolio-capital | Set starting capital for the report. | Enter the desired amount before building a report. |
| #portfolio-benchmark | Choose a comparison ticker. | Enter a benchmark such as SPY. |
| #portfolio-range | Set the daily history window. | Select one, two or three years. |
| #portfolio-run | Build the report using available daily candles. | Click Build report. Weights are normalized; unavailable symbols are labeled. |
| #allocation-table | Inspect holdings and exposure. | Change an existing weight and rebuild to see its effect. |
| #equity-chart | Compare portfolio performance with its benchmark. | Read the equity and adjacent drawdown charts after the report loads. |
| #risk-metrics | Inspect risk estimates from the available history. | Review the metric caveats and observation count alongside the values. |
| #correlation-holder | Understand co-movement between holdings. | Build a report with at least two available holdings to populate the matrix. |

The tour covers allocation, report controls, equity, risk and correlation. Reset changes saved allocations, so the tour explains it without invoking it. Allocations persist in localStorage under stocksai.portfolio.

## Maritime — /maritime.html

The active entry is frontend/maritime/main.js.

| Target | What and why | How / expected result |
| --- | --- | --- |
| #ais-state | Check whether live vessel data is available. | Read the provider status before interpreting the map. Open Waters follows the selected area. Fintraffic supplies additional Finnish reports. |
| #demo-toggle | Preview the map with synthetic vessels. | Enable Demo fleet to show clearly labeled simulated traffic; disable to return to live mode. |
| #world-map | Inspect positions geographically. | Click a visible vessel to open its details. The map is a reference chart and is not for navigation. |
| #vessel-card | Review the selected vessel. | Close the card with #vessel-card-close when a vessel is selected. Target only when visible. |
| #port-activity | Inspect counts near major ports. | Counts use real AIS positions within 60 nautical miles and can remain unavailable. |
| #market-intel | Review delayed maritime-related market quotes. | Inspect the grouped quotes and provider status. |

Suggested tour: capability status, demo toggle, map, port activity, market intelligence. Use a change event on the demo toggle for an optional exercise and restore the previous mode on exit if the tour changed it. Vessel selection depends on visible markers and can be skipped.

## Home — /

The current index entry uses frontend/home/main.jsx and a React cinematic app. The former alternate Market Lab page (src/home/page.js) was removed in the December 2026 structure overhaul; its selectors do not exist on the current route. Inspect the rendered React interface before enabling home targets. The terminal launch links provide the entry into practical workflows. Avoid offering the alternate Lab tutorial unless its interface is actually mounted.

## Shared considerations

Portfolio and maritime use top workspace navigation rather than a persistent sidebar in their existing source. Place Help access in the shared header or provide a responsive equivalent. Conditional data panels should be skipped when unavailable. Keep live and simulated maritime data clearly identified.

## Metric interpretation and workflow

Start with the default SPY, QQQ and GLD allocation. Enter a holding and weight, select Add, edit a row weight and select Build report. Verify the status, observation count and caveats before interpreting results. Changing settings requires rebuilding.

Total return compares ending and starting value. CAGR expresses the compounded annual rate. Volatility is the annualized standard deviation of returns. Sharpe compares excess return with volatility, while Sortino uses downside deviation. Maximum drawdown is the largest peak-to-trough decline. Calmar relates annualized return to maximum drawdown. A fall from $12,000 to $9,000 represents 25% drawdown.

Historical daily VaR at 95% describes a loss threshold exceeded in approximately 5% of observations. CVaR describes the average loss beyond that threshold. Neither guarantees a maximum loss. A 2% VaR on $10,000 corresponds to $200 under the historical estimate.

Position contribution describes a holding's contribution to portfolio return. Risk share measures its contribution to modeled portfolio variance. Compare a 20% weight with a hypothetical 40% risk share to see why weight alone can understate risk. The correlation matrix compares aligned daily returns. Values close to 1 indicate similar linear movement and values near zero indicate weak linear association.

HHI sums squared normalized weights. Two equal positions yield 0.5 and an effective position count of 2. The diversification ratio compares weighted individual volatility with portfolio volatility. Review average pair correlation and portfolio volatility alongside it.

Beta is the fitted sensitivity to benchmark returns. Beta 1.2 implies an estimated 1.2% portfolio move for a 1% benchmark move in the fitted relationship. Annualized alpha estimates benchmark-adjusted return. Tracking error annualizes the variability of portfolio returns minus benchmark returns. Correlation describes co-movement. All depend on available aligned observations.

## Maritime workflow

Check AIS capability, enable the explicitly simulated demo fleet, select a visible marker and inspect its detail card. Disable the demo fleet to return to live mode. Port activity counts real positions within 60 NM when available. Market intelligence displays delayed quotes from the shared provider chain. The world map is a reference view and should not be used for navigation.

## Active home workflow

The active React header contains Market, Strategies, Backtesting, Research and Documentation links plus Enter Terminal. The navigation toggle exposes links on smaller screens. The strategy section launches illustrative playback. Backtest playback can be paused or played. Risk summarizes the illustrative example; optimization explains validation stages and uses an illustrative surface. The workbench lets users change EMA periods, capital, fees, slippage, stop-loss, take-profit and position size before running the illustrative backtest. Fast EMA must be shorter than slow EMA. Its results include total return, CAGR, Sharpe, Sortino, drawdown, profit factor, win rate and expectancy. The research links open terminal analysis. These home examples use deterministic illustrative candles.
