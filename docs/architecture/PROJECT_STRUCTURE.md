# Project structure

## Terminal market panels

`frontend/terminal/instruments.js` separates labels, chart tickers and ETF references.
The chart and overview request the same ticker. The VIX row uses the spot index.
Yahoo's GC=F, SI=F, CL=F and NG=F contracts are the provider equivalents for
the displayed continuous futures names. Roll rules can differ between vendors.
DX-Y.NYB keeps its exchange suffix. JPY=X and USDJPY=X identify the same pair.
Non-equity rows use Yahoo's two hosts and the existing cache without falling back to equity tickers.

One snapshot per sector feeds both daily views. Longer periods use daily closes.
The weighted view uses SPY's reported S&P 500 sector exposure as a proxy for
float-adjusted market capitalization. Minimum tile sizes preserve legibility.
Missing weights trigger a labeled equal-size fallback. Correlation uses the
existing aligned returns and Pearson function, including for rolling windows.

### Instrument provider setup

The local terminal starts with keyless data. See [Instrument intelligence](INSTRUMENT_INTELLIGENCE.md)
for provider coverage, server-only settings, display rights and reproducible checks.
`api/index.py` exposes the FastAPI route `/api/instrument/{resource}`.
`backend/providers/instruments.py` selects asset-specific adapters. The dock
and news reader share requests through `frontend/services/instrument-data.js`.
Try `/api/instrument/statements?symbol=AAPL` and `/api/instrument/fund?symbol=XLY`.

[Finnhub pricing](https://finnhub.io/pricing) lists personal use and 60 calls/minute
on Free. [FMP pricing](https://site.financialmodelingprep.com/pricing-plans) lists
250 calls/day on Basic and requires a display agreement. See the
[stable endpoints](https://site.financialmodelingprep.com/developer/docs).
[Yahoo's data policy](https://help.yahoo.com/kb/SLN2310.html) prohibits redistribution.
The existing price feeds are outside the new display switches. Confirm separate
distribution rights or arrange a licensed feed before a public launch.

For live QA, build the app and start the backend. Set STOCKSAI_QA_URL to the
running origin and run node tests/e2e/market-quotes.mjs and
node tests/e2e/terminal-panels.mjs with Chrome installed.

The repository keeps stable deployment entry points at the root while application implementation is organized by responsibility.

- `frontend/`: the single authoritative browser application, including app shell, features, pages, components, services, libraries, and styles.
- `backend/`: the single authoritative FastAPI application, providers, and quantitative research services.
- `api/`: Vercel deployment entry point.
- `scripts/`: development and QA utilities (`scripts/qa/` for verification tools, `scripts/utilities/` for operational tools).
- `tests/`: JavaScript, Python, integration, and browser tests (`unit/`, `backend/`, `e2e/`, `fixtures/`).
- `docs/`: architecture, design, progress, development, and archive documentation.

Orientation documents (kept in sync with the tree):

- [`../START_HERE.md`](../../START_HERE.md) — quick map and "where do I change X?"
- [`../PROJECT_DIRECTORY_GUIDE.md`](../PROJECT_DIRECTORY_GUIDE.md) — folder-by-folder guide
- [`../FILE_REFERENCE.md`](../FILE_REFERENCE.md) — file-by-file reference
- [`../ARCHITECTURE.md`](../ARCHITECTURE.md) — system architecture with diagrams
- [`../reports/2026-12-24-structure-overhaul.md`](../reports/2026-12-24-structure-overhaul.md) — the deletion/rename/migration manifest

The cleanup policy is enforced by `npm run validate:structure`, which rejects files in retired source trees and unexpected loose root application files. The CI workflow runs this check before the production build and JavaScript tests.

Root HTML files remain because Vite and existing bookmarks publish `/`, `/terminal.html`, `/backtest.html`, `/portfolio.html`, and `/maritime.html` directly. They are deployment entry points, not a second source tree.

The retired root trees (`src/`, `providers/`, `research/`, `styles/`) were deleted in the December 2026 overhaul after file-by-file hash and import-graph verification; they must never be recreated. `frontend/research/validation/` is a documented dormant feature (see its README), not dead code to copy from.
