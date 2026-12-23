# stocksAI AUREON implementation log

## Resume here

Starting point is main at cf85351. Changes are local. The source brief is the user's “stocksAI AUREON” attachment, with separate Terminal and Backtesting reference images. Use design.md for the agreed visual system. Keep this file up to date after each implementation or verification milestone.

## Complete

- Traced Vite entry points, inspected installed skills, package scripts, workspace modules, data boundaries and Git status. Captured four pre-change routes at five sizes each in .hallmark/before.
- Baseline findings include a missing local API on 4185 and chart controls extending beyond the available toolbar. The workspace had no .env. Never substitute screenshot figures for data.

- Shared shell, palette, licensed local Geist and JetBrains Mono with Space Grotesk, and initial Dockview layout manager implemented. Browser integration in progress.
- Local FastAPI started on 4185. /api/summary?symbol=AAPL returned a Yahoo delayed quote with a market timestamp. This is a connectivity check only.

## Architecture decisions

- Work on the active src/features pages and #app, #components, #services, #lib aliases. The lookalike src/terminal, src/charts/TerminalChart.js and src/workspaces copies are not the Vite entry points. Keep the cinematic homepage, tours, existing URLs and persisted data.
- Reuse the FastAPI contracts, original research engines and real data. Separate missing, stale, delayed, historical and simulated inputs. No broker integration or live orders.
- Keep shell and chart lifecycle separate. Use shared analytics for the terminal and portfolio, accessible tabular labels and a versioned browser layout store.

- Dockview 8.11.1 is the public vanilla entry point. Use layout serialization per breakpoint. Park closed panel nodes to retain their existing handlers. Use Lightweight Charts 5.4.0 for benchmark comparison and keep the original drawing-aware renderer for the primary chart.
- Font licenses are under public/licenses. No remote fonts.

## Remaining

1. Validate the shared shell and commands on all four routes.
2. Integrate resizable workspaces, linking and templates. Update the chart, drawings, indicators and controls.
3. Integrate watchlist, market overview, sector tiles, instrument, allocation, correlation and historical results.
4. Recompose backtesting and portfolio. Check maritime compatibility.
5. Test interactions and data integrity, check phone/tablet/desktop views, refine, document limitations and handoff.

## Verification

- Hallmark before capture, 4 routes and 20 screenshots. Baseline reported 3 FAIL, 2 REFLEX and 1 WARN. No post-change pass is implied.
- Pending npm run build, npm test, npm run test:py, browser QA and finish review. Local QA server uses npm run dev -- --port 4296 --strictPort with npm run backend on 4185.
