# backend/ — Python server (FastAPI)

The single authoritative server tree. Everything is imported as `backend.*`.
Runs locally via `npm run backend` / `python -m uvicorn backend.server:app`
(port 4185) and on Vercel via `api/index.py` (which re-exports
`backend.server.app`).

| Module | Responsibility |
|---|---|
| `server.py` | App factory + module-level `app`. HTTP routes (`/api/chart`, `/api/summary`, `/api/symbols`, `/api/health`, `/api/providers`, `/api/instrument/{resource}`, `/api/ais/*`, `/api/ai/*`), the `/ws/quotes` WebSocket (`QuoteHub`), research router mount, and static page serving (`dist/` when built, source HTML otherwise) at `/`, `/terminal`, `/backtest`, `/portfolio`, `/maritime` |
| `ai_gateway.py` | FreeLLMAPI integration: model discovery, structured chart analysis, routing/fallback metadata. The API key lives only in the server environment (`.env`) |
| `providers/` | Market-data adapters + failover engine (`manager.py`), instrument-intelligence datasets, AIS vessel tracking — see `providers/README.md` |
| `research/` | Quantitative research & validation engine v1.1.0 (`/api/research/*`) — see `research/README.md` |

## Rules

- **Real data only.** Providers never fabricate prices; total failure raises
  `ProviderError` (404 unknown symbol / 502 with per-provider reasons). The
  only fallback is labelled stale cache.
- Every market-data response carries a freshness label: `live`, `delayed`,
  `cached`, `stale` or `end-of-day`.
- API contracts here are consumed by `frontend/services/` and
  `frontend/backtesting/history-data.js` — change both sides together.
- Tests are hermetic (no network): `npm run test:py` → `tests/backend/`.
- The research engine's numbers must match `frontend/lib/quant/` exactly
  (golden fixture `tests/fixtures/ema_parity.json`, asserted from both
  languages).

Related: `docs/ARCHITECTURE.md` §3–6, `docs/architecture/MARKET_DATA_ARCHITECTURE.md`,
`docs/architecture/RESEARCH_ENGINE.md`, `docs/integrations/FREELLMAPI_INTEGRATION.md`.
