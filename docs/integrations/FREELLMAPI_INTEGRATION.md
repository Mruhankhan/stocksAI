# FreeLLMAPI integration

FreeLLMAPI is optional for StocksAI. Market charts and deterministic technical analysis do not depend on it.

## Verified local installation

Repository: `C:\Users\mruha\Documents\GitHub\freellmapi` (Node.js 20.18 or newer, less than 25).

- Dashboard: `http://localhost:5173` (this installation listens on `::1`; use `localhost`).
- OpenAI-compatible base URL: `http://localhost:3001/v1`.
- Chat completions: `POST http://localhost:3001/v1/chat/completions`.
- Ready-model discovery: `GET http://localhost:3001/v1/models?execution_status=ready`.
- Interactive reference: `http://localhost:3001/v1/docs`.

Start both services from the gateway repository:

```bash
npm --prefix "C:/Users/mruha/Documents/GitHub/freellmapi" run dev
```

Stop them with Ctrl+C in the terminal running that command. Do not start a second gateway on the same ports.

## Authentication and connectivity

The unified key is available in the dashboard under **Keys**. It belongs only in the StocksAI server environment, never in frontend code, a URL, source control, or screenshots.

Copy `.env.example` to `.env` and set:

```bash
FREELLMAPI_BASE_URL=http://127.0.0.1:3001/v1
FREELLMAPI_API_KEY=<your-unified-key>
```

`.env` is ignored. `backend/server.py` loads it from the repository root. The key should remain in the local server environment and must not be printed or committed.

## Routing and capabilities

- **Best available** sends `auto`, which uses the configured fallback chain.
- **Fast** sends `auto:fast`, which favors measured speed across enabled models.
- **Specific model** uses the exact `id` returned by `/v1/models?execution_status=ready`.
- **Fallback** is handled by FreeLLMAPI within its routing policy. Pinning a unified model can still fail over between providers of that model, not necessarily to a different model family. The UI reports requested and served routes plus fallback attempts.

Read the actual catalog for `context_window`, `execution_status`, and `supported_parameters`. Tools are available only where advertised. Vision is restricted to supported models and upstream providers; StocksAI's chart-analysis endpoint currently sends text candles, not screenshots. Router aliases such as `auto` are not concrete upstream model identities.

The gateway can retry eligible provider failures with cooldowns, up to 20 attempts and a 45-second default wall-clock budget. StocksAI applies its own outer timeout and does not endlessly retry invalid responses. Rate-limit, authentication, unavailable-model, malformed-response, and network failures remain distinct in the UI.

## Limitations

- Free-tier providers have variable latency, quotas, quality, and availability. This gateway is intended for local experimentation, not a production SLA.
