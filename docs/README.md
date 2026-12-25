# docs/ — documentation

| Path | What it holds |
|---|---|
| `PROJECT_DIRECTORY_GUIDE.md` | What every folder is for (start here for orientation) |
| `FILE_REFERENCE.md` | File-by-file reference: purpose, consumers, dependencies |
| `ARCHITECTURE.md` | System architecture with Mermaid diagrams (frontend, backend, market data, AI, quant engines) |
| `architecture/` | Living technical contracts: `PROJECT_STRUCTURE.md` (layout policy), `MARKET_DATA_ARCHITECTURE.md` (provider guarantees), `BACKTEST_TERMINAL.md` + `BACKTEST_DESIGN.md` (execution model), `RESEARCH_ENGINE.md` (research API JSON contract), `INSTRUMENT_INTELLIGENCE.md` (datasets & display rights) |
| `design/` | `design.md` (design system: palette, typography, layout) + the December 2026 workspace-restyle report with before/after screenshots |
| `development/` | Working guides: `TUTORIAL_SYSTEM.md`; `TERMINAL_SHELL_PLAN.md` (historical plan, banner applies) |
| `education/` | Tutorial lesson content. ⚠ **`terminal.json`, `backtesting.json` and `portfolio-maritime-home.json` are runtime data** — `frontend/tutorial/tours.js` imports them, so edits ship to users. Regenerate `target-inventory.md` with `node scripts/qa/education-inventory.mjs` |
| `integrations/` | `FREELLMAPI_INTEGRATION.md` — the canonical AI-gateway contract |
| `deployment/` | `DEPLOYMENT.md` — Vercel + local production |
| `progress/` | `PROGRESS.md` — chronological development log (append-only) |
| `reports/` | Completed one-off reports (e.g. `RESTYLE_FINAL_REPORT.md`) |
| `tutorial-screenshots/` | Generated at runtime by `scripts/qa/tutorial-qa.mjs`; git-ignored, never committed (the previous committed captures were removed in the December 2026 cleanup) |
| `Archive/` | Superseded handoffs, audits and historical research (`charting-research/`, AUREON workstation guide, recovery audit). Append-only; historical paths inside are kept as-written, banners mark stale references |

## Rules

- **One canonical document per topic.** When a document moves or is
  superseded, move the old copy to `Archive/` instead of leaving duplicates
  (the overhaul consolidated three copies of FREELLMAPI_INTEGRATION.md and
  two of RESEARCH_ENGINE.md this way).
- Living documents (`architecture/`, `development/`, `design/`, `education/`)
  must reflect the current tree; update them in the same commit that changes
  the code they describe.
- Archived documents keep their original text; add a banner when their paths
  go stale.
