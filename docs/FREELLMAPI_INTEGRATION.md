# FreeLLMAPI integration

FreeLLMAPI is optional for StocksAI. Market charts and deterministic technical analysis do not depend on it.

## Verified local installation

Repository: `C:\Users\mruha\Documents\GitHub\freellmapi` (Node.js 20.18 or newer, less than 25).

- Dashboard: `http://localhost:5173` (this installation listens on `::1`; use `localhost`).
- OpenAI-compatible base URL: `http://localhost:3001/v1`.
- Chat completions: `POST http://localhost:3001/v1/chat/completions`.
- Anthropic Messages: `POST http://localhost:3001/v1/messages`.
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

`.env` is ignored. `server.py` loads it locally. The current machine's key was stored there directly from the existing gateway database without being printed. No global Claude settings were changed.

Test the gateway in PowerShell after replacing `<your-unified-key>` in the process environment (not in a script):

```bash
curl.exe "http://localhost:3001/v1/models?execution_status=ready" -H "Authorization: Bearer $env:FREELLMAPI_API_KEY"
```

A harmless `auto` request returned HTTP 200 on 2026-11-29, routed to `ovh/Qwen3.5-397B-A17B`. The Anthropic Messages test also returned HTTP 200, routed to `ovh/gpt-oss-120b`. These are dynamic routes, not guarantees. The initial 48-token test showed provider-specific reasoning output rather than an exact text match, so response content and structure must be validated.

StocksAI exposes `GET /api/ai/status`, `GET /api/ai/models`, and `POST /api/ai/analyze`. The backend accepts up to 120 real chart candles, uses a 70-second request timeout, validates structured analysis, and limits interactive requests to eight per minute per client. A failed request shows an error and separately identified local technical observations; it never fabricates an AI result.

## Routing and capabilities

- **Best available** sends `auto`, which uses the configured fallback chain.
- **Fast** sends `auto:fast`, which favors measured speed across enabled models.
- **Specific model** uses the exact `id` returned by `/v1/models?execution_status=ready`.
- **Fallback** is handled by FreeLLMAPI within its routing policy. Pinning a unified model can still fail over between providers of that model, not necessarily to a different model family. The UI reports requested and served routes plus fallback attempts.

Read the actual catalog for `context_window`, `execution_status`, and `supported_parameters`. Tools are available only where advertised. Vision is restricted to supported models and upstream providers; StocksAI's chart-analysis endpoint currently sends text candles, not screenshots. Router aliases such as `auto` are not concrete upstream model identities.

The gateway can retry eligible provider failures with cooldowns, up to 20 attempts and a 45-second default wall-clock budget. StocksAI applies its own outer timeout and does not endlessly retry invalid responses. Rate-limit, authentication, unavailable-model, malformed-response, and network failures remain distinct in the UI.

## Optional separate Claude development session

A running Claude session cannot switch its underlying provider in place. `scripts/claude-freellmapi.ps1` is a reversible launcher for a **separate** process. It reads the existing local gateway credential if needed, sets process-scoped `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN`, and routing variables, and does not modify global settings or your subscription.

From PowerShell:

```bash
powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\claude-freellmapi.ps1" -Mode fast
```

Use `-Mode smart` for quality-weighted routing, `-Model <catalog-id>` for a verified model, or `-Resume <session-id>` to fork an existing conversation. A resumed fork transfers conversation history, not the old process, provider, or active tool calls.

To return to normal Claude, exit that process and start Claude normally in a new terminal without its gateway environment variables. No configuration restoration is required. The launcher was inspected, but this active session was not switched or used to verify a new provider process.

## Limitations

- Free-tier providers have variable latency, quotas, quality, and availability. This gateway is intended for local experimentation, not a production SLA.
- Messages-protocol routing does not mean the response came from an Anthropic-hosted Claude model.
- `CLAUDE_CODE_AUTO_MODE_SERVER=0` uses client-side action classification through the gateway instead of Anthropic's server-side action review. Normal permissions still apply.
- FreeLLMAPI's `fallback` behavior is determined by the gateway and selected model. StocksAI does not claim that the checkbox disables gateway-level fallback when off; see the application UI for the effective route.
- BrowserOS neo's MCP connection was unavailable during this implementation, so dashboard visual inspection was performed through service/API verification rather than neo.
