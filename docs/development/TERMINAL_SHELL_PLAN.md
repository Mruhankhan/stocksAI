# StocksAI Institutional Terminal Shell

> **Historical plan.** This document records the shell restructuring plan from
> December 2026. The `frontend/features/...` paths below describe a proposed
> layout; the structure that shipped keeps feature folders directly under
> `frontend/` (see `docs/PROJECT_DIRECTORY_GUIDE.md`).

## Scope

This work owns the global application shell and visual design system only.

- Global chrome: command bar, persistent navigation rail, status bar
- Shared design tokens: colour, type, spacing, rules, panel treatment, data-state colours
- Shared interaction standards: command palette, keyboard shortcuts, tooltips, focus states
- Terminal workspace layout: resizable watchlist column, responsive navigation drawer
- Data presentation standards: tabular numerals, monospace market data, feed-state labels

## Explicitly out of scope

The following files and systems are owned by other concurrent sessions and must not be
modified, redesigned, or overwritten:

- `frontend/features/backtesting/*` (formerly `frontend/backtesting/*` and the backtesting modal markup/logic/styles)
- `frontend/features/portfolio/*` research analytics
- `frontend/features/maritime/main.js` maritime research workspace
- `frontend/components/charts/LineChart.js`
- Data providers, backend endpoints, chart calculations, trading logic
- Existing working-terminal feature additions in `frontend/styles/terminal.css` (market overview,
  order flow, levels, watchlist editing)

Existing routes and working IDs must be preserved:

- `/` cinematic research homepage
- `/terminal.html` market terminal
- `/portfolio.html` portfolio research
- `/maritime.html` maritime research

## Files

| File | Purpose |
| --- | --- |
| `tokens.css` | Institutional palette, mono/tabular type tokens, tighter radii, shell dimensions |
| `frontend/components/icons.js` | Added shell and workspace icons |
| `frontend/app/shell/shell.js` | Shell chrome, command palette, keyboard shortcuts, status synchronisation, panel resize |
| `frontend/app/shell/shell.css` | Shell layout, rail, command palette, status bar, shared panel/toolbar/data standards |
| `frontend/features/terminal/main.js` | Mounts the shell around the existing terminal render |
| `terminal.html` | Theme metadata only |

## Implementation summary

### Design tokens (`tokens.css`)

- Near-black institutional surfaces (`--color-paper` `#0b0f14`, chart `#070a0e`, rail `#080b10`)
  with hairline rules (`#1d2530` / `#2b3542`) and a restrained amber accent (`#d8a548`).
- Muted cyan secondary (`#6fb6c9`), dedicated positive/negative colours, mono and tabular
  numeral stacks, tighter controls/radii, and explicit shell geometry
  (`--shell-rail-width`, `--shell-rail-expanded`, `--shell-status-height`).
- Stacking tokens added for rail, status bar, scrim, and command palette so overlays no
  longer compete with the legacy AI/levels panels.

### Shell module (`frontend/app/shell/shell.js`, `frontend/app/shell/shell.css`)

- **Navigation rail** — workspace links (Terminal, Portfolio, Maritime, Research home),
  terminal tool actions (watchlist, backtest, AI, order flow, levels), footer command /
  shortcuts / collapse controls. Collapsed by default at 56px with hover tooltips; expands
  to 224px on desktop and persists the choice in `localStorage`. Below 1001px it becomes an
  off-canvas drawer with a scrim and menu button.
- **Command palette** — `Ctrl/Cmd+K` or `/`, fuzzy filtering across workspaces, commands,
  and symbols from `/api/symbols`; arrow/enter navigation with an active-index highlight.
- **Shortcuts dialog** — `?` opens a focus-trapped reference for global navigation and
  `g`-prefixed workspace jumps (`g t`, `g p`, `g m`, `g h`).
- **Status bar** — connection, feed/provider, market session, freshness, and an ET clock.
  Derives live/delayed/cached/simulated/unavailable states from the existing provider
  badge without touching data logic.
- **Resizable watchlist** — pointer drag, keyboard arrow adjustment, double-click reset,
  `localStorage` persistence, and a `ResizeObserver`-driven chart redraw.
- **Panel sync** — observes legacy AI/order-flow/levels/watchlist `hidden` attributes so
  rail pressed states stay accurate; mobile watchlist is closed by default ≤900px.
