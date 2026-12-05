import asyncio
import json
import os
import time
from urllib.parse import urlparse

from aiohttp import ClientError, ClientTimeout
from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse


ROUTING_MODES = (
    {"id": "best", "model": "auto", "label": "Best available"},
    {"id": "fast", "model": "auto:fast", "label": "Fast"},
)
MODEL_PATTERN = __import__("re").compile(r"^[A-Za-z0-9][A-Za-z0-9._:/+ -]{0,199}$")
ANALYSIS_SECTIONS = ("trend", "structure", "momentum", "volume", "levels", "scenarios", "risk")
REQUEST_WINDOWS = {}


def gateway_config():
    return (
        os.getenv("FREELLMAPI_BASE_URL", "http://127.0.0.1:3001/v1").rstrip("/"),
        os.getenv("FREELLMAPI_API_KEY", "").strip(),
    )


def configured_models():
    """Routing aliases plus optional pinned models from the environment.

    FREELLMAPI_DEFAULT_MODEL / FREELLMAPI_FAST_MODEL let the operator pin a
    preferred concrete model without code changes. Invalid values are ignored,
    never trusted blindly.
    """
    models = {"auto", "auto:fast"}
    for name in ("FREELLMAPI_DEFAULT_MODEL", "FREELLMAPI_FAST_MODEL"):
        value = os.getenv(name, "").strip()
        if value and MODEL_PATTERN.match(value):
            models.add(value)
    return models


DISCOVERED_MODELS = configured_models()


def gateway_status():
    base_url, key = gateway_config()
    parsed = urlparse(base_url)
    local = parsed.hostname in {"127.0.0.1", "localhost", "::1"} and parsed.scheme == "http"
    default_model = os.getenv("FREELLMAPI_DEFAULT_MODEL", "").strip()
    if not MODEL_PATTERN.match(default_model):
        default_model = "auto"
    return {
        "provider": "freellmapi",
        "configured": bool(key),
        "localOnly": local,
        "modes": ROUTING_MODES,
        "defaultModel": default_model,
        "capabilities": {
            "textAnalysis": True,
            "vision": "Only when the selected model and upstream provider support image input",
            "tools": "Advertised per model by the gateway; not used by this analysis endpoint",
        },
    }


async def gateway_models(request):
    base_url, key = gateway_config()
    if not key:
        return JSONResponse({**gateway_status(), "models": [], "detail": "Add FREELLMAPI_API_KEY to the StocksAI server environment."})
    try:
        http = request.app["http"] if isinstance(request.app, dict) else request.app.state.store["http"]
        async with http.get(
            f"{base_url}/models?execution_status=ready",
            headers={"Authorization": f"Bearer {key}"},
            timeout=ClientTimeout(total=12),
        ) as response:
            payload = await response.json()
            if response.status != 200:
                raise HTTPException(status_code=502, detail="FreeLLMAPI model discovery failed.")
        models = []
        for model in payload.get("data", []):
            model_id = model.get("id", "")
            if model.get("execution_status") != "ready" or not MODEL_PATTERN.match(model_id):
                continue
            parameters = model.get("supported_parameters") or []
            models.append({
                "id": model_id,
                "name": model.get("name") or model_id,
                "provider": model.get("owned_by") or "freellmapi",
                "contextWindow": model.get("context_window"),
                "executionStatus": model.get("execution_status"),
                "tools": "tools" in parameters,
                "vision": "advertised separately by FreeLLMAPI; this endpoint does not assume it",
            })
        DISCOVERED_MODELS.clear()
        DISCOVERED_MODELS.update((*configured_models(), *(model["id"] for model in models)))
        return JSONResponse({**gateway_status(), "models": models})
    except HTTPException:
        raise
    except (ClientError, asyncio.TimeoutError):
        # Graceful degradation: the terminal's local technical analysis keeps
        # working without the gateway, so discovery returns an empty catalog
        # (200) instead of a 503 that surfaces as a browser console error.
        return JSONResponse({
            **gateway_status(),
            "reachable": False,
            "models": [],
            "detail": "FreeLLMAPI gateway is unreachable. Local technical analysis remains fully available.",
        })


def validate_analysis_input(payload):
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Analysis context must be a JSON object.")
    symbol = str(payload.get("symbol", ""))[:20]
    interval = str(payload.get("interval", ""))[:10]
    if not symbol or not interval:
        raise HTTPException(status_code=400, detail="A symbol and timeframe are required.")
    model = str(payload.get("model", "auto"))
    if not MODEL_PATTERN.match(model):
        raise HTTPException(status_code=400, detail="Select a model from the gateway catalog.")
    if model not in DISCOVERED_MODELS:
        raise HTTPException(status_code=400, detail="Refresh the gateway catalog and select a currently available model or routing mode.")
    candles = payload.get("candles")
    if not isinstance(candles, list) or not 5 <= len(candles) <= 120:
        raise HTTPException(status_code=400, detail="Provide between 5 and 120 actual chart candles.")
    clean_candles = []
    for candle in candles:
        if not isinstance(candle, dict) or not all(isinstance(candle.get(key), (int, float)) for key in ("time", "open", "high", "low", "close", "volume")):
            raise HTTPException(status_code=400, detail="Candle data must contain numeric OHLC, volume, and time values.")
        clean_candles.append({key: candle[key] for key in ("time", "open", "high", "low", "close", "volume")})
    return symbol, interval, model, clean_candles, bool(payload.get("fallback", True))


