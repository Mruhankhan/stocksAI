# Project directory guide

What every folder in StocksAI is for, what belongs inside it, what does not,
and how the folders relate. Kept in sync with the repository as of the
December 2026 structure overhaul (see `docs/reports/2026-12-24-structure-overhaul.md`).

Companion documents: [`FILE_REFERENCE.md`](FILE_REFERENCE.md) (file-by-file),
[`ARCHITECTURE.md`](ARCHITECTURE.md) (runtime data flow), and the root
[`START_HERE.md`](../START_HERE.md).

---

## Root

The root holds **only** essential project configuration and the five stable
HTML entry points. `npm run validate:structure` (and CI) rejects anything else.

| Entry | Role |
|---|---|
| `index.html`, `terminal.html`, `backtest.html`, `portfolio.html`, `maritime.html` | Deployment entry points. Vite builds them; Vercel and existing bookmarks publish these exact URLs. They contain no logic — each loads modules from `frontend/`. **Do not move or delete them.** |
| `package.json` | npm scripts, dependencies, and the `#app` `#components` `#lib` `#services` `#styles` import aliases (all pointing into `frontend/`). |
| `vite.config.js` | Build inputs (the five pages), the five aliases, and dev proxies: `/api` and `/ws` → `http://127.0.0.1:4185` (the backend). |
| `vercel.json` | Deployment: static `dist/` output, `/api/*` → `api/index.py`, clean URLs (`/terminal` → `/terminal.html`). |
| `requirements.txt` | Python dependencies for the backend (`pip install -r requirements.txt`). |
| `.env.example` | Documented, optional provider keys. Copy to `.env` (git-ignored). |
| `README.md`, `START_HERE.md`, `AGENTS.md`, `skills-lock.json` | Documentation and agent configuration. |

**Does not belong in the root:** application code, temporary scripts, logs,
test outputs, screenshots, caches, or any recreated legacy tree.

### Retired directories — do not recreate

`src/`, `providers/`, `research/`, `styles/` at the root were removed in the
December 2026 overhaul. They were pre-migration snapshots: every file was
identical to or older than its `frontend/` or `backend/` counterpart.
`validate:structure` fails if they reappear.

---

## `frontend/` — all browser application code

The single authoritative browser tree. Organized by **application
responsibility**: one folder per feature/workspace, plus shared layers.
Import aliases (`#app`, `#components`, `#lib`, `#services`, `#styles`) always
point here.

```
frontend/
├── app/shell/       Global chrome: navigation rail, command palette, keyboard
│                    map, status bar, resizable watchlist column (shell.js/css),
│                    AUREON header (aureon.js/css)
├── home/            Cinematic homepage (index.html): React + Three.js scenes,
│                    GSAP scroll story, illustrative demo workbench
├── terminal/        Market terminal (terminal.html): desk, markets, watchlist,
│                    instrument intelligence panels, AI analysis, research tab
├── backtesting/     Backtesting terminal (backtest.html): controller, tabs
│                    (views/), charts, persistence, history-data client
├── portfolio/       Portfolio research workspace (portfolio.html)
├── maritime/        Maritime research workspace (maritime.html): map, AIS panel
├── tutorial/        Guided tours + onboarding loaded by every page
│                    (controller.js, tours.js, per-workspace lesson details)
├── components/      Shared UI: icons, brand mark, allocation viz, and charts/
│                    (canvas chart engine, SVG research charts)
├── services/        API clients: market-data.js (charts/quotes/search/WS
│                    payloads), instrument-data.js (deduplicated instrument datasets)
├── lib/             Shared logic with no DOM ownership: quant/ (the backtesting
│                    engine), analysis/ (order flow, price levels), portfolio.js,
│                    chart-math.js, format.js
├── research/        research/validation/ — walk-forward & Monte-Carlo result
│                    panels for backend experiment records (currently DORMANT:
│                    not mounted by any page; see the folder README)
└── styles/          tokens.css (canonical design tokens), base.css (element
                     defaults), terminal.css (workspace theme)
```

**Rules**

- A feature folder owns its components, controller, views and feature CSS
  (`backtesting/`, `terminal/`, …). Never import one feature's internals from
  another; go through `services/` or `lib/`.
