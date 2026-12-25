# frontend/ — browser application code

The single authoritative browser tree. One folder per feature/workspace plus
shared layers. The root HTML files (`index.html`, `terminal.html`,
`backtest.html`, `portfolio.html`, `maritime.html`) are the Vite/Vercel entry
points; this folder holds everything they load.

| Folder | What it is |
|---|---|
| `app/shell/` | Global chrome: navigation rail, command palette, keyboard map, status bar (`shell.js`), AUREON header (`aureon.js`) |
| `home/` | Cinematic homepage: React + Three.js scenes, GSAP scroll story (`main.jsx` → `CinematicApp.jsx`) |
| `terminal/` | Market terminal: desk layout, watchlist, instrument intelligence panels, AI analysis, research tab (`main.js` → `desk.js`) |
| `backtesting/` | Backtesting terminal: controller `main.js`, one file per tab in `views/`, charts, persistence |
| `portfolio/` | Portfolio research workspace |
| `maritime/` | Maritime workspace: schematic map, AIS panel, delayed quotes |
| `tutorial/` | Guided tours + onboarding (loaded by every page; lesson JSON lives in `docs/education/`) |
| `components/` | Shared UI: `icons.js`, `brand.js`, `allocation.*`, and the chart engine in `charts/` (see its neighbors below) |
| `services/` | API clients: `market-data.js` (charts/quotes/search), `instrument-data.js` (instrument datasets, deduplicated) |
| `lib/` | Shared logic without DOM ownership: `quant/` (backtesting engine), `analysis/` (order flow, levels), `portfolio.js`, `chart-math.js`, `format.js` |
| `research/validation/` | **Dormant** walk-forward/Monte-Carlo results UI for backend experiment records — see its README |
| `styles/` | `tokens.css` (canonical design tokens) → `base.css` (defaults) → `terminal.css` (workspace theme) |

## Rules

- Features import shared layers; shared layers never import features.
- Every `fetch()` to the backend goes through `services/` or a small
  feature-specific client that reuses `BACKEND_UNREACHABLE`/`apiError` from
  `services/market-data.js`.
- `lib/quant/` and `lib/analysis/` are pure calculation (no DOM) — that is
  what makes `tests/unit/` possible.
- Aliases: `#app` `#components` `#lib` `#services` `#styles` (defined in
  `package.json` + `vite.config.js`).
- PascalCase filenames mark React/class modules; everything else is kebab-case.

Related: `docs/PROJECT_DIRECTORY_GUIDE.md`, `docs/FILE_REFERENCE.md`,
`docs/ARCHITECTURE.md`.
