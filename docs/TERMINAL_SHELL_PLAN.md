# StocksAI Institutional Terminal Shell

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

- `src/backtesting/*` and the backtesting modal markup/logic/styles
- `src/workspaces/portfolio/*` research analytics
- `src/maritime/main.js` maritime research workspace
- `src/charts/LineChart.js`
- Data providers, backend endpoints, chart calculations, trading logic
- Existing working-terminal feature additions in `styles/terminal.css` (market overview,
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
| `src/ui/icons.js` | Added shell and workspace icons |
| `src/shell/shell.js` | Shell chrome, command palette, keyboard shortcuts, status synchronisation, panel resize |
| `src/shell/shell.css` | Shell layout, rail, command palette, status bar, shared panel/toolbar/data standards |
| `src/terminal/main.js` | Mounts the shell around the existing terminal render |
| `terminal.html` | Theme metadata only |

## Verification

1. `npm run test`
2. `npm run build`
3. Render `terminal.html` at 1440×900, 1280×800, 834×1112, and 390×844.
4. Verify terminal navigation, live data badge, watchlist, order flow, levels, AI panel,
   backtest modal, command palette, panel resize, and keyboard shortcuts.
5. Capture screenshots in `captures/` (gitignored).