- Shared code lives in `components/`, `services/` or `lib/` — never copied
  into a feature. (The duplicates that violated this were removed in the
  overhaul; e.g. the old `frontend/charts/` and `frontend/analysis/` trees.)
- `lib/quant/` is pure calculation — no DOM. UI lives in the feature folders.
- PascalCase filenames mark React/class modules (`CinematicApp.jsx`,
  `TerminalChart.js`); everything else is kebab-case.
- Entry points per page are conventional: `home/main.jsx`,
  `terminal/main.js`, `backtesting/main.js`, `portfolio/main.js`,
  `maritime/main.js` — referenced directly by the root HTML files.

**Does not belong:** any Python, build tooling, tests (→ `tests/`), docs
(→ `docs/`), or a second implementation of something that exists in `lib/`
or `components/`.

---

## `backend/` — all Python server code

The single authoritative FastAPI application. Mounted two ways: locally via
`python -m uvicorn backend.server:app` (port 4185) and on Vercel via
`api/index.py`.

```
backend/
├── server.py        FastAPI app factory: /api/* routes, /ws/quotes WebSocket
│                    (QuoteHub), static page serving (dist/ when built),
│                    startup/shutdown, module-level `app`
├── ai_gateway.py    FreeLLMAPI integration: model discovery, structured chart
│                    analysis, routing/fallback metadata (/api/ai/*)
├── providers/       Market-data and instrument-intelligence adapters
│                    (manager.py orchestrates failover; base.py defines the
│                    shared HTTP/normalization contract; yahoo.py + nasdaq.py
│                    are keyless; twelvedata/massive/finnhub/stooq are keyed;
│                    instruments.py + edgar/feeds/financials/funds/index_data/
│                    calendar_data/asset_context serve /api/instrument/*;
│                    ais.py streams AIS vessel positions)
└── research/        Quantitative research & validation engine (v1.1.0):
                     reproducible experiments, walk-forward splits, Monte
                     Carlo, sensitivity, regimes, stress, evidence synthesis,
                     exposed under /api/research/* via api.py
```

**Rules**

- Everything is imported as `backend.*` (absolute package imports). The old
  root-level `providers/`, `research/` and `ai_gateway.py` copies are gone;
  nothing may import bare `providers`/`research` again.
- Providers never fabricate data: a failed chain raises `ProviderError`; the
  only fallback is labelled stale cache.
- The research engine mirrors `frontend/lib/quant/` numbers exactly — parity
  is enforced by `tests/fixtures/ema_parity.json` from both languages.
- API contracts in `server.py` and `research/api.py` are consumed by
  `frontend/services/` and `frontend/backtesting/history-data.js`; change
  them only together with the client.

**Does not belong:** browser code, deployment handlers (→ `api/`), dev
scripts (→ `scripts/`), tests (→ `tests/backend/`).

---

## `api/` — deployment entry points

`api/index.py` is the Vercel Python function: it puts the repo root on
`sys.path` and re-exports `backend.server.app`. Vercel rewrites every
`/api/*` request here (`vercel.json`). Vercel functions cannot hold
WebSockets, so the terminal falls back to polling `/api/summary` there.

**Does not belong:** any business logic — it must stay a thin re-export.

---

## `scripts/` — developer automation

```
scripts/
├── start.ps1 / start.bat   One-command Windows launch (build + backend, or -Dev)
├── qa/                     Verification & QA tools
│   ├── validate-structure.mjs   Repo layout policy (npm run validate:structure)
│   ├── aureon-qa.mjs            AUREON browser QA (npm run qa:aureon)
│   ├── browser-check.mjs        Puppeteer screenshot check (CHROME_PATH)
│   ├── mobile-qa.mjs, panel-layout.mjs   Viewport/layout QA captures
│   ├── tutorial-qa.mjs          Drives every tour in a real browser
│   └── education-inventory.mjs, education-research-qa.mjs
│                                Regenerate/verify docs/education lesson index
└── utilities/              Operational tools
    ├── multi_llm_stock_predictor.py   Screenshot → OpenAI+Gemini consensus
    ├── live_smoke.py                  Live provider smoke test (needs network)
    ├── build-land-data.mjs            Rebuild frontend/maritime/land.js from Natural Earth
    ├── read-freellmapi-key.cjs        Helper to read the local gateway key
    └── requirements-predictor.txt     Extra pip deps for the predictor script
```

