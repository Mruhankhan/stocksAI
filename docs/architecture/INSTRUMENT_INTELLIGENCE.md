# Instrument intelligence

## Run and inspect

Follow [the local startup instructions](../../README.md#run-locally). No API key is required for local use. Open `/terminal.html`, click an instrument, then use Overview, News, Fundamentals or Events. The header newspaper button opens the independent reader. The left News shortcut opens the selected-symbol view. Markets and Watchlist let you browse without changing the chart. Escape closes the reader.

## Architecture

FastAPI serves `GET /api/instrument/{resource}` locally and through the existing Vercel `api/index.py` handler. The browser passes a symbol, optional asset hint, reporting period or a named topic. The server selects the upstream. Public routes accept no provider URL or credentials. The existing chart, quote, daily-history and correlation clients still own their datasets.

| Files | Responsibility |
| --- | --- |
| `backend/providers/instruments.py`, `sources.py` | Routing, optional providers, bounded public responses, per-process caching, concurrent request sharing, retry and provenance |
| `yahoo.py`, `calendar_data.py` | Chart metadata, longer close history, splits and ex-dates, calendar schedules and data releases |
| `financials.py`, `edgar.py` | Financial periods, comparable fields, SEC company facts, submissions and links |
| `feeds.py` | Publisher feeds, issuer releases, dated articles, topic discovery and deduplication |
| `funds.py`, `index_data.py`, `asset_context.py` | Issuer data, separately tagged look-through, actual index statistics, CFTC, currency and crypto context |
| `frontend/services/instrument-data.js`, `frontend/terminal/instruments.js` | Shared client requests and instrument type selection |
| `frontend/terminal/desk.js`, `markets.js`, `instrument-panel.js` | Dock, reader, symbol synchronization and daily history reuse |
| `instrument-overview.js`, `instrument-metrics.js`, `financial-statements.js`, `instrument-fundamentals.js` | Asset-aware panels and derived metrics |
| `instrument-news.js`, `instrument-events.js`, `instrument-ui.js`, `instrument.css` | Reader, article groups, filtering, calendar, source disclosures and shared styles |

The browser keeps one in-flight request per dataset, symbol, period, asset hint and topic. Tabs render into isolated subtrees. A late response for a previous symbol cannot replace the new one. On the server, the transport caches parsed data. News and batch quotes generally last five minutes, archive data one hour, schedules four hours and statements six hours. Directory and N-PORT lookups can last a day. Negative results last one minute. The refresh control rechecks the server cache and allows news revalidation after one minute. It cannot override a provider cooldown. Public transport retries a transient network or server failure once. HTTP 429 respects Retry-After. The instrument route has a 22-second budget.

Use `status`, `provider`, `asOf`, `fetched`, `delayed`, `estimate`, `proxy`, `rows` and `issues` when consuming a dataset. Mixed responses carry row-level attribution. A missing reporting date stays null. A meeting date is a scheduled date, distinct from retrieval or publication. Treat all external instrument data as delayed. Rows can include `calculated`, `estimates` and `fieldSources`. The interface uses a dash for an unavailable field and keeps genuine numeric zeros. A validated feed with no matches may be `empty`. Failures are `unavailable`, `timeout`, `restricted`, `unconfigured` or `rate_limited`. An inapplicable resource returns `unsupported`.

## Data and interpretation

Expand Instrument summary to request a brief [Wikidata](https://www.wikidata.org/wiki/Help:Data_access) description and country for an equity. This supplementary lookup requires one active listing matching both the ticker and the identified Nasdaq or NYSE exchange. It does not supply quotes or determine financial metrics.

Ownership can display [FINRA consolidated short interest](https://developer.finra.org/docs) by settlement date for authorized users. It is separate from daily short volume. With the adapter disabled the panel still shows reported shares when present, plus accessible ownership filings.

FX context uses the [BIS policy-rate download](https://data.bis.org/static/bulk/WS_CBPOL_csv_col.zip) and credits the BIS series for each currency. It takes the two most recent dated daily observations and skips monthly aggregates. The New York Fed effective federal funds rate remains a separate series. See the [BIS terms of use](https://data.bis.org/help/legal) before public display.

- **Overview** uses current quotes and the terminal's daily OHLCV history. The long archive extends close-to-close performance to ten years where history exists. Cash distributions are excluded. The baseline is the last observed close at or before the requested boundary within seven days. The risk window covers up to a year. Daily return dispersion uses the existing covariance implementation. Annualization uses 252 sessions or 365 for crypto. Beta uses matched S&P 500 returns. Moving averages, MACD, RSI and ATR reuse the terminal indicator library. Estimated market cap uses the current quote and a disclosed share count.
- **Equities** use Yahoo statement time series and [SEC EDGAR](https://www.sec.gov/search-filings/edgar-application-programming-interfaces), supplemented by authorized FMP reports. Reports keep fiscal dates, periods and currencies separate. Comparable year and quarter changes use the absolute prior value, leaving a zero denominator unavailable. TTM accepts reported trailing data or four consecutive quarters. Snapshot balances use the latest period. EPS is never summed. Dividend totals are trailing ex-date amounts. Payment dates require a separate disclosure. Estimates, ownership and individual ratios can be absent.
- **ETFs** use [State Street product data](https://www.ssga.com/library-content/products/fund-data/etfs/us/spdr-product-data-us-en.xlsx), issuer holdings workbooks, [Invesco QQQ](https://www.invesco.com/qqq-etf/en/about.html), [iShares IWM](https://www.ishares.com/us/products/239710/ishares-russell-2000-etf-iwm-us-class) and series-checked SEC N-PORT for [SMH](https://www.vaneck.com/us/en/investments/semiconductor-etf-smh/holdings/). SPY, DIA and the 11 Select Sector funds use the dated NAV, total net assets, gross expense ratio and tracking benchmark where supplied. The holdings and product dates may differ. When direct sector labels are missing, same-date [ITOT](https://www.ishares.com/us/products/239724/ishares-core-sp-total-us-stock-market-etf/latest-holdings.csv) labels classify matching tickers. Unmatched weight stays unclassified.
- **Indices** keep the requested chart symbol. The composition section labels SPY, QQQ, DIA and IWM as ETF proxies for ^GSPC, ^NDX, ^DJI and ^RUT. Their holdings, concentration and weights describe the funds. Only the separately published Index Dividend Yield field with a matching benchmark supplies direct State Street index yield. Index valuation series must match the exact index symbol. Breadth requires an authorized membership feed and full same-session constituent quotes. Missing members or mixed sessions suppress counts. This setup does not guarantee availability of index aggregates or historical valuations.
- **Other assets** use [CFTC futures-only reports](https://publicreporting.cftc.gov/stories/s/Legacy-Futures/yjak-hhbj/) for weekly market-wide open interest, [BIS policy rates](https://data.bis.org/topics/CBPOL) and [New York Fed EFFR](https://www.newyorkfed.org/markets/reference-rates/effr) for currencies, and [CoinGecko](https://www.coingecko.com/en/api/pricing) for BTC and ETH market and supply data. A rolling contract may lack a published settlement or expiration.
- **News** combines ticker, company, sector and industry searches with Yahoo RSS, issuer releases, SEC filings, CNBC, CoinDesk, EIA and [Federal Reserve feeds](https://www.federalreserve.gov/feeds/feeds.htm). Feed labels describe context when direct ticker attribution is absent. Categories and grouping are local heuristics. The reader links to each source and limits feed excerpts to 22 words. It fetches no article body.
- **Events** combine official corporate announcements, filings and actions with [Federal Reserve meetings](https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm), dates adapted from the [New York Fed calendar](https://www.newyorkfed.org/research/calendars/nationalecon_cal.html) under its [terms](https://www.newyorkfed.org/privacy/termsofuse), [BEA](https://www.bea.gov/news/schedule), [BLS](https://www.bls.gov/developers/api_signature.htm) and [US Treasury auctions](https://fiscaldata.treasury.gov/datasets/treasury-securities-auctions-data/). Importance is a StocksAI category. Monthly BLS observations may reflect revisions. They appear separately from the calendar so a later revision cannot be mistaken for a release-day actual. The [FMP calendar](https://site.financialmodelingprep.com/faqs?code=calendar) uses UTC. Missing forecasts, actuals or times remain unavailable.

## Deployment and permissions

Store optional server variables in an ignored `.env` locally or the deployment environment. Restart or redeploy after changes. Never prefix keys with `VITE_`.

| Variable | Use |
| --- | --- |
| `SEC_USER_AGENT` | Set the actual organization and contact email for [SEC fair access](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data). Requests are spaced by at least 300 ms per instance. |
| `FMP_API_KEY`, `FINNHUB_API_KEY` | Optional authorized supplements for financials, estimates, ownership, news, events, ETF details and index data. Dataset coverage varies by plan. |
| `FMP_DISPLAY_LICENSED`, `FINNHUB_DISPLAY_LICENSED` | Each must be 1 on Vercel to use that provider in the new instrument routes. |
| `INSTRUMENT_DISPLAY_LICENSED` | Set to 1 on Vercel only with display rights for all enabled personal-use instrument feeds. Otherwise these requests are restricted. |
| `GOOGLE_NEWS_RSS_ALLOWED`, `NEWS_IMAGES_LICENSED` | Disabled by default. Enable separately only where discovery feeds and publisher images are permitted. |
| `FINRA_ACCESS_ALLOWED` | Set to 1 only for users authorized under [FINRA API terms](https://developer.finra.org/finra-api-terms-service). The Vercel display gate also applies. |

Public accessibility alone grants no redistribution rights. Review [Yahoo's data policy](https://help.yahoo.com/kb/SLN2310.html), [FMP licensing](https://site.financialmodelingprep.com/pricing-plans), [FMP stable endpoints](https://site.financialmodelingprep.com/developer/docs), [Finnhub plans](https://finnhub.io/pricing) and issuer and publisher terms. Existing quote routes remain outside the new display switches. For a public or multi-instance deployment, confirm rights across every feed, enforce shared upstream limits and cache budgets, and protect the route against excessive traffic. Local caches and cooldowns are per process.

## Verification

Run `npm run validate:structure`, `npm test`, `npm run test:py` and `npm run build`. Start the built site with `npm run backend`. Run `node tests/e2e/instrument-intelligence.mjs` with Google Chrome installed. The default URL is http://127.0.0.1:4185. Set `STOCKSAI_QA_URL` to change it. The live suite needs network access. Captures stay in ignored `captures/instrument/`.

Inspect `/api/instrument/news?topic=chips`, `/api/instrument/statements?symbol=AAPL&period=quarterly`, `/api/instrument/index?symbol=%5EGSPC`, `/api/instrument/index-stats?symbol=%5EGSPC`, `/api/instrument/economic` and `/api/instrument/readings`. The proxy flag applies only to index look-through. A live display check can pass while individual datasets are explicitly unavailable.

## Implementation inventory

| Location | Created | Modified |
| --- | --- | --- |
| Repository | | `.env.example`, `README.md` |
| `backend/` | | `server.py` |
| `backend/providers/` | `asset_context.py`, `calendar_data.py`, `edgar.py`, `feeds.py`, `financials.py`, `funds.py`, `index_data.py`, `sources.py` | `instruments.py`, `yahoo.py` |
| `frontend/services/` | | `instrument-data.js` |
| `frontend/terminal/` | `financial-statements.js`, `instrument-events.js`, `instrument-fundamentals.js`, `instrument-metrics.js`, `instrument-news.js`, `instrument-overview.js`, `instrument-ui.js`, `instrument.css` | `desk.css`, `desk.js`, `instrument-panel.js`, `instruments.js`, `markets.js` |
| `tests/` | `backend/test_instrument_intelligence.py`, `unit/instrument-intelligence.test.js`, `e2e/instrument-intelligence.mjs` | `e2e/app.e2e.mjs`, `e2e/recovery.e2e.mjs`, `e2e/recovery-qa.mjs` |
| `docs/` | `architecture/INSTRUMENT_INTELLIGENCE.md` | `architecture/PROJECT_STRUCTURE.md`, `progress/PROGRESS.md` |

The application suite checks the current five index rows and verifies that the chart shows the error the provider manager returned for an invalid symbol. The Playwright recovery check uses the actual AUREON candle colors. The Puppeteer recovery check exercises both price and news on the built site. Run those two checks separately because they share local port 4187.
