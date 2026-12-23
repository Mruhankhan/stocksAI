# StocksAI — Project Recovery Audit

> **Historical document.** File paths below are from before the 2026-12-05 restructure. See `docs/architecture/PROJECT_STRUCTURE.md` for the current layout.

Audit date: 2026-12-05. Branch: `claude/cool-carson-t6o77t` (identical to `main` at `081a047` when the audit started; working tree clean, no other branches with unmerged work).

This document records what the repository actually contained at the start of the recovery session, what was broken and why, and the order in which it was repaired. Findings marked **[fixed]** were repaired in this session; everything else is an open item for a later session (see `docs/DEVELOPMENT_HANDOFF.md`).

## 1. Method

- Read every top-level document (`README.md`, `MARKET_DATA_ARCHITECTURE.md`, `LEFT/*`, `docs/*`), `.env.example`, `package.json`, `vite.config.js`, requirements files, the saved `*-output.txt` logs and the last 20 commits.
- Read the backend (`server.py`, `providers/*`, `research/*`, `ai_gateway.py`) and the frontend data path (`src/charts/data.js`, `src/terminal/main.js`, `src/shell/shell.js`, `src/workspaces/portfolio/*`).
- Built an import-reachability graph from the four HTML entry points to find abandoned modules.
- Installed dependencies and ran both test suites before changing anything (73 JS tests and 121 Python tests passed — the suites never touched the network, which is why they were green while the app was broken).
- Started the backend and called every market route against the real providers.

## 2. Repository map

| Area | Location | State at audit |
| --- | --- | --- |
| Backend entry | `server.py` (FastAPI, port 4185 in dev) | Works; market routes failing (see §3) |
| Market providers | `providers/` (`yahoo`, `stooq`, `twelvedata`, `massive`, `finnhub`, `ais`, `manager`, `base`) | Failover engine present but broken in practice |
| Research engine | `research/` (14 modules, `/api/research/*`) | Complete on paper, 60 offline tests; never exercised on live data |
| AI gateway | `ai_gateway.py` (FreeLLMAPI, optional) | Degrades cleanly without a key |
| Terminal | `terminal.html` → `src/terminal/main.js` + `src/shell/*` | Stuck on "Connecting" when data fails |
| Portfolio | `portfolio.html` → `src/workspaces/portfolio/*` + `src/research/portfolio.js` | Fails to load SPY/QQQ/GLD (data layer) |
| Maritime | `maritime.html` → `src/maritime/*`, `providers/ais.py` | Honest 501 without `AISSTREAM_API_KEY` |
| Homepage | `index.html` → `src/cinematic/*` (React/R3F) | Builds; uses labeled illustrative data in Market Lab only |
| Backtesting (browser) | `src/backtesting/engine.js`, `metrics.js` | Tested, wired into terminal modal |
| Research UI modules | `src/backtesting/research/*` | **Not imported anywhere** (no tab controller) |

## 3. Market data — root causes of the reported failures

The user-visible errors (`Market data unavailable (502)`, `Market data could not be loaded`, terminal stuck on CONNECTING, overview `0/8 quotes`, portfolio unable to load SPY/QQQ/GLD) had **several independent causes that compound**:

