# backend/providers/ — market data & instrument intelligence

Adapters for every external data source plus the orchestration layer.

## Core

| File | Role |
|---|---|
| `manager.py` | `ProviderManager` — the unified market-data engine. Candle failover: Twelve Data\* → Massive\* → Finnhub\* → Yahoo → Nasdaq (1D/1W/1M) → Stooq\*\* (1D/1W/1M). Quote failover: Finnhub\* → Twelve Data\* → Yahoo → Nasdaq → chart-derived summary. (\*) keyed via `.env`; (\*\*) `STOOQ_API_KEY` only. Owns TTL caches, request dedup, per-provider circuit breakers (3 failures → 120 s cooldown), the 25 s chain deadline, freshness labels and the shared 09:30 America/New_York daily-timestamp convention |
| `base.py` | Shared contract: `HttpProvider`, `ProviderError`, `DataEnvelope`, symbol normalization, candle validation/aggregation/alignment, US session keys, `make_session` |
| `yahoo.py` | Yahoo Finance chart API — **keyless** primary source for candles and quotes |
| `nasdaq.py` | Nasdaq public API — **keyless** daily-history and quote fallback |
| `twelvedata.py` / `massive.py` / `finnhub.py` / `stooq.py` | Keyed providers (see `.env.example` for limits and plans) |

## Instrument intelligence (`/api/instrument/{resource}`)

| File | Role |
|---|---|
| `instruments.py` | `InstrumentData.dataset()` — routes each resource to the right adapter; display-license switches |
| `sources.py` | Shared transport + provenance for the adapters below |
| `edgar.py` | SEC EDGAR submissions and duration-aware US GAAP company facts |
| `financials.py` | Statement normalization (reported vs calculated vs forecast kept separate) |
| `feeds.py` | Headline discovery via published feeds — no scraping, no generated copy |
| `funds.py` | Issuer-published holdings (a fund is never the index it tracks) |
| `index_data.py` | Whole-index measures independent of ETF look-through |
| `calendar_data.py` | Official release schedules, dated corporate actions |
| `asset_context.py` | Non-corporate datasets — never used to replace a selected quote |

## Maritime

| File | Role |
|---|---|
| `ais.py` | Optional AISstream WebSocket for broader coverage. Set `AISSTREAM_API_KEY` in the repository root `.env` and restart the persistent backend. |
| `digitraffic.py` | Keyless Finnish waterways fallback. [Fintraffic / Digitraffic](https://www.digitraffic.fi/en/marine-traffic/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Normalizes locations and vessel metadata, retains up to 12 distinct observations per vessel within an hour per backend instance. |

## Adding a provider

1. Subclass `HttpProvider` from `base.py`; return validated candles/quotes in
   the `DataEnvelope` contract (canonical symbol, freshness, provenance).
2. Register it in the right chain in `manager.py` (`_candle_chain` / quote
   chain) behind its API-key check.
3. Document the key in `.env.example`; add hermetic tests in
   `tests/backend/test_providers.py` / `test_market_engine.py`.