def parse_analysis(text):
    if not isinstance(text, str) or not text.strip():
        raise ValueError("The provider returned an empty response.")
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
    # Reasoning models sometimes prepend prose or <think> traces around the JSON
    # object. Try the raw text first, then fall back to the outermost {...}
    # substring. Still fail closed when no parseable object exists.
    try:
        data = json.loads(cleaned)
    except json.JSONDecodeError:
        start, end = cleaned.find("{"), cleaned.rfind("}")
        if start < 0 or end <= start:
            raise ValueError("The provider response contained no JSON object.") from None
        try:
            data = json.loads(cleaned[start:end + 1])
        except json.JSONDecodeError as error:
            raise ValueError(f"The provider response was not valid JSON: {error}") from None
    if not isinstance(data, dict):
        raise ValueError("The analysis must be a JSON object.")
    result = {}
    for key in ANALYSIS_SECTIONS:
        value = data.get(key)
        if isinstance(value, list):
            value = " ".join(str(item) for item in value)
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f"Missing analysis section: {key}")
        result[key] = value.strip()[:3000]
    if "summary" in data and isinstance(data["summary"], str):
        result["summary"] = data["summary"].strip()[:1000]
    return result


async def analyze_chart(request: Request):
    base_url, key = gateway_config()
    if not key:
        raise HTTPException(status_code=503, detail="FreeLLMAPI is not configured. Local technical analysis remains available.")
    try:
        payload = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON request.")
    symbol, interval, model, candles, fallback = validate_analysis_input(payload)
    identity = request.client.host if request.client else "local"
    now = time.monotonic()
    attempts = [stamp for stamp in REQUEST_WINDOWS.get(identity, []) if now - stamp < 60]
    if len(attempts) >= 8:
        raise HTTPException(status_code=429, detail="Analysis is limited to eight requests per minute. Try again shortly.")
    REQUEST_WINDOWS[identity] = attempts + [now]
    prompt = (
        "Analyze the supplied stock candles for educational market research, not financial advice. "
        "Use only the data provided. Do not invent prices, fundamentals, news, live data, or certainty. "
        "Mention that the data is a limited candle window where relevant. Return a strict JSON object with "
        "these string fields: trend, structure, momentum, volume, levels, scenarios, risk. "
        "Each field should be one concise paragraph. Scenarios must include a condition that would confirm or invalidate them. "
        "Do not return markdown, explanations, or reasoning traces. Your entire reply must be exactly one JSON object and nothing else.\n"
        f"Symbol: {symbol}; timeframe: {interval}; candles are oldest to newest:\n{json.dumps(candles, separators=(',', ':'))}"
    )
    # No `response_format` here: live verification showed FreeLLMAPI marks most
    # ready models as "cannot honor response_format", which exhausts the fallback
    # chain and fails analysis even when providers are healthy. The prompt asks
    # for strict JSON and parse_analysis validates every required section, so a
    # malformed reply still fails closed with a 502 instead of leaking prose.
    request_payload = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "max_tokens": 4096,
        "stream": False,
    }
    try:
        http = request.app.state.store["http"]
        async with http.post(
            f"{base_url}/chat/completions",
            headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
            json=request_payload,
            timeout=ClientTimeout(total=70),
        ) as response:
            body = await response.json()
            if response.status != 200:
                error = body.get("error", {})
                # `or` keeps empty provider messages from surfacing as blank UI errors.
                detail = (error.get("message") if isinstance(error, dict) else str(error)) or "The selected model could not complete this analysis."
                status = response.status if response.status in {400, 401, 404, 413, 422, 429} else 502
                return JSONResponse(status_code=status, content={"error": {"message": str(detail)[:500], "provider": "freellmapi", "requestedModel": model}})
            content = body.get("choices", [{}])[0].get("message", {}).get("content")
            try:
                analysis = parse_analysis(content)
            except (json.JSONDecodeError, ValueError) as error:
                return JSONResponse(status_code=502, content={"error": {"message": f"The provider response was not valid structured analysis: {error}", "provider": "freellmapi", "requestedModel": model, "routedModel": response.headers.get("x-routed-via") or body.get("model"), "responsePreview": content[:240] if isinstance(content, str) else None}})
            return JSONResponse({
                "provider": "freellmapi",
                "requestedModel": model,
                "model": response.headers.get("x-routed-via") or body.get("model") or model,
                "fallbackAttempts": int(response.headers.get("x-fallback-attempts") or 0),
                "fallbackTrail": response.headers.get("x-fallback-trail") or "",
                "usage": body.get("usage"),
                "analysis": analysis,
                "disclaimer": "AI-generated observations from a limited candle window, not financial advice.",
            })
    except (json.JSONDecodeError, ValueError) as error:
        return JSONResponse(status_code=502, content={"error": {"message": f"The provider response was not valid structured analysis: {error}", "provider": "freellmapi", "requestedModel": model}})
    except asyncio.TimeoutError:
        return JSONResponse(status_code=504, content={"error": {"message": "The model request timed out. Try Fast mode or another discovered model.", "provider": "freellmapi", "requestedModel": model}})
    except ClientError:
        return JSONResponse(status_code=503, content={"error": {"message": "Could not reach FreeLLMAPI. Check that it is running and use local analysis until it recovers.", "provider": "freellmapi", "requestedModel": model}})