1. **[fixed] aiohttp ignored proxy settings.** Every `ClientSession` was created without `trust_env=True`, so `HTTPS_PROXY`/`HTTP_PROXY` were ignored. On any network that requires a proxy (school, corporate, and this cloud container) every provider failed with a DNS/connect error that the engine reported as `yahoo is unreachable` → 502. Verified: the same request succeeded with `trust_env=True` and failed without it.
2. **[fixed] Stooq no longer serves keyless CSV.** `stooq.com/q/d/l/` now returns an HTML JavaScript proof-of-work page, and (per public reports since early 2026) the CSV download requires a CAPTCHA-issued `apikey`. The engine parsed the HTML as CSV, so the only keyless fallback always failed. It also requested daily data for weekly/monthly charts (`i=d` was hard-coded).
3. **[fixed] Invalid symbols tripped the circuit breaker.** A missing symbol raised a plain `ValueError` that the manager counted as a provider failure. Three typos in a row opened Yahoo's breaker for 120 s, and every subsequent request from every page (overview, watchlist, portfolio) failed with `circuit breaker open` — the `0/8 quotes` symptom.
4. **[fixed] Vite proxied `/api` but not `/ws`.** The live quote WebSocket could never connect in development, so the feed retried forever.
5. **[fixed] Status badge never left "Connecting".** `chartError()` did not update the feed badge, and WebSocket `status` messages (`degraded`, `reconnecting`, `polling`) were all rendered as `LIVE`, because `setDataBadge` treated a missing `realtime` flag as live.
6. **[fixed] A Vite 502 was indistinguishable from a provider failure.** When the backend is not running, Vite itself answers `502` with no JSON body. The UI now says the backend is unreachable and how to start it.
7. **[fixed] Daily timestamps differed by provider.** Yahoo stamps daily bars at the session open (09:30 New York), Stooq/Nasdaq/Massive/Twelve Data at midnight UTC. The portfolio aligns symbols by exact timestamp, so a portfolio whose symbols came from different providers had almost no shared dates.
8. **[fixed] Smaller defects:** Yahoo `previous_close` operator-precedence bug; `4h` returned 1h candles labelled 4h; daily history only reached 2 years although the portfolio offers 3; `server.handle_static` tested `dist/index.html` with `is_dir()` so the production build was never served; `research/data.py` Massive provider crashed when `start` was omitted; keyless quote polling read a 15-minute daily cache so "live" quotes did not move.

### Provider research (2026-12)

| Source | Key | Verified from this environment | Use |
| --- | --- | --- | --- |
| Yahoo Finance chart API (`query1`/`query2.finance.yahoo.com/v8/finance/chart`) | none | 200, OHLCV for 1m–1mo, pre/post | Primary keyless candles + quotes. Unofficial, undocumented, rate-limited; personal/research use. |
| Nasdaq public quote API (`api.nasdaq.com/api/quote/{sym}/historical`, `/info`) | none | 200, daily OHLCV (windows over ~5 y return an error, so requests are capped at 5 y), quote | Keyless daily fallback + quote fallback. Unofficial; needs `assetclass=stocks|etf`; intraday endpoint has price only (no OHLC), so it is **not** used for intraday candles. |
| Stooq CSV | `STOOQ_API_KEY` (CAPTCHA-issued) | HTML challenge without key | Optional daily/weekly/monthly fallback when a key is supplied. |
| Cboe delayed-quote CDN | none | Cloudflare 307 challenge | Not usable server-side; not integrated. |
| Twelve Data / Massive / Finnhub | yes | not tested (no keys) | Optional, unchanged. |

## 4. Other findings

- **Unreachable/legacy files** (not imported from any HTML entry; left in place because ownership is unclear and nothing references them): `app.js`, `styles.css`, `styles/home.css`, `src/home/*`, `src/scene/MarketScene.js`, `src/charts/MarketChart.js`, `src/cinematic/components/PaintedWorld.jsx`, `src/cinematic/scene/CinematicScene.jsx`, `src/cinematic/scene/particles.js`, `mobile-qa.tmp.mjs`, `recovery-qa.tmp.mjs`. Recommended: delete after the owner confirms.
- **`README.md` contradicted the code**: it advertised an "Always-On Chart Guarantee" that silently switched to illustrative candles. That fallback was removed from the market path by a later session (correctly — it disguised failures). **[fixed]** README now describes the real behaviour.
- **Research UI modules** (`src/backtesting/research/*`) render experiment records but have no tab controller and are not mounted. The backend contract they target exists. Left unmounted (frontend design is out of scope for this session); documented as the next integration step.
- **Saved log files** (`test-output.txt`, `py-test-output.txt`, `build-output.txt`) are UTF-16 PowerShell captures from an earlier Windows session; `py-test-output.txt` shows an import error that no longer exists. They are stale artefacts.
- **Survivorship bias**: the engine can only use currently listed symbols. It reports this rather than claiming to remove it (no point-in-time universe data is available).
- **FastAPI `on_event`** deprecation warnings — harmless; migration to lifespan handlers is a low-priority clean-up.

