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

1. Set FINNHUB_API_KEY and/or FMP_API_KEY in the local server environment or
   ignored .env. Restart the backend. Never prefix a key with VITE_.
2. Configure server-side environment variables separately in Vercel and redeploy.
   The new instrument routes require FINNHUB_DISPLAY_LICENSED=1 or
   FMP_DISPLAY_LICENSED=1 on Vercel for each authorized provider. These switches
   do not grant rights. Leave disabled without a suitable agreement.
3. Check /api/instrument/profile?symbol=AAPL and /api/instrument/fund?symbol=XLY.
   FastAPI serves /api/instrument/{resource} via api/index.py. Supported resources
   are listed in backend/providers/instruments.py. Access varies by dataset and plan.
   A working profile does not establish holdings, dividend, logo or news rights.
   News includes the fund and, when available, its largest reported holding.
4. Cache and deduplication are local to a server instance. Successful news responses
   expire after five minutes and other datasets after six hours. Failures are cached
   for one minute. HTTP 429 pauses that provider using Retry-After seconds or one minute.
   Apply deployment-level request limits before opening the route to public traffic.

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
- `scripts/`: development and QA utilities.
- `tests/`: JavaScript, Python, integration, and browser tests.
- `docs/`: architecture, design, progress, development, and archive documentation.

The cleanup policy is enforced by `npm run validate:structure`, which rejects files in retired source trees and unexpected loose root application files. The CI workflow runs this check before the production build and JavaScript tests.

Root HTML files remain because Vite and existing bookmarks publish `/`, `/terminal.html`, `/backtest.html`, `/portfolio.html`, and `/maritime.html` directly. They are deployment entry points, not a second source tree.
