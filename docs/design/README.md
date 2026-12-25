# Non-home workspace design review

> Historical report of the December 2026 workspace restyle. The `src/...` paths
> listed in section A are historical: that tree was retired and the code now
> lives under `frontend/` (see `docs/PROJECT_DIRECTORY_GUIDE.md`). Screenshot
> folders were consolidated into `docs/design/`.

## A. Files modified

- `src/app/shell/shell.css`
- `src/app/shell/shell.js`
- `src/components/charts/LineChart.js`
- `src/components/charts/TerminalChart.js`
- `src/features/backtesting/backtest.css`
- `src/features/backtesting/chart.js`
- `src/features/backtesting/views/strategy.js`
- `src/features/maritime/main.js`
- `src/features/portfolio/main.js`
- `src/styles/terminal.css`
- `src/tutorial/tours.js`

## B. Files created

- `docs/design/README.md`
- `docs/design/before/terminal-1440.png`
- `docs/design/before/terminal-390.png`
- `docs/design/before/backtest-1440.png`
- `docs/design/before/backtest-390.png`
- `docs/design/before/portfolio-1440.png`
- `docs/design/before/portfolio-390.png`
- `docs/design/before/maritime-1440.png`
- `docs/design/before/maritime-390.png`
- `docs/design/after/terminal-1440.png`
- `docs/design/after/terminal-1280.png`
- `docs/design/after/terminal-768.png`
- `docs/design/after/terminal-390.png`
- `docs/design/after/backtest-1440.png`
- `docs/design/after/backtest-1280.png`
- `docs/design/after/backtest-768.png`
- `docs/design/after/backtest-390.png`
- `docs/design/after/portfolio-1440.png`
- `docs/design/after/portfolio-1280.png`
- `docs/design/after/portfolio-768.png`
- `docs/design/after/portfolio-390.png`
- `docs/design/after/maritime-1440.png`
- `docs/design/after/maritime-1280.png`
- `docs/design/after/maritime-768.png`
- `docs/design/after/maritime-390.png`

## C. Protected files

The baseline was clean. The final protected-path diff is empty for `index.html`, `src/features/home/**`, `src/cinematic/**`, `backend/**`, `api/**`, `src/backtesting/engine.js` and `src/backtesting/metrics.js`. No provider, order-fill, execution or trading calculation code was changed.

## D. Workspace coverage

Terminal, Backtesting, Portfolio and Maritime. Backtesting includes Strategy, Explorer, Backtest, Replay, Analytics, Risk, Optimize and Paper trading through the shared workspace styles. The research home remains unchanged.

## E. Visual improvements

Unified graphite and ivory surfaces with chartreuse selection and focus states, Space Grotesk typography and IBM Plex Mono numerical labels. Shared navigation, a docked Tutorials control, responsive workspace titles, restrained glass chrome, clearer chart axes and native form styling. Strategy settings retain collapsible sections with summaries.

## F. Functionality verification

Chrome interaction checks covered Tutorials opening and closing on all four workspaces, starting a terminal lesson, Command keyboard opening, selecting a daily interval, collapsing Market settings, switching to Analytics, running a backtest, adding and resetting portfolio allocations, building a portfolio report and toggling the maritime demo banner. The browser-check script passed all six checks.

## G. Build and typecheck

Production build passed. JavaScript tests passed 96/96. Python tests passed 156 with one skipped out of 157. No TypeScript typecheck script is configured. The build emitted the existing large-chunk warning. Python tests emitted deprecation and resource warnings.

## H. Responsive verification

Chrome screenshots and page checks covered 1440x900, 1280x800, 768x1024 and 390x844 across all four workspaces. No document-level horizontal overflow was detected. Mobile navigation uses a drawer and backtest actions remain at the bottom of the viewport.

## I. Remaining issues

Live AIS requires a configured provider key. Market data availability depends on external providers. The charts use the existing canvas implementation. No physical-device or screen-reader testing was performed.

## J. Screenshots

Before captures are available at 1440x900 and 390x844. After captures cover all four requested viewports.

| Workspace | Before 1440 | After 1440 | Before 390 | After 390 | After 1280 | After 768 |
|---|---|---|---|---|---|---|
| terminal | [Before](before/terminal-1440.png) | [After](after/terminal-1440.png) | [Before](before/terminal-390.png) | [After](after/terminal-390.png) | [After](after/terminal-1280.png) | [After](after/terminal-768.png) |
| backtest | [Before](before/backtest-1440.png) | [After](after/backtest-1440.png) | [Before](before/backtest-390.png) | [After](after/backtest-390.png) | [After](after/backtest-1280.png) | [After](after/backtest-768.png) |
| portfolio | [Before](before/portfolio-1440.png) | [After](after/portfolio-1440.png) | [Before](before/portfolio-390.png) | [After](after/portfolio-390.png) | [After](after/portfolio-1280.png) | [After](after/portfolio-768.png) |
| maritime | [Before](before/maritime-1440.png) | [After](after/maritime-1440.png) | [Before](before/maritime-390.png) | [After](after/maritime-390.png) | [After](after/maritime-1280.png) | [After](after/maritime-768.png) |
