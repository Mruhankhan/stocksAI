# stocksAI AUREON implementation log

## Paper workspace redesign

- Added eight account metrics, a range-selectable equity chart with nearest-record inspection, responsive ledgers, simulated order preview and settings. A single recorded balance stays a single point.
- The six desktop panels use shared edge interactions and persist proportions in `stocksai.grid.paper.v1`. Automatic row allocation favors populated tables until manual sizing. Below 960px the panels stack. The existing simulation engine and `stocksai.paper.v1` account store remain unchanged.
- Production build, structure validation, 120 unit tests, workspace navigation, market panels and `node tests/e2e/paper-workspace.e2e.mjs` passed. Chrome covered four desktop sizes, all 48 edge/corner interactions, reload persistence, simulated buys and sells, conditional orders, protective exits and equity reconciliation. Reviewed mobile at 390px.
- Browser order checks used isolated quote fixtures. Live provider availability remains unverified. Vite warned about large bundles.

## Open Waters and standalone Paper workspace

- Replaced the retired AISstream integration with direct browser subscriptions to [Open Waters AIS](https://openwaters.io/ais/). No persistent Vercel process or API key is needed. Global view follows Oslofjord, then an 8° × 8° box follows the selected location or map pan. Fintraffic remains available independently. See [Maritime data](../Maritime-data.md) for attribution and coverage.
- Paper now opens at `/paper.html` via the rail or G S. The original saved account key and tutorial ID remain in use. Old `/backtest.html?tab=paper` links redirect with the other parameters intact.
- Production build, structure check, 25 backend tests, 10 focused unit checks and both workspace navigation and market panel Chrome suites passed. Inspected 1440 px and 390 px layouts. Local Chrome received 441 Open Waters vessels and 561 Fintraffic reports in one sample, changed focus to Helsinki and closed the socket on pagehide.
- Remaining checks include the deployed site's WebSocket policy, receiver coverage by location and provider terms for commercial use. No deployment performed.

## Regional maritime observations and stock coverage (superseded AIS setup)

- Without an AISstream key, Maritime uses filtered [Fintraffic / Digitraffic](https://www.digitraffic.fi/en/marine-traffic/) reports for Finnish waters ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Select Finland AIS. Positions refresh once a minute and metadata every 15 minutes per instance. Tracks hold at most 12 distinct fixes within an hour. Reference routes remain static. No historical archive is connected.
- Live local Chrome check showed 583 recent vessels, 556 named, and observed counts around Helsinki, Turku and Oulu. The wider AISstream feed still requires AISSTREAM_API_KEY on a persistent backend. No key was available for testing it.
- Stock Overview uses available trailing, quarterly and annual reports and distinguishes period-end P/E and estimated capitalization. Dividend history separates verified empty periods from failed requests. Chrome showed ALAB’s covered period without dividends and populated AAPL and NVDA histories. No diluted EPS was returned for ALAB in the local Yahoo sample.
- Both SEC endpoints returned HTTP 403 locally. Check SEC_USER_AGENT and authorized provider configuration in docs/architecture/INSTRUMENT_INTELLIGENCE.md. Hosted access remains unverified. Display permission checks are unchanged.
- Production build, repository validation, 56 backend tests, 17 frontend tests and targeted Chrome checks for Maritime, linked symbols, restricted data and empty dividends passed.

## Fullscreen Expert wave

- Render the wave on an OffscreenCanvas worker independently of workspace loading. Reuse a pixel buffer capped at 1.25 MP for the fullscreen dots. Use the same renderer on the main thread if worker setup fails. The slider retains its miniature canvas and reduced motion still skips the effect.
- At 1869 × 788, Chrome recorded 38 browser callbacks during the wave before this change and 115–116 afterward. Maximum gap fell from 167 ms to 33–50 ms. The worker test sampled 103 canvas paints with a 20 ms p95 gap. These offline measurements do not guarantee physical display rates.
- Production build and six island viewports passed. Inspected the rendered 1440 px wave. Run `node tests/e2e/expert-motion.e2e.mjs` with and without `--fallback` after building. Both paths passed. Physical mobile and live-feed profiling remain open.

## Expert slider handoff

- Paint the first wave before the fade, keep the workspace on a compositor layer during impact, and stop drawing rain when the gold surface fills the viewport. Cap the terrain buffer at about 2.1 megapixels and use area-matched squares for distant dots. Keep the original animation duration and reduced-motion path.
- Production build passed. Chrome island tests passed at 360, 390, 430, 768, 1440 and 1920 px. Run `node tests/e2e/expert-motion.e2e.mjs` after building to profile a full drag with offline APIs.
- At 1440 × 900 the baseline recorded 62 animation frames and a 150 ms maximum gap. Three updated runs recorded 90, 70 and 72 frames with a 67 ms maximum gap each. These are headless Chrome animation callbacks, not guaranteed display rates. Live-feed and physical mobile performance remain unmeasured.

## Market panels and Maritime map

- Filter malformed candles and duplicate updates before aggregation and drawing. Flat candles use centered ticks. The crosshair is clipped separately from axis labels. Single-timestamp equity histories use a centered point and one date.
- Removed Workspace from the navigation rail. The floating island and Alt+I remain. The embedded workspace binds navigation when its rail mounts, without waiting for tile requests. The paper ticket checks estimated buy cost before submitting to the simulator.
- Events, news and fundamentals consolidate provider issues and support retries. Calendar filters can reset. Reports keep the selected period on retry. Matrix data follows the linked instrument and watchlist while retaining filters, time window and triangle mode.
- Local provider checks returned 5 annual, 7 quarterly and 2 TTM Yahoo Finance records for GOLD, and 5 annual, 5 quarterly and 2 TTM for CADL. SEC EDGAR returned restricted. The hosted deployment was not tested. Use an accurate SEC_USER_AGENT contact and check applicable display permissions before enabling a provider in production. Retry respects upstream throttling and negative caches.
- The Leaflet implementation and source/configuration notes are in [Maritime data](../Maritime-data.md). Published route classes are historical. No operating-status feed is connected. Optional AIS positions and tracks remain separate from the demo fleet.
- Production build and 119 frontend tests passed. Python ran 188 tests with one skipped. Chrome checks covered the seven rail items, delayed tile navigation, island persistence, workspace recovery, map jumps, mobile drawer, source restrictions and partial coverage, CSV and matrix changes, and oversized simulated orders. Market browser regressions use fixtures. Live AIS and a licensed CARTO key remain unverified. Vite warned about bundle size and Python emitted socket cleanup warnings.

## Guided tutorials

- Five expandable categories organize 22 tutorials. All 194 steps show a brief instruction with optional Learn more and visible cautions. The initial lesson body averages 10 words, down from 40. The longest prompt including its caution is 22 words.
- Search selection, interval changes, adding a watchlist symbol, island expansion and collapse, and Dockview panel moves advance on successful interaction. Reading steps keep Next. Skip leaves gaps for Resume. The original storage key now also stores individual completed step indexes so skipping cannot inflate the gold meters. Existing contiguous counts migrate on load.
- Updated the browser checks for the new menu and automatic advancement. Production build, 117 unit tests, structure validation, panel border checks and guided Chrome flows passed, including mobile interval changes and resuming after a skipped step. The cross-workspace tutorial smoke test passed without the local market API running.
- Remaining coverage includes physical phones, live-data-dependent steps and a manual walkthrough of every lesson. The copy audit covered all prompts. Browser checks covered representative interactions. Vite retains the existing large bundle warning.

## Expert slider gold cascade

- At 25% travel, gold beads start falling across the full viewport width. The pile follows slider travel in both directions and clears on cancellation. The island remains above the animation. Reduced motion skips the effect.
- A cached texture draws the settled layer. Only airborne beads and the surface are animated individually. The pile height follows slider progress independently of frame rate and particle count.
- Production build and Chrome island tests passed. Desktop checks sample the canvas at three heights during forward and reverse drags. The mobile test profiles use reduced motion. Physical device performance remains unverified.

## Terminal recovery, navigation and Expert activation

- First launch uses the six-panel Multi-Market Terminal preset. Valid standard v1 layouts migrate to stocksai.aureon.workspace.v3. Empty or corrupt standard layouts recover on boot. Closing the last panel exposes a restore card and six quick additions. Expert has its own stocksai.aureon.expert.v3 layout and starts empty.
- The Terminal document owns the island and keeps the existing chart mounted. Backtest, Portfolio and Maritime load their existing HTML entries in a same-origin frame during Terminal navigation. Direct visits initialize a standalone island using the saved corner and expansion state. Workspace and Alt+I reopen it. Keep same-origin framing available when changing deployment headers.
- Island shortcuts preview splits and bounded floating panels. Dockview owns ordinary tab moves. The surrounding frame handles tab drops in margins exposed by resizing. The search palette uses a gold focus ring. The Expert track starts bounded particle feedback at 25% and scales shake with progress. Reduced motion suppresses both effects.
- Production build, structure validation and all 117 unit tests passed. Offline Chrome checks covered boot recovery, navigation, quick additions, empty canvas and gutter drops, snap previews, short screens, activation at six widths, grouped closes and border resizing. Vite still warns about chunks over 500 kB.
- Remaining QA includes physical mobile devices and live-provider checks on deployment. Browser tests stub market requests and sockets.

## Panel boundaries and tutorial progress

- Six-pixel edge detection feeds Dockview's own floating and grid divider interactions. The outer frame stores margins with the layout. CSS grid workspaces store track sizes by viewport, and the News and Tutorials drawers save their geometry separately. No visible grips were added.
- Tutorial cards and the overall workspace meter use completed lesson counts in stocksai.tutorial.v1. Existing saved positions and finished tour IDs initialize the counts. Going back does not subtract progress. Completed cards restart for review.
- Verification includes the production build, 117 unit tests, structure validation and offline Chrome checks in tests/e2e/panel-borders.e2e.mjs and tests/e2e/grid-borders.e2e.mjs. The browser checks cover cursors and dimension changes in eight directions, lesson progress, and layout restoration. Recheck splitter selectors on Dockview upgrades. Physical devices and live market providers were outside these checks.

## Tutorials menu cleanup

Removed the learning-path chooser and its welcome dialog, handlers and styling. Kept all 21 tutorials and saved lesson positions. Production build and 117 unit tests passed. Chrome verified the chooser is absent, Escape closes the menu and Resume opens the saved lesson.

## Terminal rail and island panel parking

- Retained the desktop left rail, brand, centered search, alerts, settings and guide. Removed repeated top navigation and visible status footer. Mobile rail scrolls horizontally.
- X closes a whole Dockview group. Right-click the header for advanced options. Only absent panels appear in the island, including after reload. Drag a tab into the island or drag a tile out to float or dock. Existing Expert layouts and the shake preference remain available with the slider animation.
- Verified production build, structure, 117 unit tests, offline Chrome checks at six widths and the grouped close/restore test. Offline tests do not verify live feeds. Physical-device QA remains open.

## AUREON workspace island and Expert entry (prior iteration)

- The terminal header plus is replaced by a bottom-left island. Open it for panel shortcuts, layouts, the shake preference and the embedded Expert slider. Drag a Dockview tab onto the island to close it into its shortcut. Restoring uses the active group.
- Full travel or keyboard End/Enter starts one GSAP transition. The logo rotates with travel. A 200 ms impact moves the body up to 5 px. Reduced motion bypasses the cinematic. A separate persisted preference disables only shake.
- The perspective point grid uses batched Canvas 2D drawing, capped pixel density and a 30 fps slider loop that stops when closed or hidden. The fullscreen camera runs only during activation.
- /expert.html shares the terminal entry via Vite, FastAPI and Vercel. History navigation keeps mounted panel nodes and switches independent Dockview stores. The Expert layout combines two charts, markets, sectors, allocation and correlation. Use Return to Terminal in the island to restore the prior layout.
- Verification: production build, repository structure and 117 frontend unit tests passed. Run node tests/e2e/workspace-island.e2e.mjs after building for offline Chrome checks at 360, 390, 430, 768, 1440 and 1920 px. Screenshots are ignored under captures/island/.
- Remaining QA: physical iOS Safari, low-end hardware frame pacing, live feeds and deployed routing. This pass reuses existing analytics. Additional research engines, custom shortcut stacks and exact original dock placement on restore remain outside this interaction pass.

## Restricted symbol news

When direct headlines are missing, supported company names can discover
publisher links shared on Hacker News via Algolia. Filter by company title
and exact publisher domain. Shared dates are submission times. The GDELT
lookup also covers other instrument classes. Group provider failures by
status and offer direct source links when coverage is missing.

Verified AAPL in local Chrome with Vercel display permissions disabled.
The drawer showed publisher links including Reuters and The Verge. Build,
structure validation, 117 JS and 29 instrument Python tests passed. Check
live availability after deployment. No change to display permissions.

## Gold and silver news fallback

When primary news is unavailable, GC=F and SI=F try the [GDELT Project](https://www.gdeltproject.org/)
with explicit indexing timestamps. If that feed is also unavailable, show
dated CFTC reports and separately labeled Federal Reserve releases alongside
a link to the instrument's Yahoo news page. Display permissions stay intact.
Chrome with Vercel restrictions enabled showed six official updates for GC=F.
GDELT returned HTTP 429 in live testing, so its success path was checked
with a fixture. Build, structure, 117 JS and 28 instrument Python tests passed.
Live headline availability on the deployment still needs verification.

## Instrument intelligence

Implemented the four asset-aware Instrument tabs and the independent News
drawer. [Data sources, permissions and verification steps](../architecture/INSTRUMENT_INTELLIGENCE.md)
cover the FastAPI adapters, shared client requests and per-process caches.
The chart, watchlist, sector map and correlation matrix retain their existing
quote and history clients. A separate price archive provides longer baselines
and corporate actions. Index exposure through funds is explicitly marked as
an ETF proxy. The separate index statistics route requires exact benchmark
identity and complete same-session inputs for breadth.

Local checks passed for the production build, repository structure, 117
JavaScript tests and 182 Python tests with one skip. Chrome covered all 21
requested instruments, 24 Market Overview rows, 11 sector tiles, linked
and independent symbols, news and events, resizing, matrix CSV, failure and
recovery, mobile layouts, all 14 app checks and 20 backtest scenarios.
Inspected rendered overview, financial trends, news and calendar views.
Vite reports large chunks. Python emits FastAPI deprecation and Windows
transport cleanup warnings.

Keyless probes returned equity reports, AAPL annual, quarterly and TTM
history, six exchange-matched descriptions, all 11 news topics, BLS
readings, Federal Reserve, BEA, New York Fed and Treasury events.
State Street supplied dated product data for SPY, DIA and all 11 sectors,
plus distinct benchmark dividend yields for ^GSPC and ^DJI. SPY, QQQ, DIA,
IWM and XLY returned holdings and sector coverage.
The BIS query endpoint returned 503. The published bulk file supplied both
currencies for EURUSD, JPY=X and GBPUSD. CFTC and CoinGecko supplied all
four futures and both crypto contexts. The production recovery check also
verified chart and news restoration on the same page after an outage.

Remaining coverage depends on upstream access. SEC EDGAR and the BLS
schedule returned 403 locally. BLS monthly observations worked. SMH
holdings, certain company facts and index valuations could not be verified
from these feeds. Leave gaps explicit. FINRA access, Google News discovery,
thumbnails and licensed Finnhub/FMP data have separate permissions.
Before public deployment verify redistribution rights, shared upstream
limits and credentials against the authorized plans. No public deployment
or credentialed end-to-end verification was performed.

## AUREON panel refinement

Sector tiles now follow the panel dimensions and use a weighted binary treemap
only with all 11 positive weights. Short labels keep the full details in the
tooltip. Correlation coefficients stay white across the fixed diverging scale.
Inspected Chrome renders at 1280×760, 1536×960 and 1920×1080 plus the expanded
matrix. The build, 109 JS tests and terminal browser suite passed. Live sector
weights remain unavailable locally, so renders used the unweighted fallback.

## Terminal market panels

Completed provider-aware chart selection, shared sector snapshots, weighted
heatmap fallback, matrix plots and optional instrument feeds. See the provider
setup in docs/architecture/PROJECT_STRUCTURE.md. Production build, structure
validation and 109 JS tests passed. Python ran 161 tests with one skip.
Verified all 24 live Yahoo chart and quote pairs at 5m. Chrome checked overview
clicks, 11 sector tiles, four tabs for AAPL/NVDA/SPY/QQQ/XLY, matrix selection,
triangle mode, CSV and expanded desktop/mobile resizing. Pending licensed keys
for live enriched records and SPY sector weights. Vercel deployment untested.

## Terminal chart style

Legacy Bars preferences now open as filled candles. Explicit OHLC choices persist via
`ohlcSelected`. The existing renderer and market data are unchanged. All 107 frontend
tests passed, including the saved-style regression test. Visual review remains open.

## Resume here

**The research workspaces are usable. The full design brief remains partially implemented.** The original redesign started from `cf85351`. Work resumed at `fe600bf` on `main`, tracking [Mruhankhan/stocksAI](https://github.com/Mruhankhan/stocksAI). This checkpoint preserves the upstream font import fix from `15b474c` and includes the workspace, testing and documentation updates below. No broker connection or live orders were added.

- Read the [workstation guide and source map](../Archive/AUREON.md) and [design system](../design/design.md). The user supplied two reference images and the 33-section AUREON brief. Use them for layout, hierarchy and interaction design. Keep reported values tied to available sources.
- Start with `git status --short`. Preserve existing work. Use `npm run backend` on 4185 and `npm run dev -- --port 4296 --strictPort` for the frontend. The [local terminal](http://127.0.0.1:4296/terminal.html) and [screenshot gallery](http://127.0.0.1:4296/captures/aureon/review.html) use this port.
- The gallery, screenshots and raw logs are local, ignored files. Keep this tracked progress log up to date after each milestone. The next engineering priorities are described below.

## Completed features

- Shared midnight and gold shell on Terminal, Backtesting, Portfolio and Maritime. Local licensed fonts, search, keyboard navigation, recent and favorite commands, workspace navigation, data labels and compact bottom navigation.
- Terminal with resizable and dockable groups, tabs, maximize and restore, desktop floats, close and reopen, nine templates, JSON import and export, separate phone, tablet and desktop layouts, and symbol link colors with independent mode.
- Canvas price series, five themes, six chart types, editable overlays, lower panes, indicator templates, touch zoom, pan, replay controls and an optional second daily chart. The drawing editor includes selection, endpoints, move, properties, lock, hide, duplication, deletion, undo and redo. Saved annotations use symbol and interval.
- Watchlist, ETF proxy overview, sector tiles, instrument details and historical range. Shared allocation ring and aligned correlation matrix with filters, expansion and coefficient inspection. Portfolio supports panel swapping, resizing, expanded views and historical reports.
- Terminal equity and benchmark comparison. Backtesting includes a rule editor, historical performance, drawdown, distributions, monthly returns and ledger. The existing analysis tabs remain accessible. Maritime shows a reference map, explicit AIS capability and a separate opt-in simulated fleet.
- Fixed a detached quote header, a missing phone rail, conflicting ring and curve styles, a stale zero-width overlay after restore, truncated monthly headings, short-screen chart compression and a missing touch click after pinch. Strengthened input edges, compacted the matrix, fixed overlapping overview rows and kept delayed source information visible on phones.
- Added market-data revision tests and a retry-state check. The chart drops invalid ranges, keeps the last valid revision per timestamp and sorts before aggregation. Missing previous close is shown as unavailable. Daily dates use UTC. A failed refresh marks retained candles as stale.

## Architecture decisions

- Vite routes use `src/features`, `src/app/shell`, `src/components`, `src/services` and `src/lib`. Avoid editing the lookalike legacy copies in `src/terminal`, `src/charts` and `src/workspaces`. Preserve the homepage, routes, tutorials, existing FastAPI contracts and research engines.
- Dockview 8.11.1 renders only the visible tab. Inactive controls move into a hidden container to keep their handlers and selectors available. Layouts serialize under `stocksai.aureon.workspace.v1`. The primary chart retains the existing Canvas lifecycle. Lightweight Charts 5.4.0 handles the equity comparison.
- The terminal and portfolio share allocation and correlation components. Daily correlations require the same start and end observations across all selected assets. Constant series have undefined correlation. Unavailable sources stay visibly unavailable. Font and chart-library licenses are under `public/licenses`.
- Playwright is a direct development dependency pinned to the version already installed through the CLI. Browser tests use an isolated Chrome profile, real local services, and a controlled failure response for the offline check.

## Verified results

| Check | Latest observed result |
| --- | --- |
| `npm run build` | Passed. Vite warns about chunks over 500 kB for Terminal and MarketWorld. An earlier font import failure was corrected using the package entry points. |
| `npm test` | 106 passed including five new candle, correlation and pane tests. |
| `npm run test:py` | 157 run, 156 passed, 1 skipped, 0 failures. FastAPI and Starlette deprecation warnings and async resource cleanup warnings remain. |
| `npm run test:aureon` | 19 passed, no uncaught browser errors observed. Final run includes chart editing, reload, six series, linking, panel drag, persistence, resize, maximize, matrix and ring details, both reports, failed data, phone pinch, rotation, full screen, panel swaps, settings reachability and sticky header checks. |
| Responsive capture | 48 route and viewport combinations using isolated browser storage. No uncaught errors or document width overflow reported. Manual review sampled desktop, tablet and phone captures. |
| Gallery | 65 image selections decoded from the local file and again through Vite. Original desktop and phone views, final views and the populated historical report are selectable. |
| Hallmark finish review | Automated lint remains nonzero with 4 FAIL, 76 REFLEX and 10 WARN. The three sticky-header reports and two settings fields in the single overlap report were checked separately in Chrome. No collision reproduced in the measured visible regions. Both inputs accepted a Playwright actionability check after scrolling at 1440 and 375 pixels. |
| `git diff --check` | Passed. Git may print LF to CRLF conversion notices on Windows. |

The last integration run corrected an earlier test ordering error that left terminal checks on Portfolio. The retained logs are in `.hallmark/` under `e2e-last.txt`, `unit-last.txt`, `py-final.txt`, `last-build.txt`, `isolated.txt` and `last-review.txt`.

### Capture and visual review

Run the following with both services ready. Override `STOCKSAI_QA_URL` to test another local port.

```powershell
npm run test:aureon
node scripts/aureon-qa.mjs terminal,backtest,portfolio,maritime 360x800,390x844,430x932,844x390,768x1024,1024x768,1024x1366,1280x720,1440x900,1920x1080,2560x1440,3440x1440
```

The original 20 captures live in `.hallmark/before`. They show the original shell while the data API was offline. The 48 responsive images and `backtest-results.png` are in `captures/aureon`. Open `captures/aureon/review.html` locally for comparisons. A fresh clone will need to regenerate the screenshots and will lack the original local baseline.

**Hallmark finish review, in-thread.** The reference's central candlestick hierarchy, stacked lower indicators, navy panels, gold focus and CTA, sector colors, segmented allocation and correlation cells are present. The old header made the ticker field easier to find. The new search and slash shortcut cover this flow. Small panels scroll and short charts temporarily hide lower indicators. The screenshot's example outcomes and unavailable company details were deliberately omitted. The historical report uses source values and leaves unrun optimization views empty.

The remaining style flags primarily concern dense spacing, small controls, chart graphics, weights, sticky elements, dark-to-gold gradients and narrow tables. The ring is a labeled data visualization. Retain independent scrolling and row identities. Check the narrowest controls on physical devices before claiming accessibility conformance. The visual tool retained 7/7 links and 106/106 fields. Two old empty-state headings and one older heading were absent from the loaded captures. The clock also changed.

## Remaining work in priority order

1. Complete physical touch and screen-reader testing, focus and contrast checks, and review of the four raw layout flags. Test all drawing tools, malformed workspace imports, duplicate and rename flows, floating panels, mobile rotation with custom layouts and recovery after prolonged feed loss. Check long sessions and large-series performance.
2. Extend layout support beyond the current primary and second chart. Arbitrary three, four and six chart grids, synchronized crosshairs and time ranges, cross-timeframe drawing controls, workspace-specific drawing sets and full docking on every route remain incomplete. The terminal matrix uses its initial basket until remounted.
3. Finish the broader table controls and analytical views from the brief. Validate data adjustments, costs, benchmark alignment, replay and optimization paths independently before claiming full research integrity. The browser suite exercises representative workflows.
4. The current setup lacks connected news, earnings calendar, complete company fundamentals, sector constituents, reliable fund classifications and historical AIS. No AIS key was present. Confirm source permissions and contracts before turning on new integrations. Continue to distinguish delayed, cached and simulated views.
5. Review bundle splitting and backend async cleanup. Re-run verification after changes. Deployment status is separate from the Git checkpoint.