## 5. Prioritised repair plan (executed in this order)

1. Provider layer: proxy support, symbol-not-found vs provider failure, symbol normalisation, Stooq key + challenge detection, Nasdaq keyless provider, Yahoo host fallback, interval capability/aggregation, daily timestamp alignment, freshness labels, short-TTL keyless quotes.
2. Integration: Vite `/ws` proxy, static `dist` serving, feed badge states, backend-unreachable message, market overview loading in parallel.
3. Research engine: run real experiments end-to-end, fix defects found, share the provider stack (Nasdaq fallback), timestamp normalisation, documentation.
4. Tests: provider unit tests with recorded payloads, manager behaviour tests, live smoke script, browser E2E with Playwright.
5. Documentation: `docs/DEVELOPMENT_HANDOFF.md`, `MARKET_DATA_ARCHITECTURE.md`, `README.md`.

## 6. Findings made during the repair (addendum)

These were found while executing the plan above and are all **[fixed]** and covered by tests in `tests/test_recovery.py` unless noted.

1. **Terminal stuck on "CONNECTING": `websockets` was not installed.** uvicorn rejected every WebSocket upgrade to `/ws/quotes` with 404, so the live feed could never connect even with Vite proxying correctly. Added `websockets>=13.0` to `requirements.txt` and a `/ws` proxy (`ws: true`) to `vite.config.js`.
2. **All providers "unreachable" behind a proxy.** aiohttp ignores `HTTPS_PROXY` unless `trust_env=True`; every session is now created via `providers.base.make_session`.
3. **Wrong previous close for SPY.** Yahoo's `chartPreviousClose` is the close before the requested *range*, not the prior session; it is no longer used.
4. **Kurtosis returned ≈ −3** (`research/metrics.py`): the excess-kurtosis formula was wrong, so PSR/DSR were computed with the wrong moments. Now bias-corrected G2 (`excess_kurtosis`), `kurtosis = G2 + 3`, and skewness is population-moment G1.
5. **Walk-forward crashed on short test windows** ("At least N candles are required") because each test fold recomputed EMAs from scratch. Test folds now receive strictly-past warm-up bars; trading starts at the first test bar (no lookahead).
6. **`MAX_FOLDS` was applied after evaluation and aggregation**, so it limited only the display; it is now applied before evaluation and keeps the most recent folds.
7. **Break-even cost was overstated by 1.5×**: the extra cost was added to both spread and slippage. It is now added to slippage only and the output reports configured, additional and break-even one-way/round-trip bps.
8. **Experiment `resultHash` was not reproducible**: (a) Yahoo `adjclose` jitters in the last float32 digit and is anchored to "today"; replaced by deterministic dividend back-adjustment anchored to the window's last bar; (b) replayed records serialised `1.0` vs `1` differently; numbers are now canonicalised before hashing. `/reproduce` now returns `resultMatches: true`.
9. **The evidence summary could read as a proven edge** (DSR ≈ 0.99 for a long-only strategy in a rising market). Added `research/evidence.py`, a conservative label that requires walk-forward, DSR, PBO, random-entry null and cost-stress checks to all pass and always reports `provesEdge: false`. SPY/QQQ/GLD EMA crossover 2012–2025 is labelled `no-reliable-edge` (PBO 0.54, null p ≈ 0.6).
10. **Nasdaq quirks:** requests longer than ~5 years fail (now capped); `BRK%2FB` 404s while `BRK.B` works (dotted form used).

Not fixed (documented in `docs/DEVELOPMENT_HANDOFF.md`): unmounted research UI panels, unreachable legacy files, stale UTF-16 logs, FastAPI `on_event` deprecation, survivorship bias.