- **Interaction polish** — skip link, focus-visible rings, tooltips, reduced-motion
  handling, and responsive hiding of lower-priority toolbars.

### Shared presentation (`frontend/app/shell/shell.css`)

- Applied through `.shell-ready` so only the terminal route changes:
  quote header, OHLC block, market overview pills, chart toolbar, panel chrome, watchlist
  table, price-alert card, loading/empty/error state blocks, and the backtest launcher
  button only (modal markup/engine untouched).
- Added shared data-table/state-block classes for reuse by future workspaces.
- Collapsed watchlist uses `:has(#watchlist-panel[hidden])` to reclaim the grid column;
  the expand tab re-opens it, and the whole affordance is hidden below 1100px.
- Mobile: watchlist starts hidden, panel toggle labels collapse to icons ≤1000px,
  AI/order-flow/levels buttons hide ≤560px, timeframes scroll horizontally, panels dock
  above the status bar.

### Routes

- `terminal.html` title/description/theme metadata updated only.
- `tokens.css` changes are inherited by `/portfolio.html`, `/maritime.html`, and `/`
  without editing their concurrent modules.

## Verification

1. `npm test` — **69 pass, 0 fail**.
2. `npm run build` — **passes for the shell work** (Vite 8.4.0; `index`, `terminal`,
   `portfolio`, `maritime` chunks emitted). The earlier unresolved
   `frontend/styles/terminal.css` import in `frontend/features/portfolio/main.js` was corrected by the
   owning session. A later re-run failed on concurrent maritime work, not the shell:
   `[MISSING_EXPORT] "LAND_RINGS" is not exported by "frontend/features/maritime/land.js"` (the file was
   written as one line with literal `\n` sequences, so its `export` stays inside a line
   comment). That file is owned by another session and was left untouched.
3. **Layout audit** at 1440×900, 1280×800, 834×1112, 390×844:
   `document.scrollWidth === innerWidth` at every size (no horizontal overflow); chart
   stage width matches workspace width; status bar sits 26px above the viewport edge.
4. **Interaction checks** (Puppeteer):
   - Command palette opens, focuses the input, and returns an `NVDA` symbol result;
     mobile dialog is 358px wide inside a 390px viewport.
   - Rail expands 56→224px with labels and updates app padding; tablet/phone drawer opens
     at `x=0` with scrim.
   - Watchlist collapse grows the chart from 1036→1332px and hides the resizer; expand
     restores it.
   - Resizer drag changes `--panel-width` 296→376px, redraws the chart, and persists.
   - AI panel opens at 360px wide; order-flow/levels panels dock at `top: 170px` above the
     status bar; rail pressed states follow.
   - Backtest launcher opens the existing “Strategy backtest” modal and closes cleanly.
   - Status mapping: live/delayed → Connected, cached → Degraded, simulated → Simulated,
     unavailable → Disconnected; feed text follows provider.
5. **Routes** — `/`, `/portfolio.html`, `/maritime.html` render at desktop and phone with
   the shared tokens; no terminal-specific shell styles leak outside `/terminal.html`.
6. **Console** — only the pre-existing `503 /api/ai/models` backend response; no shell
   errors.
7. Screenshots in `captures/` (gitignored):
   - `shell-v4-terminal-terminal-html-{desktop,laptop,tablet,phone}.png`
   - `shell-v4-watchlist-collapsed.png`, `shell-v4-rail-expanded.png`
   - `shell-v5-watchlist-collapsed.png` (final expand tab), `shell-v5-rail-expanded.png`,
     `shell-v5-orderflow-panel.png`
   - `shell-v3-phone-palette.png`, `shell-v2-command-palette.png`, `shell-v2-backtest.png`
   - `shell-v3-routes-{home,portfolio-html,maritime-html}-{desktop,phone}.png`

## Remaining issues

- The legacy price-alert card is clipped at short laptop heights inside the scrollable
  watchlist; this is pre-existing markup, not shell layout.
- The collapsed-watchlist expand tab sits on the chart’s right edge and can briefly cover
  one price-axis label at some scroll positions; it is 30px wide and only shown when the
  watchlist is closed.
- At ≤560px the status bar intentionally shows only connection and market session; feed,
  freshness, and clock remain available via their title attributes.
- `/api/ai/models` returns 503 in the local environment (pre-existing backend state).
- A concurrent session committed the working tree as `466f852 Add research workspaces and
  terminal shell`; this work did not run `git commit` or `git push`.
