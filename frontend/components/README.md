# frontend/components/ — shared UI

Components reused across two or more features. Feature-private UI stays in
the feature folder.

| Module | Responsibility |
|---|---|
| `icons.js` | Inline SVG icon registry (`icon()`, `brandMark()`) |
| `brand.js` | AUREON brand mark markup (used by the shell header) |
| `allocation.js` + `allocation.css` | Portfolio allocation editor visualization |
| `charts/` | The chart engine — see below |

## charts/

| File | Responsibility |
|---|---|
| `TerminalChart.js` | Full canvas chart: candles, volume, crosshair, zoom/pan, keyboard controls, drawings, studies. The terminal and the backtesting `ResearchChart` both build on it |
| `LineChart.js` | Simple canvas line/area chart for portfolios and analytics panels |
| `chart-render.js` | Painting layer: series, axes, crosshair, labels, palette |
| `chart-studies.js` | Study/overlay definitions, themes, pane layouts (EMA, SMA, RSI, MACD, Bollinger, VWAP…) |
| `chart-drawings.js` | Drawing tools: trend lines, zones, text, vertical markers |
| `chart-tools.js` + `chart-tools.css` | The chart toolbar UI (tool/study/theme pickers) |
| `svg-charts.js` | Compact SVG charts for research/analytics panels (heatmap, distribution, gauge, sparkline, interval plot) — pure functions over numbers, never interpolating missing values |

`lightweight-charts` (npm) is used only by `frontend/terminal/research.js`;
everything else renders through this engine.