**Rules:** one canonical copy of each tool (the old top-level duplicates of
`utilities/` were removed). Scripts must not import the retired root trees;
they reference `frontend/` and `backend/` only.

**Does not belong:** application code, tests (→ `tests/`), one-off temp files
(use the OS temp directory; `*.tmp.mjs` in the repo is rejected by policy).

---

## `tests/` — automated testing

```
tests/
├── unit/       Node test-runner suites (*.test.js) — `npm test`
├── backend/    Python unittest suites (test_*.py) — `npm run test:py` (hermetic, no network)
├── e2e/        Browser tests (Playwright/Puppeteer): app, backtest, aureon,
│               recovery, market-quotes, terminal-panels, instrument-intelligence
└── fixtures/   Golden data: ema_parity.json (JS↔Python parity), AAPL daily
                history, and the generators (make_*.py)
```

**Rules:** `npm test` runs `tests/unit/*.test.js` only; `npm run test:py`
discovers `tests/backend` only. The old root-level `tests/*.test.js` and
`tests/test_*.py` copies (which imported the retired trees) were removed —
never add tests back to the `tests/` top level. Fixture generators live in
`tests/fixtures/` and import `backend.*`.

**Does not belong:** manual QA scripts (→ `scripts/qa/`), screenshots or test
output (git-ignored: `captures/`, `qa-output/`, `test-results/`).

---

## `docs/` — documentation

```
docs/
├── PROJECT_DIRECTORY_GUIDE.md  This file
├── FILE_REFERENCE.md           File-by-file reference
├── ARCHITECTURE.md             System architecture + diagrams
├── architecture/   Living technical contracts: PROJECT_STRUCTURE, MARKET_DATA,
│                   BACKTEST_TERMINAL, BACKTEST_DESIGN, RESEARCH_ENGINE,
│                   INSTRUMENT_INTELLIGENCE
├── design/         Design system (design.md) + the December 2026 workspace
│                   restyle report with before/after screenshots
├── development/    Working guides: TUTORIAL_SYSTEM, TERMINAL_SHELL_PLAN (historical)
├── education/      Tutorial lesson content (JSON + MD). ⚠ The three *.json files
│                   are RUNTIME DATA: frontend/tutorial/tours.js imports them,
│                   so editing them changes the shipped tours. Regenerate
│                   target-inventory.md with scripts/qa/education-inventory.mjs
├── integrations/   FREELLMAPI_INTEGRATION.md (canonical AI gateway doc)
├── deployment/     DEPLOYMENT.md (Vercel + local production)
├── progress/       PROGRESS.md — chronological development log
├── reports/        Completed one-off reports (e.g. RESTYLE_FINAL_REPORT)
└── Archive/        Superseded handoffs, audits and historical research
                    (charting-research/, AUREON workstation guide, recovery
                    audit). Historical paths inside are kept as-written.
```

`docs/tutorial-screenshots/` may appear at runtime when `scripts/qa/tutorial-qa.mjs`
runs; it is git-ignored and must never be committed.

**Rules:** one canonical document per topic — duplicates were consolidated
(e.g. three copies of FREELLMAPI_INTEGRATION.md became one under
`integrations/`). Historical documents keep their original text but get a
banner when their paths go stale. Archive is append-only.

**Does not belong:** code (except the small `.mjs` QA helpers already archived
under `Archive/charting-research/`), generated build output.

---

## Other root directories

| Folder | Role | Notes |
|---|---|---|
| `public/` | Static files served as-is | Currently `licenses/` (font & library licenses shown in-app) |
| `dist/` | Vite build output | Git-ignored; produced by `npm run build`; served by `backend/server.py` in production |
| `node_modules/` | npm dependencies | Git-ignored |
| `captures/`, `.tools/`, `.hallmark/`, `qa-output/`, `test-results/` | Local QA artifacts | Git-ignored; never commit |
| `.github/` | CI workflow | Runs validate:structure → build → unit tests on push/PR |
| `.vscode/`, `.agents/`, `.claude/` | Editor & agent skill configuration | Not application code |
